"use server";

import { suggestDeductibility } from "@cuadra/tax-engine";
import type { SupabaseClient } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { InvoiceInput, fieldErrors } from "@/lib/invoice-input";
import { duplicateInvoiceMessage, invoiceAmounts, toCents } from "@/lib/invoice-row";
import { madridIso } from "@/lib/madrid-date";
import { requireSessionUser } from "@/server/session";

/**
 * Acciones de /app/facturas: editar, anular, revisar gastos (uno a uno o en bloque), cobros y vivienda afecta.
 * Todas comprueban sesión y segundo factor (requireSessionUser), filtran por el titular y escriben con el cliente de
 * SESIÓN: una factura confirmada solo cambia a través de las funciones SQL `edit_invoice` y `review_invoices`
 * (migración 20261201000800), que comprueban de nuevo el titular, el segundo factor, los trimestres ya presentados y la
 * lista cerrada de campos, y dejan cada cambio en `invoice_corrections`. El cálculo de importes y porcentajes sale de
 * `invoiceAmounts` y del motor fiscal.
 */

const requireUser = () => requireSessionUser("/app/facturas/");

export type EditState = { ok: boolean; message?: string; errors?: Record<string, string> };

const Id = z.uuid();
const BULK_MAX = 200;

function revalidate() {
  revalidatePath("/app/");
  revalidatePath("/app/facturas/");
  revalidatePath("/app/impuestos/");
  revalidatePath("/app/libros/");
}

/** Redirección con un código conocido (la página solo muestra textos de una lista cerrada). */
function back(code: string, extra: Record<string, string | number> = {}): never {
  const p = new URLSearchParams({ aviso: code, ...Object.fromEntries(Object.entries(extra).map(([k, v]) => [k, String(v)])) });
  redirect(`/app/facturas/?${p.toString()}`);
}

function dbMessage(error: { code?: string; message?: string }): string {
  const m = error.message ?? "";
  const duplicate = duplicateInvoiceMessage(error);
  if (duplicate) return duplicate;
  if (m.includes("invoice_not_found")) return "No encontramos esa factura.";
  if (m.includes("invoice_not_editable")) return "Esa factura está anulada y ya no se puede cambiar.";
  if (m.includes("issued_requires_rectification")) return "Una factura emitida y confirmada solo admite cambios en los datos de cobro: para corregir lo demás hay que emitir una factura rectificativa.";
  if (m.includes("period_filed")) return "El trimestre de esta factura ya está presentado: no se puede cambiar. Si te equivocaste, habla con tu asesor.";
  if (m.includes("mfa_required")) return "Necesitas verificar tu segundo factor para cambiar esta factura.";
  if (m.includes("invalid_deductible_share")) return "El porcentaje debe estar entre 0 y 100 sin llegar a ninguno de los dos.";
  if (error.code === "23514") return "Los datos no cumplen las reglas de la factura (importes, vencimiento, porcentajes o retención). Revísalos.";
  return "No se ha podido guardar. Inténtalo de nuevo.";
}

/** Corrige una factura propia. El parche lleva los campos recalculados con la misma función que el alta. */
export async function updateInvoice(_prev: EditState, form: FormData): Promise<EditState> {
  const { supabase, user } = await requireUser();
  const id = Id.safeParse(form.get("id"));
  if (!id.success) return { ok: false, message: "Factura no válida." };
  const parsed = InvoiceInput.safeParse(Object.fromEntries([...form.entries()].filter(([, v]) => v !== "")));
  if (!parsed.success) return { ok: false, message: "Revisa los campos marcados.", errors: fieldErrors(parsed.error) };
  const v = parsed.data;
  // La dirección (ingreso/gasto) no se puede cambiar: se toma de la factura guardada, filtrando por titular.
  const { data: current } = await supabase.from("invoices").select("direction,status").eq("id", id.data).eq("owner_id", user.id).maybeSingle();
  if (!current) return { ok: false, message: "No encontramos esa factura." };
  if (current.status === "void") return { ok: false, message: "Esa factura está anulada y ya no se puede cambiar." };
  const direction = current.direction as "issued" | "received";
  const issued = direction === "issued";
  if (issued && current.status === "confirmed") return { ok: false, message: dbMessage({ message: "issued_requires_rectification" }) };
  const a = invoiceAmounts({ direction, base_cents: toCents(v.base), vat_rate: v.vat_rate, withholding_rate: v.withholding_rate, withholding_kind: v.withholding_kind ?? null });
  const share = !issued && v.deductibility === "partial" ? (v.deductible_share ?? null) : null;
  const patch = {
    series: issued ? v.series : null,
    number: v.number,
    issue_date: v.issue_date,
    counterparty_name: v.counterparty_name,
    counterparty_tax_id: v.counterparty_tax_id,
    concept: v.concept,
    base_cents: a.base,
    vat_rate: v.vat_rate,
    vat_cents: a.vat,
    withholding_rate: a.withholdingRate,
    withholding_cents: a.wh,
    withholding_kind: !issued && a.wh !== 0 ? (v.withholding_kind ?? null) : null,
    total_cents: a.total,
    category: issued ? null : v.category,
    deductibility: issued ? "not_applicable" : v.deductibility,
    deductible_share: share,
    // Solo en un gasto ya revisado y con un porcentaje de IVA propio.
    deductible_share_iva: !issued && v.deductibility !== "pending_review" ? (v.deductible_share_iva ?? null) : null,
    // Un gasto con fecha de pago queda pagado; si no, conserva el estado elegido (pendiente de pago con su vencimiento).
    payment_status: !issued && v.payment_date ? "paid" : v.payment_status,
    due_date: v.payment_status === "pending" ? (v.due_date ?? null) : null,
    payment_date: v.payment_status === "pending" ? null : (v.payment_date ?? null),
  };
  const { error } = await supabase.rpc("edit_invoice", { p_id: id.data, p_patch: patch });
  if (error) return { ok: false, message: dbMessage(error) };
  revalidate();
  back("editada");
}

const Collection = z.object({
  id: Id,
  payment_status: z.enum(["unknown", "pending", "paid"]),
  due_date: z.iso.date().optional(),
  payment_date: z.iso.date().optional(),
});

/** Datos de cobro de una factura emitida (los únicos que cambian en una confirmada o encadenada). */
export async function updateCollection(_prev: EditState, form: FormData): Promise<EditState> {
  const { supabase } = await requireUser();
  const parsed = Collection.safeParse(Object.fromEntries([...form.entries()].filter(([, v]) => v !== "")));
  if (!parsed.success) return { ok: false, message: "Revisa los datos de cobro: las fechas deben ser válidas." };
  const c = parsed.data;
  const { error } = await supabase.rpc("edit_invoice", {
    p_id: c.id,
    p_patch: { payment_status: c.payment_status, due_date: c.due_date ?? null, payment_date: c.payment_status === "paid" ? (c.payment_date ?? null) : null },
  });
  if (error) return { ok: false, message: dbMessage(error) };
  revalidate();
  back("cobro_guardado");
}

/** Anula una factura propia (la deja fuera de los cálculos y de los libros; conserva la traza). Un borrador se elimina. */
export async function voidInvoice(form: FormData): Promise<void> {
  const { supabase, user } = await requireUser();
  const id = Id.safeParse(form.get("id"));
  if (!id.success || form.get("confirmar") !== "on") back("anular_sin_confirmar");
  const { data } = await supabase.from("invoices").select("status").eq("id", id.data).eq("owner_id", user.id).maybeSingle();
  if (!data) back("no_encontrada");
  if (data.status === "draft") {
    const { error } = await supabase.from("invoices").delete().eq("id", id.data).eq("owner_id", user.id).eq("status", "draft");
    if (error) back("error");
  } else if (data.status === "confirmed") {
    // La base de datos lo impide si el trimestre ya está presentado o la factura forma parte de una cadena de registros.
    const { error } = await supabase.from("invoices").update({ status: "void" }).eq("id", id.data).eq("owner_id", user.id).eq("status", "confirmed");
    if (error) back("anular_bloqueada");
  }
  revalidate();
  back("anulada");
}

type Review = { id: string; deductibility: "deductible" | "partial" | "not_deductible"; deductible_share?: number; deductible_share_iva?: number };
type Suggested = { kind: "ok"; item: Review } | { kind: "individual" } | { kind: "none" };

/**
 * Sugerencia del motor → entrada de `review_invoices`. Las que dependen de un hecho que solo el cliente conoce
 * (vehículo, equipos, dietas, teléfono: `requiresIndividualConfirmation`) NO se aplican con un clic ni en bloque: se
 * revisan una a una en la ficha, con la advertencia a la vista.
 */
function reviewFromSuggestion(id: string, category: string | null, baseCents: number, homeOfficePercent: number | null): Suggested {
  const s = suggestDeductibility({ category, baseCents: Math.max(0, Math.round(baseCents)), ...(homeOfficePercent != null ? { homeOfficePercent } : {}) });
  if (s.requiresIndividualConfirmation) return { kind: "individual" };
  if (s.irpfPercentage === null || s.status === "review") return { kind: "none" };
  const irpf = s.irpfPercentage;
  const item: Review = irpf >= 100 ? { id, deductibility: "deductible" } : irpf <= 0 ? { id, deductibility: "not_deductible" } : { id, deductibility: "partial", deductible_share: irpf };
  if (s.ivaPercentage !== null && s.ivaPercentage !== irpf) item.deductible_share_iva = s.ivaPercentage;
  return { kind: "ok", item };
}

async function homeOfficePercent(supabase: SupabaseClient, userId: string): Promise<number | null> {
  const { data } = await supabase.from("profiles").select("home_office_percent").eq("id", userId).maybeSingle();
  const n = data?.home_office_percent;
  return n == null ? null : Number(n);
}

const Decision = z.enum(["confirmar", "rechazar"]);

/** Confirma (con la sugerencia del motor) o rechaza (no deducible) UN gasto por revisar. */
export async function reviewExpense(form: FormData): Promise<void> {
  const { supabase, user } = await requireUser();
  const id = Id.safeParse(form.get("id"));
  const decision = Decision.safeParse(form.get("decision"));
  if (!id.success || !decision.success) back("error");
  const { data } = await supabase.from("invoices").select("category,direction,status,deductibility,base_cents").eq("id", id.data).eq("owner_id", user.id).maybeSingle();
  if (!data || data.direction !== "received" || data.status === "void") back("no_encontrada");
  if (data.deductibility !== "pending_review") back("ya_revisado");
  let item: Review;
  if (decision.data === "rechazar") item = { id: id.data, deductibility: "not_deductible" };
  else {
    const s = reviewFromSuggestion(id.data, data.category, Number(data.base_cents), await homeOfficePercent(supabase, user.id));
    if (s.kind === "individual") back("confirmar_individual");
    if (s.kind === "none") back("sin_sugerencia");
    item = s.item;
  }
  const { data: n, error } = await supabase.rpc("review_invoices", { p_items: [item] });
  if (error) back("error");
  revalidate();
  if (!n) back("revision_bloqueada");
  back(decision.data === "confirmar" ? "revisados_confirmar" : "revisados_rechazar", { n: 1 });
}

/** Lo mismo para varios gastos a la vez. Los que no tienen sugerencia o exigen confirmación individual se omiten y se cuentan. */
export async function reviewExpenses(form: FormData): Promise<void> {
  const { supabase, user } = await requireUser();
  const decision = Decision.safeParse(form.get("decision"));
  const ids = [...new Set(form.getAll("ids").map(String))];
  if (!decision.success) back("error");
  if (ids.length === 0) back("nada_seleccionado");
  if (ids.length > BULK_MAX || !ids.every((i) => Id.safeParse(i).success)) back("demasiados");
  const { data } = await supabase
    .from("invoices")
    .select("id,category,base_cents")
    .in("id", ids)
    .eq("owner_id", user.id)
    .eq("direction", "received")
    .eq("deductibility", "pending_review")
    .in("status", ["draft", "confirmed"]);
  const rows = data ?? [];
  const home = await homeOfficePercent(supabase, user.id);
  const items: Review[] = [];
  let skipped = 0;
  for (const r of rows) {
    if (decision.data === "rechazar") items.push({ id: r.id, deductibility: "not_deductible" });
    else {
      const s = reviewFromSuggestion(r.id, r.category, Number(r.base_cents), home);
      if (s.kind === "ok") items.push(s.item);
      else skipped += 1;
    }
  }
  let applied = 0;
  if (items.length > 0) {
    const { data: n, error } = await supabase.rpc("review_invoices", { p_items: items });
    if (error) back("error");
    applied = Number(n ?? 0);
  }
  revalidate();
  back(decision.data === "confirmar" ? "revisados_confirmar" : "revisados_rechazar", { n: applied, omitidos: skipped + (items.length - applied) });
}

/** Marca una factura como cobrada/pagada (con la fecha de hoy) o como pendiente. Sirve también para facturas con registro encadenado. */
export async function setPaymentStatus(form: FormData): Promise<void> {
  const { supabase } = await requireUser();
  const id = Id.safeParse(form.get("id"));
  const status = z.enum(["paid", "pending"]).safeParse(form.get("estado"));
  if (!id.success || !status.success) back("error");
  const patch = status.data === "paid" ? { payment_status: "paid", payment_date: madridIso() } : { payment_status: "pending", payment_date: null };
  const { error } = await supabase.rpc("edit_invoice", { p_id: id.data, p_patch: patch });
  if (error) back(error.message?.includes("period_filed") ? "revision_bloqueada" : "error");
  revalidate();
  back(status.data === "paid" ? (form.get("lado") === "gasto" ? "pagada" : "cobrada") : "pendiente");
}

/** Porcentaje de la vivienda dedicado a la actividad (para el 30 % de los suministros). Vacío = quitarlo. */
export async function saveHomeOffice(form: FormData): Promise<void> {
  const { supabase, user } = await requireUser();
  const raw = String(form.get("home_office_percent") ?? "").trim().replace(",", ".");
  let value: number | null = null;
  if (raw !== "") {
    value = Number(raw);
    if (!Number.isFinite(value) || value < 0 || value > 100 || Math.abs(value * 100 - Math.round(value * 100)) > 1e-6) back("vivienda_invalida");
  }
  const { error } = await supabase.from("profiles").update({ home_office_percent: value }).eq("id", user.id);
  if (error) back("error");
  revalidate();
  back("vivienda_guardada");
}
