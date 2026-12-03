"use server";

import type { SupabaseClient } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import type { ActionState } from "@/app/app/actions";
import { EXPENSE_CATEGORY_KEYS } from "@cuadra/tax-engine";
import { StoredExtraction } from "@/lib/documents/extraction";
import { buildPrefill } from "@/lib/documents/prefill";
import { validateExtraction } from "@/lib/documents/validate";
import { parseEsNumber } from "@/lib/es-number";
import { InvoiceInput, fieldErrors, type InvoiceInputValues } from "@/lib/invoice-input";
import { buildInvoiceRow, duplicateInvoiceMessage, toCents } from "@/lib/invoice-row";
import { madridIso } from "@/lib/madrid-date";
import { createServiceClient } from "@/lib/supabase/server";
import { normalizeTaxId } from "@/lib/tax-id";
import { MAX_ATTEMPTS } from "@/server/documents/config";
import { runDocumentJobs } from "@/server/documents/jobs";
import { limiters } from "@/server/http";
import { requireSessionUser } from "@/server/session";

/**
 * Acciones de la bandeja de documentos (/app/documentos/). Todas comprueban sesión y segundo factor
 * (requireSessionUser) y filtran por el titular. La factura se crea con el cliente de SESIÓN (RLS) y con la misma
 * función que el alta manual (buildInvoiceRow): el estado del documento (columna sin permiso de escritura para el
 * usuario) lo cambia el servidor con service_role, siempre con el titular de la sesión. Las acciones de servidor de Next
 * comprueban el origen (protección CSRF).
 */

const Id = z.uuid();
const BULK_MAX = 100;
const REVIEWABLE = ["needs_review", "validated", "duplicate"];
const FORM_VAT = [0, 4, 10, 21];

function revalidate() {
  for (const p of ["/app/", "/app/facturas/", "/app/impuestos/", "/app/libros/", "/app/documentos/"]) revalidatePath(p);
}

function back(code: string, extra: Record<string, string> = {}): never {
  redirect("/app/documentos/?" + new URLSearchParams({ aviso: code, ...extra }).toString());
}

const requireUser = () => requireSessionUser("/app/documentos/");

function ids(form: FormData): string[] {
  const list = [...new Set([...form.getAll("ids"), ...form.getAll("id")].map(String))];
  if (list.length === 0) back("nada_seleccionado");
  if (list.length > BULK_MAX || !list.every((i) => Id.safeParse(i).success)) back("error");
  return list;
}

function serviceOrBack(): SupabaseClient {
  const s = createServiceClient();
  if (!s) back("no_disponible");
  return s;
}

interface ExtraLine {
  cents: number;
  rate: number;
}

/** Filas de `invoices` de un documento: la principal y, si la factura tiene varios tipos de IVA, una por tipo más. */
function rowsFor(userId: string, docId: string, v: InvoiceInputValues, extras: ExtraLine[]) {
  const common = {
    ...v,
    deductible_share: v.deductible_share ?? null,
    withholding_kind: v.withholding_kind ?? null,
    payment_date: v.payment_date ?? null,
    deductible_share_iva: v.deductible_share_iva ?? null,
    due_date: v.direction === "issued" ? (v.due_date ?? null) : undefined,
    payment_status: v.direction === "issued" ? v.payment_status : undefined,
    series: v.direction === "issued" ? v.series : undefined,
  };
  const main = { ...buildInvoiceRow(userId, { ...common, base_cents: toCents(v.base) }), document_id: docId };
  const rest = extras.map((x) => ({
    ...buildInvoiceRow(userId, { ...common, number: v.number ? (v.number + " · IVA " + x.rate + " %").slice(0, 60) : null, base_cents: x.cents, vat_rate: x.rate }),
    document_id: docId,
  }));
  return [main, ...rest];
}

function extrasFrom(form: FormData): ExtraLine[] | null {
  const out: ExtraLine[] = [];
  for (let i = 0; i < 5; i++) {
    const rawBase = String(form.get("extra_base_" + i) ?? "").trim();
    if (rawBase === "") continue;
    const n = parseEsNumber(rawBase);
    const rate = Number(form.get("extra_vat_" + i));
    if (n === null || Math.abs(n) > 10_000_000 || Math.abs(n * 100 - Math.round(n * 100)) > 1e-6 || !FORM_VAT.includes(rate)) return null;
    out.push({ cents: toCents(n), rate });
  }
  return out;
}

function insertMessage(error: { code?: string; message?: string }): string {
  const duplicate = duplicateInvoiceMessage(error);
  if (duplicate) return duplicate;
  if (error.code === "23514") return "Los datos no cumplen las reglas de la factura (importes, vencimiento, porcentajes o retención). Revísalos.";
  return "No se ha podido guardar. Inténtalo de nuevo.";
}

/** ¿Ha corregido el usuario dos veces (o más) la categoría de este proveedor a la misma? Entonces se le ofrece una regla. */
async function ruleOffer(supabase: SupabaseClient, userId: string, issuerTaxId: string, category: string): Promise<boolean> {
  const { data: rule } = await supabase.from("document_rules").select("id").eq("owner_id", userId).eq("issuer_tax_id", issuerTaxId).maybeSingle();
  if (rule) return false;
  const { count } = await supabase
    .from("documents")
    .select("id", { count: "exact", head: true })
    .eq("owner_id", userId)
    .eq("issuer_tax_id", issuerTaxId)
    .eq("status", "confirmed")
    .eq("final_category", category)
    .neq("suggested_category", category);
  return (count ?? 0) >= 2;
}

/**
 * Confirma un documento revisado: crea la factura (o una por tipo de IVA) con los datos del formulario, tal como los ha
 * dejado el usuario, y enlaza el documento. Un gasto queda «pendiente de revisión» de deducibilidad salvo que el usuario
 * haya elegido otra cosa en el formulario: nada se marca como deducible por sí solo.
 */
export async function confirmDocument(_prev: ActionState, form: FormData): Promise<ActionState> {
  const { supabase, user } = await requireUser();
  const id = Id.safeParse(form.get("document_id"));
  if (!id.success) return { ok: false, message: "Documento no válido." };
  const service = createServiceClient();
  if (!service) return { ok: false, message: "No disponible ahora mismo. Inténtalo más tarde." };
  const { data: doc } = await supabase
    .from("documents")
    .select("id,status,issuer_tax_id,suggested_category")
    .eq("id", id.data)
    .eq("owner_id", user.id)
    .maybeSingle<{ id: string; status: string; issuer_tax_id: string | null; suggested_category: string | null }>();
  if (!doc) return { ok: false, message: "No encontramos ese documento." };
  if (!REVIEWABLE.includes(doc.status)) return { ok: false, message: "Este documento ya está incorporado o archivado." };

  const fields = Object.fromEntries([...form.entries()].filter(([k, v]) => v !== "" && k !== "document_id" && !k.startsWith("extra_") && !k.startsWith("$")));
  const parsed = InvoiceInput.safeParse(fields);
  if (!parsed.success) return { ok: false, message: "Revisa los campos marcados.", errors: fieldErrors(parsed.error) };
  const extras = extrasFrom(form);
  if (!extras) return { ok: false, message: "Revisa los otros tipos de IVA: importe válido y tipo 21, 10, 4 o 0 %." };
  const v = parsed.data;

  // Primero se «reserva» el documento (transición atómica a incorporado): un doble envío no crea dos facturas.
  const finalCategory = v.direction === "received" ? v.category : null;
  const { data: claimed } = await service
    .from("documents")
    .update({ status: "confirmed", final_category: finalCategory })
    .eq("id", doc.id)
    .eq("owner_id", user.id)
    .eq("status", doc.status)
    .select("id");
  if (!claimed?.length) return { ok: false, message: "Este documento ya está incorporado o archivado." };
  const { error } = await supabase.from("invoices").insert(rowsFor(user.id, doc.id, v, extras));
  if (error) {
    // No se ha creado la factura: el documento vuelve a su estado anterior.
    await service.from("documents").update({ status: doc.status, final_category: null }).eq("id", doc.id).eq("owner_id", user.id).eq("status", "confirmed");
    return { ok: false, message: insertMessage(error) };
  }
  revalidate();

  const offer = doc.issuer_tax_id && finalCategory && doc.suggested_category && finalCategory !== doc.suggested_category ? await ruleOffer(supabase, user.id, doc.issuer_tax_id, finalCategory) : false;
  back("incorporado", offer ? { regla: doc.id } : {});
}

/** Archiva uno o varios documentos (no los que se están leyendo ni los ya incorporados). */
export async function archiveDocuments(form: FormData): Promise<void> {
  const { user } = await requireUser();
  const list = ids(form);
  const service = serviceOrBack();
  const { data } = await service.from("documents").update({ status: "archived" }).eq("owner_id", user.id).in("id", list).not("status", "in", "(processing,confirmed,archived)").select("id");
  revalidatePath("/app/documentos/");
  back("archivados", { n: String(data?.length ?? 0) });
}

/** Saca un documento del archivo: vuelve a «pendiente de revisión» si ya se leyó, o a «pendiente» si no. */
export async function unarchiveDocument(form: FormData): Promise<void> {
  const { user } = await requireUser();
  const [id] = ids(form);
  const service = serviceOrBack();
  const read = await service.from("documents").update({ status: "needs_review" }).eq("owner_id", user.id).eq("id", id).eq("status", "archived").not("extraction", "is", null).select("id");
  if (!read.data?.length) await service.from("documents").update({ status: "uploaded", last_error: null }).eq("owner_id", user.id).eq("id", id).eq("status", "archived");
  revalidatePath("/app/documentos/");
  back("recuperado");
}

/**
 * Reintenta la lectura de documentos con error (o pendientes): vuelven a «pendiente» con los intentos a cero y se leen
 * después de responder. Un reintento por un fallo interno no gasta cupo: el cupo solo cuenta lecturas que terminan bien.
 */
export async function retryDocuments(form: FormData): Promise<void> {
  const { user } = await requireUser();
  if (!limiters.documentsRetry.check("documents-retry:" + user.id).ok) back("demasiados_reintentos");
  const list = ids(form);
  const service = serviceOrBack();
  // Los intentos son de por vida: un documento que ya los agotó no vuelve a leerse.
  await service.from("documents").update({ status: "uploaded", last_error: null }).eq("owner_id", user.id).in("id", list).eq("status", "error").lt("attempts", MAX_ATTEMPTS);
  // Los que esperaban (cupo, tope diario, aviso) se vuelven a intentar: si sigue faltando, se anota de nuevo sin gastar nada.
  await service.from("documents").update({ last_error: null }).eq("owner_id", user.id).in("id", list).eq("status", "uploaded");
  const { data } = await service.from("documents").select("id").eq("owner_id", user.id).in("id", list).eq("status", "uploaded");
  const queued = (data ?? []).map((d: { id: string }) => d.id);
  if (queued.length > 0) after(() => runDocumentJobs(user.id, queued).then(() => undefined));
  revalidatePath("/app/documentos/");
  back("reintentando", { n: String(queued.length) });
}

/** El usuario indica que un «posible duplicado» no lo es: pasa a revisión. */
export async function markNotDuplicate(form: FormData): Promise<void> {
  const { user } = await requireUser();
  const [id] = ids(form);
  const service = serviceOrBack();
  await service.from("documents").update({ status: "needs_review", duplicate_of: null }).eq("owner_id", user.id).eq("id", id).eq("status", "duplicate");
  revalidatePath("/app/documentos/");
  redirect("/app/documentos/" + id + "/");
}

/**
 * Borra un documento propio y su archivo. La base de datos impide borrar un documento con valor probatorio (respalda
 * una factura confirmada o una declaración): para eso hay que anular antes la factura.
 */
export async function deleteDocument(form: FormData): Promise<void> {
  const { supabase, user } = await requireUser();
  const [id] = ids(form);
  if (form.get("confirmar") !== "on") back("borrar_sin_confirmar");
  const { data: doc } = await supabase.from("documents").select("storage_path,status").eq("id", id).eq("owner_id", user.id).maybeSingle<{ storage_path: string; status: string }>();
  if (!doc) back("no_encontrado");
  if (doc.status === "processing") back("procesando");
  const { data: deleted, error } = await supabase.from("documents").delete().eq("id", id).eq("owner_id", user.id).select("id");
  if (error || !deleted?.length) back("borrado_bloqueado");
  await supabase.storage.from("documents").remove([doc.storage_path]);
  revalidatePath("/app/documentos/");
  back("borrado");
}

/**
 * Revisión en bloque: incorpora los documentos VALIDADOS seleccionados (todas las comprobaciones en verde, un solo tipo
 * de IVA, en euros) con lo leído y la categoría sugerida. Los gastos quedan «pendientes de revisión» de deducibilidad.
 * Los que no cumplen se omiten y se cuentan: hay que abrirlos uno a uno.
 */
export async function incorporateValidated(form: FormData): Promise<void> {
  const { supabase, user } = await requireUser();
  const list = ids(form);
  const service = serviceOrBack();
  const { data: profile } = await supabase.from("profiles").select("tax_id").eq("id", user.id).maybeSingle<{ tax_id: string | null }>();
  const { data } = await supabase
    .from("documents")
    .select("id,extraction,suggested_category,category_source")
    .eq("owner_id", user.id)
    .in("id", list)
    .eq("status", "validated");
  const today = madridIso();
  let done = 0;
  let skipped = list.length - (data?.length ?? 0);
  for (const d of (data ?? []) as Array<{ id: string; extraction: unknown; suggested_category: string | null; category_source: string | null }>) {
    const ex = StoredExtraction.safeParse(d.extraction);
    if (!ex.success) {
      skipped += 1;
      continue;
    }
    const v = validateExtraction(ex.data, { today, userTaxId: profile?.tax_id ?? null });
    const { prefill } = buildPrefill(ex.data, v, { category: d.suggested_category ?? "otros", categoryFromRule: d.category_source === "regla" });
    // Solo gastos (facturas recibidas): un ingreso se revisa uno a uno.
    if (v.direction !== "received" || v.issues.length > 0 || v.foreign || v.breakdown.length !== 1 || !prefill.base || !prefill.issue_date) {
      skipped += 1;
      continue;
    }
    const [kind, rate] = prefill.expense_withholding === "0" ? [undefined, "0"] : prefill.expense_withholding.split(":");
    const parsed = InvoiceInput.safeParse({
      direction: prefill.direction,
      issue_date: prefill.issue_date,
      number: prefill.number ?? undefined,
      counterparty_name: prefill.counterparty_name ?? undefined,
      counterparty_tax_id: prefill.counterparty_tax_id ?? undefined,
      concept: prefill.concept ?? undefined,
      base: prefill.base,
      vat_rate: prefill.vat_rate,
      withholding_rate: prefill.direction === "issued" ? prefill.withholding_rate : rate,
      withholding_kind: prefill.direction === "issued" ? undefined : kind,
      category: prefill.direction === "received" ? prefill.category : undefined,
      deductibility: "pending_review",
      payment_status: "unknown",
    });
    if (!parsed.success) {
      skipped += 1;
      continue;
    }
    const { data: claimed } = await service
      .from("documents")
      .update({ status: "confirmed", final_category: parsed.data.direction === "received" ? parsed.data.category : null })
      .eq("id", d.id)
      .eq("owner_id", user.id)
      .eq("status", "validated")
      .select("id");
    if (!claimed?.length) {
      skipped += 1;
      continue;
    }
    const { error } = await supabase.from("invoices").insert(rowsFor(user.id, d.id, parsed.data, []));
    if (error) {
      await service.from("documents").update({ status: "validated", final_category: null }).eq("id", d.id).eq("owner_id", user.id).eq("status", "confirmed");
      skipped += 1;
      continue;
    }
    done += 1;
  }
  revalidate();
  back("incorporados", { n: String(done), omitidos: String(skipped) });
}

// Reglas de clasificación («Clasificar futuras facturas de este proveedor como …»). Con el cliente de SESIÓN (RLS).

const Category = z.enum(EXPENSE_CATEGORY_KEYS);

/** Crea la regla a partir de un documento incorporado (proveedor y categoría salen del documento, no del formulario). */
export async function createRuleFromDocument(form: FormData): Promise<void> {
  const { supabase, user } = await requireUser();
  const [id] = ids(form);
  const { data: doc } = await supabase
    .from("documents")
    .select("issuer_tax_id,issuer_name,final_category")
    .eq("id", id)
    .eq("owner_id", user.id)
    .maybeSingle<{ issuer_tax_id: string | null; issuer_name: string | null; final_category: string | null }>();
  const category = Category.safeParse(doc?.final_category);
  if (!doc?.issuer_tax_id || !category.success) back("error");
  const taxId = normalizeTaxId(doc.issuer_tax_id);
  const { error } = await supabase.from("document_rules").insert({ owner_id: user.id, issuer_tax_id: taxId, issuer_name: doc.issuer_name, category: category.data });
  if (error && error.code === "23505") await supabase.from("document_rules").update({ category: category.data }).eq("owner_id", user.id).eq("issuer_tax_id", taxId);
  else if (error) back("error");
  revalidatePath("/app/ajustes/reglas/");
  back("regla_creada");
}

function rulesBack(code: string): never {
  redirect("/app/ajustes/reglas/?aviso=" + code);
}

export async function updateRule(form: FormData): Promise<void> {
  const { supabase, user } = await requireUser();
  const id = Id.safeParse(form.get("id"));
  const category = Category.safeParse(form.get("category"));
  if (!id.success || !category.success) rulesBack("error");
  const { error } = await supabase.from("document_rules").update({ category: category.data }).eq("id", id.data).eq("owner_id", user.id);
  if (error) rulesBack("error");
  revalidatePath("/app/ajustes/reglas/");
  rulesBack("guardada");
}

export async function deleteRule(form: FormData): Promise<void> {
  const { supabase, user } = await requireUser();
  const id = Id.safeParse(form.get("id"));
  if (!id.success) rulesBack("error");
  const { error } = await supabase.from("document_rules").delete().eq("id", id.data).eq("owner_id", user.id);
  if (error) rulesBack("error");
  revalidatePath("/app/ajustes/reglas/");
  rulesBack("borrada");
}

/** Reconoce el aviso de la lectura con IA (lo guarda la base de datos con su hora; con la sesión del usuario). */
export async function acceptDocumentAiNotice(form: FormData): Promise<void> {
  const { supabase } = await requireUser();
  const { data, error } = await supabase.rpc("accept_document_ai_notice");
  const to = form.get("volver") === "escanear" ? "/app/documentos/escanear/" : "/app/documentos/";
  if (error || data !== true) redirect(to + "?aviso=error");
  redirect(to);
}
