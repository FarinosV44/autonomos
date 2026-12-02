"use server";

import { createHash, randomUUID } from "node:crypto";
import { rulesetVersion, ENGINE_VERSION, getParams } from "@cuadra/tax-engine";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { madridIso } from "@/lib/madrid-date";
import { dayAfter, parseFiledOn, parseFilingReference, quarterRange, RECEIPT_MAX_BYTES, sniffReceipt } from "@/lib/quarter-close";
import { createServiceClient } from "@/lib/supabase/server";
import { loadAccount, summarize } from "@/server/account";
import { checkStorage, planLimitMessage } from "@/server/billing/limits";
import { requireSessionUser } from "@/server/session";
import { limiters } from "@/server/http";
import { ANNUAL_PERIOD, isAnnualModel } from "@/lib/annual-sheet";
import { annualStatus, buildAnnualSheet } from "@/server/annual";
import { buildQuarterClose, filingPeriod, isFilingModel, isSupportedYear, loadAnnualFilings, loadFilings, loadIssued } from "@/server/trimestre";

export type FilingState = { ok: boolean; message?: string };

const Form = z.object({
  model: z.string().refine((m) => isFilingModel(m) || isAnnualModel(m), "Modelo no válido"),
  year: z.coerce.number().int(),
  // Los modelos anuales (390, 347, 190, 180) llegan con «ANUAL» y no llevan trimestre.
  quarter: z.union([z.literal("ANUAL"), z.coerce.number().int().min(1).max(4)]),
});

const fail = (message: string): FilingState => ({ ok: false, message });

/**
 * «Marcar como presentado». NO presenta nada ante la Agencia Tributaria: el cliente declara que ya lo presentó él (o su
 * gestor) y guarda el CSV o el nº de justificante y, si quiere, el justificante. El modelo debe tocarle este trimestre
 * según el motor (se recalcula aquí; el cliente no decide qué modelos existen). El estado «presentado» solo puede
 * fijarlo el servidor (las políticas RLS solo dejan al cliente crear borradores), así que la escritura va con service_role
 * DESPUÉS de comprobar sesión, segundo factor y titularidad (owner_id sale de la sesión, nunca del formulario).
 */
export async function markFiled(_prev: FilingState, form: FormData): Promise<FilingState> {
  const { supabase, user } = await requireSessionUser("/app/trimestre/");
  if (!limiters.api.check(`filing:${user.id}`).ok) return fail("Demasiadas acciones seguidas; espera un minuto.");

  const parsed = Form.safeParse({ model: form.get("model"), year: form.get("year"), quarter: form.get("quarter") });
  if (!parsed.success) return fail("Datos no válidos.");
  const { year, quarter } = parsed.data;
  const model = parsed.data.model;
  // Un modelo anual solo con «ANUAL» y uno trimestral solo con su trimestre: la combinación contraria es un envío manipulado.
  const annual = isAnnualModel(model);
  if (annual !== (quarter === "ANUAL")) return fail("Datos no válidos.");
  const q = (annual ? 4 : quarter) as 1 | 2 | 3 | 4;
  const today = madridIso();
  if (!isSupportedYear(year)) return fail("El motor aún no tiene parámetros de ese ejercicio.");
  // Fin del periodo: el trimestre o el año completo. Un modelo solo se presenta cuando el periodo ha terminado.
  const range = annual ? { from: `${year}-01-01`, to: `${year}-12-31` } : quarterRange(year, q);
  const periodLabel = annual ? `ejercicio ${year}` : `${q}T ${year}`;
  if (today <= range.to) return fail(annual ? "Ese ejercicio aún no ha terminado: podrás marcarlo como presentado a partir del día siguiente a su cierre." : "Ese trimestre aún no ha terminado: podrás marcarlo como presentado a partir del día siguiente a su cierre.");

  const ref = parseFilingReference(form.get("reference"));
  if (!ref.ok) return fail(ref.reason);
  const filedOn = parseFiledOn(form.get("filed_on"), today, dayAfter(range.to));
  if (!filedOn.ok) return fail(filedOn.reason);

  // Justificante opcional: se valida por su contenido antes de tocar nada.
  const file = form.get("receipt");
  let receipt: { bytes: Buffer; mime: string; ext: string; name: string } | null = null;
  if (file instanceof File && file.size > 0) {
    if (file.size > RECEIPT_MAX_BYTES) return fail("El justificante pesa más de 900 KB. Sube una versión más ligera o solo el CSV.");
    const bytes = Buffer.from(await file.arrayBuffer());
    const kind = sniffReceipt(bytes);
    if (!kind) return fail("El justificante debe ser un PDF, PNG o JPEG.");
    receipt = { bytes, mime: kind.mime, ext: kind.ext, name: `Justificante modelo ${model} ${annual ? year : `${q}T ${year}`}.${kind.ext}` };
  }

  // El modelo debe tocarle este trimestre (mismo cálculo que la pantalla).
  let row: { amount: unknown; due: string; filing: { status: string } | null };
  if (annual) {
    // Anual: el plazo sale del calendario del motor para el perfil; el importe no se guarda (la hoja anual es informativa).
    const [{ profile, invoices, assets }, filings] = await Promise.all([loadAccount(supabase, user.id), loadAnnualFilings(supabase, user.id, year)]);
    if (!profile) return fail("No se ha encontrado tu perfil.");
    // Misma decisión que la pantalla: calendario del perfil corregido con el libro (retenciones practicadas, 347 sobre el umbral).
    const actx = { profile, invoices, year, today, summary: summarize(profile, invoices, year, undefined, assets) };
    const status = annualStatus(model, actx, buildAnnualSheet(model, actx));
    if (status.applies === "no" || !status.date) return fail("Ese modelo no te toca este ejercicio con los datos de tu perfil.");
    row = { amount: null, due: status.date, filing: filings.find((f) => f.model === model) ?? null };
  } else {
    const [{ profile, invoices, assets }, issued, filings] = await Promise.all([loadAccount(supabase, user.id), loadIssued(supabase, user.id, year), loadFilings(supabase, user.id, year, q)]);
    if (!profile) return fail("No se ha encontrado tu perfil.");
    const close = buildQuarterClose({ profile, invoices, assets, issued: issued.rows, issuedTruncated: issued.truncated, filings, year, quarter: q, today });
    const found = close.models.find((m) => m.model === model);
    if (!found) return fail("Ese modelo no te toca este trimestre con los datos de tu perfil.");
    row = found;
  }
  if (row.filing && (row.filing.status === "filed" || row.filing.status === "receipt_received")) return fail("Este modelo ya consta como presentado.");

  const admin = createServiceClient();
  if (!admin) return fail("No se puede guardar ahora mismo. Inténtalo más tarde.");

  // Subida del justificante con service_role tras comprobarlo por sus bytes (el cliente ya no sube al bucket ni da de alta
  // documentos: migración 20261201001400). Ruta <titular>/<uuid>.<ext> construida aquí y documento marcado como verificado.
  let documentId: string | null = null;
  // Qué ha creado ESTA petición (y solo eso se retira si algo falla): un objeto o un documento que ya existían no son nuestros.
  let createdDoc = false;
  let uploadedHere = false;
  let storagePath: string | null = null;
  const findDoc = async (sha: string) => (await supabase.from("documents").select("id").eq("owner_id", user.id).eq("sha256", sha).maybeSingle<{ id: string }>()).data;
  if (receipt) {
    const sha = createHash("sha256").update(receipt.bytes).digest("hex");
    storagePath = `${user.id}/${randomUUID()}.${receipt.ext}`;
    const existing = await findDoc(sha);
    if (existing) {
      documentId = existing.id;
    } else {
      // Almacenamiento del plan (solo con los cobros abiertos).
      const quota = await checkStorage(supabase, user.id, receipt.bytes.length);
      if (!quota.ok) return fail(quota.message);
      const up = await admin.storage.from("documents").upload(storagePath, receipt.bytes, { contentType: receipt.mime, upsert: false });
      if (up.error && !/exists|duplicate/i.test(up.error.message)) return fail("No se ha podido subir el justificante. Inténtalo de nuevo o guarda solo el CSV.");
      uploadedHere = !up.error;
      const ins = await admin
        .from("documents")
        .insert({ owner_id: user.id, storage_path: storagePath, original_name: receipt.name, mime_type: receipt.mime, size_bytes: receipt.bytes.length, sha256: sha, verified_at: new Date().toISOString() })
        .select("id")
        .single<{ id: string }>();
      if (ins.error || !ins.data) {
        // Carrera: otra petición registró el mismo archivo (unique owner_id + sha256) entre la comprobación y el alta: se reutiliza.
        const winner = ins.error?.code === "23505" ? await findDoc(sha) : null;
        if (!winner) {
          if (uploadedHere) await admin.storage.from("documents").remove([storagePath]);
          const limit = planLimitMessage(ins.error);
          if (limit) return fail(limit);
          return fail("No se ha podido registrar el justificante. Inténtalo de nuevo o guarda solo el CSV.");
        }
        documentId = winner.id;
        // Nuestro objeto quedaría huérfano (el documento ganador apunta a su propia ruta): se retira solo el que subimos aquí.
        if (uploadedHere) await admin.storage.from("documents").remove([storagePath]);
      } else {
        documentId = ins.data.id;
        createdDoc = true;
      }
    }
  }

  const stamp = `${filedOn.value}T12:00:00Z`;
  const { error } = await admin.from("tax_filings").upsert(
    {
      owner_id: user.id,
      model,
      fiscal_year: year,
      period: annual ? ANNUAL_PERIOD : filingPeriod(q),
      status: "filed",
      calculation: {
        source: annual ? "anual" : "trimestre",
        selfDeclared: true,
        note: "Presentado por el propio cliente o su gestor ante la AEAT; esta aplicación no presenta modelos.",
        estimate: row.amount,
        due: row.due,
        engineVersion: ENGINE_VERSION,
      },
      ruleset_version: rulesetVersion(getParams(year)),
      authorized_at: stamp,
      filed_at: stamp,
      receipt_csv: ref.value,
      receipt_document_id: documentId,
    },
    { onConflict: "owner_id,model,fiscal_year,period" },
  );
  if (error) {
    if (createdDoc && documentId) await admin.from("documents").delete().eq("id", documentId).eq("owner_id", user.id);
    if (uploadedHere && storagePath && createdDoc) await admin.storage.from("documents").remove([storagePath]);
    return fail("No se ha podido guardar. Inténtalo de nuevo.");
  }
  revalidatePath("/app/trimestre/");
  if (annual) revalidatePath(`/app/impuestos/${model}/`);
  return { ok: true, message: `Modelo ${model} del ${periodLabel} marcado como presentado.` };
}

