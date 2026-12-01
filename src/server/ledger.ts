import "server-only";
import { buildLedger, LedgerEntrySchema, type LedgerEntryInput, type LedgerQuarter, type LedgerResult } from "@cuadra/tax-engine";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { LedgerInvoice } from "@/lib/ledger-csv";
import { toLedgerEntry } from "@/lib/ledger-entry";
import { keysetAfter } from "./keyset";

/**
 * Servicio de los libros registro. Recibe un cliente de SESIÓN (RLS) y filtra además por
 * owner_id. Ese filtro es imprescindible, no cosmético: la política `invoices_select` deja leer
 * las facturas de los clientes a administradores y profesionales asignados
 * (`can_access_client`), así que sin él el libro de un profesional mezclaría sus clientes con
 * los suyos. Solo facturas confirmadas (los borradores y las anuladas no son asientos).
 */

const COLUMNS =
  "id,direction,series,number,issue_date,counterparty_name,counterparty_tax_id,concept,base_cents,vat_rate,vat_cents,withholding_rate,withholding_cents,total_cents,category,deductibility,deductible_share,deductible_share_iva,is_rectifying";
const PAGE = 500;
/** Tope de facturas por ejercicio. Si se alcanza NO se devuelve un libro incompleto: se falla. */
export const MAX_LEDGER_INVOICES = 20_000;

export const LEDGER_MIN_YEAR = 2000;
export const LEDGER_MAX_YEAR = 2100;

/** El ejercicio tiene más facturas de las que se pueden mostrar o exportar con garantías. */
export class LedgerTooLargeError extends Error {
  constructor() {
    super(`El ejercicio tiene ${MAX_LEDGER_INVOICES} facturas o más`);
    this.name = "LedgerTooLargeError";
  }
}

const num = (v: unknown) => Number(v ?? 0);

type Raw = Omit<LedgerInvoice, "base_cents" | "vat_rate" | "vat_cents" | "withholding_rate" | "withholding_cents" | "total_cents" | "deductible_share" | "deductible_share_iva"> & {
  base_cents: number | string;
  vat_rate: number | string;
  vat_cents: number | string;
  withholding_rate: number | string | null;
  withholding_cents: number | string;
  total_cents: number | string;
  deductible_share: number | string | null;
  deductible_share_iva?: number | string | null;
};

/**
 * Facturas confirmadas del usuario en el ejercicio, con paginación por clave (issue_date, id).
 * Si hay más de MAX_LEDGER_INVOICES lanza LedgerTooLargeError; con exactamente ese número de
 * facturas se pide una página más y solo se falla si realmente hay filas detrás.
 */
export async function loadLedgerInvoices(supabase: SupabaseClient, userId: string, year: number): Promise<LedgerInvoice[]> {
  const out: LedgerInvoice[] = [];
  let after: { issue_date: string; id: string } | null = null;
  for (;;) {
    let q = supabase
      .from("invoices")
      .select(COLUMNS)
      .eq("owner_id", userId)
      .eq("status", "confirmed")
      .gte("issue_date", `${year}-01-01`)
      .lte("issue_date", `${year}-12-31`);
    if (after) q = q.or(keysetAfter(after, "asc"));
    const { data, error } = await q
      .order("issue_date", { ascending: true })
      .order("id", { ascending: true })
      .limit(PAGE)
      .returns<Raw[]>();
    if (error) throw new Error("No se han podido cargar las facturas");
    const rows = data ?? [];
    if (out.length + rows.length > MAX_LEDGER_INVOICES) throw new LedgerTooLargeError();
    for (const r of rows) {
      out.push({
        ...r,
        base_cents: num(r.base_cents),
        vat_rate: num(r.vat_rate),
        vat_cents: num(r.vat_cents),
        withholding_rate: num(r.withholding_rate),
        withholding_cents: num(r.withholding_cents),
        total_cents: num(r.total_cents),
        deductible_share: r.deductible_share === null ? null : num(r.deductible_share),
        deductible_share_iva: r.deductible_share_iva == null ? null : num(r.deductible_share_iva),
      });
    }
    if (rows.length < PAGE) return out;
    const last = rows[rows.length - 1];
    after = { issue_date: last.issue_date, id: last.id };
  }
}

export interface LedgerView {
  year: number;
  quarter: LedgerQuarter | null;
  ledger: LedgerResult;
  invoices: LedgerInvoice[];
  /** Facturas con importes o fechas fuera de rango que NO están en el libro (no se oculta: se avisa). */
  skipped: number;
}

/** Carga las facturas del ejercicio y deja que el motor fiscal agrupe y sume. */
export async function loadLedger(supabase: SupabaseClient, userId: string, year: number, quarter: LedgerQuarter | null): Promise<LedgerView> {
  const invoices = await loadLedgerInvoices(supabase, userId, year);
  const entries: LedgerEntryInput[] = [];
  let skipped = 0;
  for (const i of invoices) {
    const e = toLedgerEntry(i);
    if (LedgerEntrySchema.safeParse(e).success) entries.push(e);
    else skipped += 1;
  }
  const ledger = buildLedger({ year, quarter: quarter ?? undefined, entries });
  return { year, quarter, ledger, invoices, skipped };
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
