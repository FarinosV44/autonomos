"use server";

import { suggestDeductibility } from "@cuadra/tax-engine";
import type { SupabaseClient } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { InvoiceInput, fieldErrors } from "@/lib/invoice-input";
import { invoiceAmounts, toCents } from "@/lib/invoice-row";
import { requireSessionUser } from "@/server/session";

/**
 * Acciones de /app/facturas: editar, anular, revisar gastos (uno a uno o en bloque), cobros y vivienda afecta.
 * Todas comprueban sesión y segundo factor (requireSessionUser), filtran por el titular y escriben con el cliente de
 * SESIÓN: una factura confirmada solo cambia a través de las funciones SQL `edit_invoice` y `review_invoices`
 * (migración 20261201000800), que comprueban de nuevo el titular y el segundo factor y dejan cada cambio en
 * `invoice_corrections`. El cálculo de importes y porcentajes sale de `invoiceAmounts` y del motor fiscal.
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
  if (error.code === "23505") return "Ya tienes registrada una factura con ese número, fecha y contraparte.";
  if (error.message?.includes("invoice_not_found")) return "No encontramos esa factura.";
  if (error.message?.includes("invoice_not_editable")) return "Esa factura está anulada y ya no se puede cambiar.";
  if (error.message?.includes("mfa_required")) return "Necesitas verificar tu segundo factor para cambiar esta factura.";
  if (error.code === "23514") return "Los datos no cumplen las reglas de la factura (importes, vencimiento o retención). Revísalos.";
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
  const a = invoiceAmounts({ direction, base_cents: toCents(v.base), vat_rate: v.vat_rate, withholding_rate: v.withholding_rate, withholding_kind: v.withholding_kind ?? null });
  const issued = direction === "issued";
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
    deductible_share: !issued && v.deductibility === "partial" ? (v.deductible_share ?? null) : null,
    payment_status: issued ? v.payment_status : "unknown",
    due_date: issued ? (v.due_date ?? null) : null,
  };
  const { error } = await supabase.rpc("edit_invoice", { p_id: id.data, p_patch: patch });
  if (error) return { ok: false, message: dbMessage(error) };
  revalidate();
  back("editada");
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
    const { error } = await supabase.from("invoices").update({ status: "void" }).eq("id", id.data).eq("owner_id", user.id).eq("status", "confirmed");
    if (error) back("error");
  }
  revalidate();
  back("anulada");
}

type Review = { id: string; deductibility: "deductible" | "partial" | "not_deductible"; deductible_share?: number };

/** Porcentaje sugerido por el motor para un gasto → entrada de `review_invoices`; null si no hay sugerencia. */
function reviewFromSuggestion(id: string, category: string | null, homeOfficePercent: number | null): Review | null {
  const s = suggestDeductibility({ category, ...(homeOfficePercent != null ? { homeOfficePercent } : {}) });
  if (s.percentage === null || s.status === "review") return null;
  if (s.percentage >= 100) return { id, deductibility: "deductible" };
  if (s.percentage <= 0) return { id, deductibility: "not_deductible" };
  return { id, deductibility: "partial", deductible_share: s.percentage };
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
  const { data } = await supabase.from("invoices").select("category,direction,status").eq("id", id.data).eq("owner_id", user.id).maybeSingle();
  if (!data || data.direction !== "received" || data.status === "void") back("no_encontrada");
  let item: Review | null;
  if (decision.data === "rechazar") item = { id: id.data, deductibility: "not_deductible" };
  else {
    item = reviewFromSuggestion(id.data, data.category, await homeOfficePercent(supabase, user.id));
    if (!item) back("sin_sugerencia");
  }
  const { error } = await supabase.rpc("review_invoices", { p_items: [item] });
  if (error) back("error");
  revalidate();
  back(decision.data === "confirmar" ? "revisados_confirmar" : "revisados_rechazar", { n: 1 });
}

/** Lo mismo para varios gastos a la vez. Los que no tienen sugerencia del motor se omiten y se cuentan. */
export async function reviewExpenses(form: FormData): Promise<void> {
  const { supabase, user } = await requireUser();
  const decision = Decision.safeParse(form.get("decision"));
  const ids = [...new Set(form.getAll("ids").map(String))];
  if (!decision.success) back("error");
  if (ids.length === 0) back("nada_seleccionado");
  if (ids.length > BULK_MAX || !ids.every((i) => Id.safeParse(i).success)) back("demasiados");
  const { data } = await supabase.from("invoices").select("id,category").in("id", ids).eq("owner_id", user.id).eq("direction", "received").in("status", ["draft", "confirmed"]);
  const rows = data ?? [];
  const home = await homeOfficePercent(supabase, user.id);
  const items: Review[] = [];
  let skipped = 0;
  for (const r of rows) {
    if (decision.data === "rechazar") items.push({ id: r.id, deductibility: "not_deductible" });
    else {
      const it = reviewFromSuggestion(r.id, r.category, home);
      if (it) items.push(it);
      else skipped += 1;
    }
  }
  if (items.length > 0) {
    const { error } = await supabase.rpc("review_invoices", { p_items: items });
    if (error) back("error");
  }
  revalidate();
  back(decision.data === "confirmar" ? "revisados_confirmar" : "revisados_rechazar", { n: items.length, omitidos: skipped });
}

/** Marca una factura emitida como cobrada o pendiente de cobro. */
export async function setPaymentStatus(form: FormData): Promise<void> {
  const { supabase } = await requireUser();
  const id = Id.safeParse(form.get("id"));
  const status = z.enum(["paid", "pending"]).safeParse(form.get("estado"));
  if (!id.success || !status.success) back("error");
  const { error } = await supabase.rpc("edit_invoice", { p_id: id.data, p_patch: { payment_status: status.data } });
  if (error) back("error");
  revalidate();
  back(status.data === "paid" ? "cobrada" : "pendiente");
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
