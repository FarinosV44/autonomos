import "server-only";
import { buildLedger, type LedgerQuarter, type LedgerResult } from "@cuadra/tax-engine";
import type { SupabaseClient } from "@supabase/supabase-js";
import { deductiblePercent, type LedgerInvoice } from "@/lib/ledger-csv";

/**
 * Servicio de los libros registro. Recibe un cliente de SESIÓN (RLS) y, además de RLS,
 * filtra por owner_id igual que loadAllInvoices: defensa en profundidad. Solo facturas
 * confirmadas (los borradores y las anuladas no son asientos del libro).
 */

const COLUMNS =
  "id,direction,series,number,issue_date,counterparty_name,counterparty_tax_id,concept,base_cents,vat_rate,vat_cents,withholding_rate,withholding_cents,total_cents,category,deductibility,deductible_share,is_rectifying";
const PAGE = 500;
const MAX_INVOICES = 20_000;

export const LEDGER_MIN_YEAR = 2000;
export const LEDGER_MAX_YEAR = 2100;

const num = (v: unknown) => Number(v ?? 0);

interface RawInvoice extends Omit<LedgerInvoice, "base_cents" | "vat_rate" | "vat_cents" | "withholding_rate" | "withholding_cents" | "total_cents" | "deductible_share"> {
  base_cents: number | string;
  vat_rate: number | string;
  vat_cents: number | string;
  withholding_rate: number | string | null;
  withholding_cents: number | string;
  total_cents: number | string;
  deductible_share: number | string | null;
}

/** Facturas confirmadas del usuario en el ejercicio, por páginas (Supabase recorta cada respuesta). */
export async function loadLedgerInvoices(supabase: SupabaseClient, userId: string, year: number): Promise<LedgerInvoice[]> {
  const out: LedgerInvoice[] = [];
  for (let from = 0; from < MAX_INVOICES; from += PAGE) {
    const { data, error } = await supabase
      .from("invoices")
      .select(COLUMNS)
      .eq("owner_id", userId)
      .eq("status", "confirmed")
      .gte("issue_date", `${year}-01-01`)
      .lte("issue_date", `${year}-12-31`)
      .order("issue_date", { ascending: true })
      .order("id", { ascending: true })
      .range(from, from + PAGE - 1)
      .returns<RawInvoice[]>();
    if (error) throw new Error("No se han podido cargar las facturas");
    for (const r of data ?? []) {
      out.push({
        ...r,
        base_cents: num(r.base_cents),
        vat_rate: num(r.vat_rate),
        vat_cents: num(r.vat_cents),
        withholding_rate: num(r.withholding_rate),
        withholding_cents: num(r.withholding_cents),
        total_cents: num(r.total_cents),
        deductible_share: r.deductible_share === null ? null : num(r.deductible_share),
      });
    }
    if (!data || data.length < PAGE) break;
  }
  return out;
}

export interface LedgerView {
  year: number;
  quarter: LedgerQuarter | null;
  ledger: LedgerResult;
  invoices: LedgerInvoice[];
}

/** Carga las facturas del ejercicio y deja que el motor fiscal agrupe y sume. */
export async function loadLedger(supabase: SupabaseClient, userId: string, year: number, quarter: LedgerQuarter | null): Promise<LedgerView> {
  const invoices = await loadLedgerInvoices(supabase, userId, year);
  const ledger = buildLedger({
    year,
    quarter: quarter ?? undefined,
    entries: invoices.map((i) => ({
      id: i.id,
      direction: i.direction,
      date: i.issue_date,
      baseCents: i.base_cents,
      vatCents: i.vat_cents,
      withholdingCents: i.withholding_cents,
      totalCents: i.total_cents,
      deductiblePercent: deductiblePercent(i),
    })),
  });
  return { year, quarter, ledger, invoices };
}

/** Parámetros de consulta → ejercicio y trimestre válidos, o null si no lo son. */
export function parseLedgerQuery(rawYear: string | null | undefined, rawQuarter: string | null | undefined, defaultYear: number): { year: number; quarter: LedgerQuarter | null } | null {
  let year = defaultYear;
  if (rawYear !== null && rawYear !== undefined && rawYear !== "") {
    if (!/^\d{4}$/.test(rawYear)) return null;
    year = Number(rawYear);
    if (year < LEDGER_MIN_YEAR || year > LEDGER_MAX_YEAR) return null;
  }
  let quarter: LedgerQuarter | null = null;
  if (rawQuarter !== null && rawQuarter !== undefined && rawQuarter !== "" && rawQuarter !== "all") {
    if (!/^[1-4]$/.test(rawQuarter)) return null;
    quarter = Number(rawQuarter) as LedgerQuarter;
  }
  return { year, quarter };
}
