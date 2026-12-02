import "server-only";
import { buildLedger, LedgerEntrySchema, type FiscalYear, type LedgerEntryInput, type LedgerQuarter, type LedgerResult } from "@cuadra/tax-engine";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { LedgerInvoice } from "@/lib/ledger-csv";
import { capQuarterCents, amortizationForAccount } from "@/lib/fixed-assets";
import { toLedgerEntry } from "@/lib/ledger-entry";
import { madridIso } from "@/lib/madrid-date";
import { loadFixedAssets } from "./account";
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
  /**
   * Bienes amortizables (#28): las facturas vinculadas a un bien figuran con gasto deducible 0 (su amortización las
   * sustituye, como en el 130 y la renta; su IVA no cambia) y la amortización se informa aparte, del ejercicio y por trimestre.
   */
  amortization: LedgerAmortization;
  /** Avisos de carga de los bienes (no se callan: sin ellos el libro no cuadra con el 130). */
  warnings: string[];
}

export interface LedgerAmortization {
  linkedInvoiceIds: ReadonlySet<string>;
  /** Amortización deducible de cada trimestre ya empezado (céntimos) y su suma. */
  quarterCents: [number, number, number, number];
  yearCents: number;
}

const NO_AMORTIZATION: LedgerAmortization = { linkedInvoiceIds: new Set(), quarterCents: [0, 0, 0, 0], yearCents: 0 };

/** Amortización del ejercicio con las mismas reglas que el resumen del panel (`amortizationForAccount`). */
async function loadLedgerAmortization(supabase: SupabaseClient, userId: string, year: number): Promise<{ amortization: LedgerAmortization; warnings: string[] }> {
  const loaded = await loadFixedAssets(supabase, userId);
  if (loaded.assets.length === 0) return { amortization: NO_AMORTIZATION, warnings: loaded.warnings };
  const { data: profile } = await supabase.from("profiles").select("irpf_regime,estimation_mode,entity_type").eq("id", userId).maybeSingle();
  const ids = [...new Set(loaded.assets.map((a) => a.invoice_id).filter((v): v is string => Boolean(v)))];
  let statuses: { id: string; status: string }[] = [];
  if (ids.length > 0) {
    const { data, error } = await supabase.from("invoices").select("id,status").eq("owner_id", userId).in("id", ids);
    if (error) throw new Error("No se han podido cargar las facturas");
    statuses = (data ?? []) as { id: string; status: string }[];
  }
  const a = amortizationForAccount(profile ?? {}, statuses, loaded.assets, year as FiscalYear);
  const today = madridIso();
  const currentQ = Number(today.slice(0, 4)) === year ? Math.floor((Number(today.slice(5, 7)) - 1) / 3) + 1 : 4;
  const quarterCents = capQuarterCents(a.calc?.result.quarterDeductibleCents ?? [0, 0, 0, 0], currentQ);
  return { amortization: { linkedInvoiceIds: a.linkedInvoiceIds, quarterCents, yearCents: quarterCents.reduce((s, c) => s + c, 0) }, warnings: [...loaded.warnings, ...a.warnings] };
}

/** Carga las facturas del ejercicio y deja que el motor fiscal agrupe y sume. */
export async function loadLedger(supabase: SupabaseClient, userId: string, year: number, quarter: LedgerQuarter | null): Promise<LedgerView> {
  const invoices = await loadLedgerInvoices(supabase, userId, year);
  const { amortization, warnings } = await loadLedgerAmortization(supabase, userId, year);
  const entries: LedgerEntryInput[] = [];
  let skipped = 0;
  for (const i of invoices) {
    const e = toLedgerEntry(i);
    if (amortization.linkedInvoiceIds.has(i.id)) e.deductiblePercent = 0;
    if (LedgerEntrySchema.safeParse(e).success) entries.push(e);
    else skipped += 1;
  }
  const ledger = buildLedger({ year, quarter: quarter ?? undefined, entries });
  return { year, quarter, ledger, invoices, skipped, amortization, warnings };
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
