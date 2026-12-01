"use server";

import { createHash } from "node:crypto";
import { rulesetVersion, ENGINE_VERSION, getParams } from "@cuadra/tax-engine";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { madridIso } from "@/lib/madrid-date";
import { parseFiledOn, parseFilingReference, quarterRange, RECEIPT_MAX_BYTES, sniffReceipt } from "@/lib/quarter-close";
import { createServiceClient } from "@/lib/supabase/server";
import { loadAccount } from "@/server/account";
import { requireSessionUser } from "@/server/session";
import { limiters } from "@/server/http";
import { buildQuarterClose, filingPeriod, isFilingModel, isSupportedYear, loadFilings, loadIssued } from "@/server/trimestre";

export type FilingState = { ok: boolean; message?: string };

const Form = z.object({
  model: z.string().refine(isFilingModel, "Modelo no válido"),
  year: z.coerce.number().int(),
  quarter: z.coerce.number().int().min(1).max(4),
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
  if (!parsed.success || !isFilingModel(parsed.data.model)) return fail("Datos no válidos.");
  const { year, quarter } = parsed.data;
  const model = parsed.data.model;
  const q = quarter as 1 | 2 | 3 | 4;
  const today = madridIso();
  if (!isSupportedYear(year)) return fail("El motor aún no tiene parámetros de ese ejercicio.");
  const range = quarterRange(year, q);
  if (range.from > today) return fail("Ese trimestre todavía no ha empezado.");

  const ref = parseFilingReference(form.get("reference"));
  if (!ref.ok) return fail(ref.reason);
  const filedOn = parseFiledOn(form.get("filed_on"), today, range.from);
  if (!filedOn.ok) return fail(filedOn.reason);

  // Justificante opcional: se valida por su contenido antes de tocar nada.
  const file = form.get("receipt");
  let receipt: { bytes: Buffer; mime: string; ext: string; name: string } | null = null;
  if (file instanceof File && file.size > 0) {
    if (file.size > RECEIPT_MAX_BYTES) return fail("El justificante pesa más de 900 KB. Sube una versión más ligera o solo el CSV.");
    const bytes = Buffer.from(await file.arrayBuffer());
    const kind = sniffReceipt(bytes);
    if (!kind) return fail("El justificante debe ser un PDF, PNG o JPEG.");
    receipt = { bytes, mime: kind.mime, ext: kind.ext, name: `Justificante modelo ${model} ${q}T ${year}.${kind.ext}` };
  }

  // El modelo debe tocarle este trimestre (mismo cálculo que la pantalla).
  const [{ profile, invoices }, issued, filings] = await Promise.all([loadAccount(supabase, user.id), loadIssued(supabase, user.id, year), loadFilings(supabase, user.id, year, q)]);
  if (!profile) return fail("No se ha encontrado tu perfil.");
  const close = buildQuarterClose({ profile, invoices, issued: issued.rows, issuedTruncated: issued.truncated, filings, year, quarter: q, today });
  const row = close.models.find((m) => m.model === model);
  if (!row) return fail("Ese modelo no te toca este trimestre con los datos de tu perfil.");
  if (row.filing && (row.filing.status === "filed" || row.filing.status === "receipt_received")) return fail("Este modelo ya consta como presentado.");

  const admin = createServiceClient();
  if (!admin) return fail("No se puede guardar ahora mismo. Inténtalo más tarde.");

  // Subida del justificante con la sesión del cliente (bucket privado: RLS exige su carpeta y el segundo factor).
  let documentId: string | null = null;
  let createdDoc = false;
  let storagePath: string | null = null;
  if (receipt) {
    const sha = createHash("sha256").update(receipt.bytes).digest("hex");
    storagePath = `${user.id}/_justificante-${model}-${year}-${q}T-${sha.slice(0, 16)}.${receipt.ext}`;
    const { data: existing } = await supabase.from("documents").select("id").eq("owner_id", user.id).eq("sha256", sha).maybeSingle<{ id: string }>();
    if (existing) {
      documentId = existing.id;
    } else {
      const up = await supabase.storage.from("documents").upload(storagePath, receipt.bytes, { contentType: receipt.mime, upsert: false });
      if (up.error && !/exists|duplicate/i.test(up.error.message)) return fail("No se ha podido subir el justificante. Inténtalo de nuevo o guarda solo el CSV.");
      const ins = await supabase
        .from("documents")
        .insert({ owner_id: user.id, storage_path: storagePath, original_name: receipt.name, mime_type: receipt.mime, size_bytes: receipt.bytes.length, sha256: sha })
        .select("id")
        .single<{ id: string }>();
      if (ins.error || !ins.data) {
        await supabase.storage.from("documents").remove([storagePath]);
        return fail("No se ha podido registrar el justificante. Inténtalo de nuevo o guarda solo el CSV.");
      }
      documentId = ins.data.id;
      createdDoc = true;
    }
  }

  const stamp = `${filedOn.value}T12:00:00Z`;
  const { error } = await admin.from("tax_filings").upsert(
    {
      owner_id: user.id,
      model,
      fiscal_year: year,
      period: filingPeriod(q),
      status: "filed",
      calculation: {
        source: "trimestre",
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
    if (createdDoc && documentId && storagePath) {
      await supabase.from("documents").delete().eq("id", documentId).eq("owner_id", user.id);
      await supabase.storage.from("documents").remove([storagePath]);
    }
    return fail("No se ha podido guardar. Inténtalo de nuevo.");
  }
  revalidatePath("/app/trimestre/");
  return { ok: true, message: `Modelo ${model} del ${q}T ${year} marcado como presentado.` };
}

