import "server-only";
import { obligationsForProfile, SUPPORTED_YEARS, type FiscalYear } from "@cuadra/tax-engine";
import type { SupabaseClient } from "@supabase/supabase-js";
import { findNumberingGaps, quarterRange, type NumberingGap, type Quarter } from "@/lib/quarter-close";
import { profileToObligations } from "@/lib/year-plan";
import { summarize, type InvoiceRow, type ProfileRow } from "./account";

/** Modelos trimestrales que se pueden marcar como presentados (la tabla tax_filings los admite; el 131 con la migración 20261201001100). */
export const FILING_MODELS = ["303", "130", "131", "111", "115", "349"] as const;
export type FilingModel = (typeof FILING_MODELS)[number];

export const isFilingModel = (m: unknown): m is FilingModel => typeof m === "string" && (FILING_MODELS as readonly string[]).includes(m);

export const filingPeriod = (q: Quarter) => `${q}T`;

export interface IssuedRow {
  id: string;
  series: string | null;
  number: string | null;
  issue_date: string;
  payment_status: "unknown" | "pending" | "paid";
  status: "draft" | "confirmed" | "void";
  total_cents: number;
  counterparty_name: string | null;
}

const ISSUED_LIMIT = 5000;

export async function loadIssued(supabase: SupabaseClient, userId: string, year: number): Promise<{ rows: IssuedRow[]; truncated: boolean }> {
  const { data, error } = await supabase
    .from("invoices")
    .select("id,series,number,issue_date,payment_status,status,total_cents,counterparty_name")
    .eq("owner_id", userId)
    .eq("direction", "issued")
    .gte("issue_date", `${year}-01-01`)
    .lte("issue_date", `${year}-12-31`)
    .order("issue_date", { ascending: true })
    .order("id", { ascending: true })
    .limit(ISSUED_LIMIT)
    .returns<IssuedRow[]>();
  if (error) throw new Error("No se han podido cargar las facturas emitidas");
  return { rows: data ?? [], truncated: (data?.length ?? 0) >= ISSUED_LIMIT };
}

export interface FilingRow {
  model: string;
  status: string;
  filed_at: string | null;
  receipt_csv: string | null;
  receipt_document_id: string | null;
}

export async function loadFilings(supabase: SupabaseClient, userId: string, year: number, q: Quarter): Promise<FilingRow[]> {
  const { data, error } = await supabase
    .from("tax_filings")
    .select("model,status,filed_at,receipt_csv,receipt_document_id")
    .eq("owner_id", userId)
    .eq("fiscal_year", year)
    .eq("period", filingPeriod(q))
    .returns<FilingRow[]>();
  if (error) throw new Error("No se han podido cargar las presentaciones");
  return data ?? [];
}

export type CloseStatus = "ok" | "todo" | "info";
export interface CloseItem {
  id: string;
  status: CloseStatus;
  title: string;
  text: string;
  action?: { href: string; label: string };
  details?: string[];
}

export interface QuarterModel {
  model: FilingModel;
  title: string;
  due: string;
  /** Importe estimado por el motor (303 y 130); null si el panel no lo calcula para este modelo. */
  amount: { euros: number; outcome: "a_ingresar" | "a_compensar" | "sin_cuota" } | null;
  calculatorHref: string | null;
  filing: FilingRow | null;
}

export interface QuarterClose {
  year: number;
  quarter: Quarter;
  /** El trimestre aún no ha terminado: las cifras son provisionales. */
  provisional: boolean;
  items: CloseItem[];
  models: QuarterModel[];
  /** Resúmenes anuales que vencen tras el cierre del año (solo en el 4T): informativo. */
  annual: { model: string; title: string; due: string }[];
  warnings: string[];
}

const CALCULATOR: Partial<Record<FilingModel, string>> = {
  "303": "/calculadoras/modelo-303/",
  "130": "/calculadoras/modelo-130/",
  "131": "/calculadoras/modelo-131/",
  "111": "/calculadoras/modelo-111/",
  "115": "/calculadoras/modelo-115/",
};

/**
 * Lista de cierre de un trimestre calculada con los datos del cliente. Las cifras salen de `summarize` (libro registro y
 * motor fiscal), los modelos y plazos de `obligationsForProfile` (calendario del motor). Aquí no se calcula ningún impuesto.
 */
export function buildQuarterClose(input: {
  profile: ProfileRow;
  invoices: InvoiceRow[];
  issued: IssuedRow[];
  issuedTruncated: boolean;
  filings: FilingRow[];
  year: FiscalYear;
  quarter: Quarter;
  today: string;
}): QuarterClose {
  const { profile, invoices, issued, filings, year, quarter, today } = input;
  const range = quarterRange(year, quarter);
  const inQuarter = (d: string) => d >= range.from && d <= range.to;
  const s = summarize(profile, invoices, year, new Date(`${today}T12:00:00Z`));
  const items: CloseItem[] = [];
  const warnings: string[] = [];

  // 1. Gastos por revisar del trimestre.
  const toReview = invoices.filter((i) => i.direction === "received" && i.deductibility === "pending_review" && i.status !== "void" && inQuarter(i.issue_date));
  items.push(
    toReview.length === 0
      ? { id: "revisar", status: "ok", title: "Ningún gasto por revisar", text: "Todos los gastos del trimestre están marcados como deducibles o no." }
      : {
          id: "revisar",
          status: "todo",
          title: toReview.length === 1 ? "1 gasto por revisar" : `${toReview.length} gastos por revisar`,
          text: "Mientras no los marques como deducibles o no, no restan de tu beneficio y tu IRPF y tu IVA salen más altos de lo real.",
          action: { href: "/app/facturas/?filtro=revisar", label: "Revisar gastos" },
        },
  );

  // 2. Borradores sin confirmar.
  const drafts = invoices.filter((i) => i.status === "draft" && inQuarter(i.issue_date));
  items.push(
    drafts.length === 0
      ? { id: "borradores", status: "ok", title: "Sin borradores del trimestre", text: "Todas las facturas del trimestre están confirmadas." }
      : {
          id: "borradores",
          status: "todo",
          title: drafts.length === 1 ? "1 factura en borrador" : `${drafts.length} facturas en borrador`,
          text: "Un borrador no entra en el libro, ni en el 303 ni en el 130 hasta que lo confirmes.",
          action: { href: "/app/facturas/", label: "Ver facturas" },
        },
  );

  // 3. Facturas emitidas sin cobrar.
  const emitted = issued.filter((i) => i.status === "confirmed" && inQuarter(i.issue_date));
  const unpaid = emitted.filter((i) => i.payment_status === "pending");
  const unknownPay = emitted.filter((i) => i.payment_status === "unknown").length;
  const unpaidTotal = unpaid.reduce((a, i) => a + i.total_cents, 0);
  items.push(
    unpaid.length === 0
      ? { id: "cobros", status: "ok", title: "Sin facturas emitidas pendientes de cobro", text: unknownPay > 0 ? `${unknownPay} ${unknownPay === 1 ? "factura no indica" : "facturas no indican"} si está cobrada: no cuentan como pendientes.` : "No hay facturas emitidas del trimestre marcadas como pendientes de cobro." }
      : {
          id: "cobros",
          status: "info",
          title: unpaid.length === 1 ? "1 factura emitida sin cobrar" : `${unpaid.length} facturas emitidas sin cobrar`,
          text: "El IVA y el IRPF se declaran aunque no hayas cobrado (salvo criterio de caja): reserva ese dinero. Reclama el cobro si pasa de plazo.",
          details: unpaid.slice(0, 10).map((i) => `${i.number ?? "sin número"} · ${i.counterparty_name ?? "sin cliente"} · ${(i.total_cents / 100).toLocaleString("es-ES", { style: "currency", currency: "EUR" })}`).concat(unpaidTotal > 0 && unpaid.length > 10 ? [`y ${unpaid.length - 10} más`] : []),
          action: { href: "/app/facturas/", label: "Ver facturas" },
        },
  );

  // 4. Huecos de numeración (solo si las facturas emitidas llevan número).
  const numbered = issued.filter((i) => i.status !== "draft" && i.number);
  if (numbered.length < 2) {
    items.push({ id: "numeracion", status: "info", title: "Numeración sin comprobar", text: "Necesitas al menos dos facturas emitidas numeradas para detectar huecos en la numeración." });
  } else {
    const gaps: NumberingGap[] = findNumberingGaps(numbered, range);
    items.push(
      gaps.length === 0
        ? { id: "numeracion", status: "ok", title: "Numeración correlativa", text: "No hay saltos entre los números de tus facturas emitidas." }
        : {
            id: "numeracion",
            status: "todo",
            title: gaps.length === 1 ? "1 hueco en la numeración" : `${gaps.length} huecos en la numeración`,
            text: "La numeración de las facturas debe ser correlativa. Si falta una, localízala o documenta por qué se anuló.",
            details: gaps.map((g) => `${g.label}: ${g.missingCount === g.missing.length ? "falta" : "faltan"} ${g.missing.join(", ")}${g.missingCount > g.missing.length ? ` y ${g.missingCount - g.missing.length} más` : ""}`),
            action: { href: "/app/facturas/", label: "Ver facturas" },
          },
    );
  }
  if (input.issuedTruncated) warnings.push("Hay más facturas emitidas de las que se pueden comprobar a la vez: la numeración solo se ha revisado en parte.");

  // 5. Libros cuadrados: el libro registro y el 303 coinciden y ninguna factura se ha quedado fuera.
  const q303 = s.m303ByQuarter.get(quarter);
  const ledgerVatOut = s.quarterly[quarter - 1].vatOutCents;
  const matches = !q303 || Math.abs(Math.round(q303.result.totalOutputVat * 100) - ledgerVatOut) <= 1;
  items.push(
    s.warnings.length === 0 && matches
      ? { id: "libros", status: "ok", title: "Libros cuadrados", text: "El libro registro y el modelo 303 coinciden al céntimo y ninguna factura se ha quedado fuera de los cálculos.", action: { href: "/app/libros/", label: "Ver libros" } }
      : { id: "libros", status: "todo", title: "Los libros no cuadran", text: s.warnings.join(" ") || "El IVA repercutido del 303 no coincide con el libro registro: revisa las facturas del trimestre.", action: { href: "/app/libros/", label: "Revisar libros" } },
  );

  // 6. Modelos del trimestre, con plazos del motor y cifras del panel.
  const plan = obligationsForProfile(profileToObligations(profile, year, today));
  const period = `${quarter}T ${year}`;
  const models: QuarterModel[] = [];
  for (const o of plan.obligations) {
    if (o.applies !== "yes") continue;
    for (const d of o.deadlines) {
      if (d.period !== period || !isFilingModel(d.model)) continue;
      let amount: QuarterModel["amount"] = null;
      if (d.model === "303" && q303) {
        const r = q303.result.finalResult;
        amount = { euros: Math.abs(r), outcome: r > 0 ? "a_ingresar" : r < 0 ? "a_compensar" : "sin_cuota" };
      } else if (d.model === "130") {
        const r = s.m130ByQuarter.get(quarter);
        if (r) amount = { euros: r.result.amountToPay, outcome: r.result.amountToPay > 0 ? "a_ingresar" : "sin_cuota" };
      }
      models.push({ model: d.model, title: d.title, due: d.date, amount, calculatorHref: CALCULATOR[d.model] ?? null, filing: filings.find((f) => f.model === d.model) ?? null });
    }
  }
  models.sort((a, b) => a.due.localeCompare(b.due) || a.model.localeCompare(b.model));
  const annual =
    quarter === 4
      ? plan.obligations
          .filter((o) => o.applies !== "no")
          .flatMap((o) => o.deadlines)
          .filter((d) => d.period === String(year) && ["390", "190", "180", "347"].includes(d.model))
          .map((d) => ({ model: d.model, title: d.title, due: d.date }))
          .sort((a, b) => a.due.localeCompare(b.due) || a.model.localeCompare(b.model))
      : [];

  return { year, quarter, provisional: today <= range.to, items, models, annual, warnings };
}

export function isSupportedYear(y: number): y is FiscalYear {
  return (SUPPORTED_YEARS as readonly number[]).includes(y);
}
