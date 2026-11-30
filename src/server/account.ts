import "server-only";
import { SUPPORTED_YEARS, buildCalendar, buildLedger, LEDGER_QUARTERS, type LedgerBook, type LedgerQuarter, quarterDueDate, calculateModelo130, calculateModelo303, calculateTaxReserve, type FiscalYear, type Region } from "@cuadra/tax-engine";
import type { SupabaseClient } from "@supabase/supabase-js";
import { toLedgerEntry } from "@/lib/ledger-entry";
import { madridIso } from "@/lib/madrid-date";

export { madridIso };

/**
 * Servicio de dominio de la cuenta del cliente. Lo usan el panel web y (fase siguiente)
 * las herramientas MCP de lectura de cuenta. Siempre recibe un cliente de SESIÓN:
 * el aislamiento lo garantiza RLS, no este código.
 */

export interface InvoiceRow {
  id: string;
  direction: "issued" | "received";
  number: string | null;
  issue_date: string;
  counterparty_name: string | null;
  concept: string | null;
  base_cents: number;
  vat_rate: number;
  vat_cents: number;
  withholding_cents: number;
  total_cents: number;
  category: string | null;
  deductibility: string;
  deductible_share: number | null;
  status: string;
}

export interface ProfileRow {
  id: string;
  full_name: string | null;
  region: Region | null;
  entity_type: string;
  irpf_regime: string | null;
  has_employees: boolean;
  rents_premises: boolean;
  intra_eu: boolean;
  birth_year: number | null;
  descendants_ages: number[];
  onboarding_step: string;
}

const eur = (c: number) => c / 100;
const quarterOf = (iso: string) => (Math.floor((Number(iso.slice(5, 7)) - 1) / 3) + 1) as 1 | 2 | 3 | 4;
const nonNeg = (n: number) => Math.max(0, round2(n));


/**
 * Ejercicio que puede calcular el motor para la fecha dada. Si el año en curso aún no
 * tiene parámetros publicados, devuelve el último disponible y lo indica.
 */
export function resolveFiscalYear(now = new Date()): { year: FiscalYear; currentYear: number; unsupported: boolean } {
  const currentYear = Number(madridIso(now).slice(0, 4));
  const max = Math.max(...SUPPORTED_YEARS) as FiscalYear;
  const min = Math.min(...SUPPORTED_YEARS) as FiscalYear;
  if ((SUPPORTED_YEARS as readonly number[]).includes(currentYear)) return { year: currentYear as FiscalYear, currentYear, unsupported: false };
  return { year: currentYear > max ? max : min, currentYear, unsupported: currentYear > max };
}

/**
 * Líneas del 303 de un trimestre a partir del libro registro: base y cuota por tipo tal como
 * constan en las facturas (la cuota es la suma de las cuotas registradas, no tipo × base).
 * En los gastos solo cuenta la parte deducible. Un tipo no vigente (p. ej. 5 %) se agrupa con
 * el 0 % pero conserva su cuota registrada, para no perder IVA que figura en la factura.
 */
function vatLines(book: LedgerBook, q: LedgerQuarter, deductible: boolean) {
  return book.byRate[q]
    .map((g) => ({
      base: (deductible ? g.deductibleBaseCents : g.baseCents) / 100,
      quota: (deductible ? g.deductibleVatCents : g.vatCents) / 100,
      rate: rateOf(g.rate),
    }))
    .filter((l) => !deductible || l.base !== 0 || l.quota !== 0);
}

function modelo303Of(ledger: { issued: LedgerBook; received: LedgerBook }, year: FiscalYear, q: LedgerQuarter) {
  return calculateModelo303({ fiscalYear: year, quarter: q, sales: vatLines(ledger.issued, q, false), purchases: vatLines(ledger.received, q, true) });
}

/** Resumen calculado con el motor fiscal a partir de las facturas confirmadas. */
export function summarize(profile: ProfileRow, invoices: InvoiceRow[], year: FiscalYear, now = new Date()) {
  const todayIso = madridIso(now);
  const thisYear = Number(todayIso.slice(0, 4));
  const confirmed = invoices.filter((i) => i.status === "confirmed" && i.issue_date.startsWith(String(year)));
  const currentQ = thisYear === year ? quarterOf(todayIso) : 4;
  const monthsElapsed = thisYear === year ? Number(todayIso.slice(5, 7)) : 12;
  const region: Region = profile.region ?? "otra";

  // Única fuente de las cifras: el libro registro del motor (céntimos por factura). El 130 y el 303
  // se alimentan de sus totales, así que nunca discrepan de lo que ve el cliente en /app/libros/.
  const ledger = buildLedger({ year, entries: confirmed.map(toLedgerEntry) });
  const months = Array.from({ length: 12 }, (_, m) => ({ month: m + 1, income: 0, expenses: 0 }));
  for (const r of ledger.issued.rows) months[Number(r.date.slice(5, 7)) - 1].income += eur(r.baseCents);
  for (const r of ledger.received.rows) months[Number(r.date.slice(5, 7)) - 1].expenses += eur(r.deductibleBaseCents);
  const incomeYtd = eur(ledger.issued.year.baseCents);
  const expensesYtd = eur(ledger.received.year.deductibleBaseCents);
  const withholdingsYtd = eur(ledger.issued.year.withholdingCents);

  const m303 = modelo303Of(ledger, year, currentQ);

  // Modelo 130 trimestre a trimestre: cada uno descuenta los pagos fraccionados anteriores
  // (casilla 05). Los acumulados se acotan a cero: un abono no puede dejar el año en negativo.
  const directa = profile.irpf_regime === "directa" || !profile.irpf_regime;
  let m130: ReturnType<typeof calculateModelo130> | null = null;
  let paid130BeforeCurrent = 0;
  // Para la reserva solo se descuenta lo que ya ha vencido: hasta el día 20 del primer mes
  // del trimestre, el 130 del trimestre anterior aún está por pagar.
  let paid130Due = 0;
  if (directa) {
    for (let q = 1 as 1 | 2 | 3 | 4; q <= currentQ; q = (q + 1) as 1 | 2 | 3 | 4) {
      const upTo = LEDGER_QUARTERS.filter((k) => k <= q);
      const cum = (pick: (k: LedgerQuarter) => number) => upTo.reduce((a, k) => a + pick(k), 0);
      const r = calculateModelo130({
        fiscalYear: year,
        quarter: q,
        cumulativeIncome: nonNeg(eur(cum((k) => ledger.issued.quarters[k].baseCents))),
        cumulativeExpenses: nonNeg(eur(cum((k) => ledger.received.quarters[k].deductibleBaseCents))),
        cumulativeWithholdings: nonNeg(eur(cum((k) => ledger.issued.quarters[k].withholdingCents))),
        previousPayments: round2(paid130BeforeCurrent),
      });
      if (q === currentQ) m130 = r;
      else {
        paid130BeforeCurrent += r.result.amountToPay;
        if (quarterDueDate(year, q) < todayIso) paid130Due += r.result.amountToPay;
      }
      if (q === 4) break;
    }
  }

  // IVA del trimestre anterior todavía no vencido: sigue siendo dinero de Hacienda.
  let prevVatOut = 0;
  let prevVatIn = 0;
  if (currentQ > 1 && quarterDueDate(year, (currentQ - 1) as 1 | 2 | 3) >= todayIso) {
    const prevQ = (currentQ - 1) as 1 | 2 | 3;
    const prev303 = modelo303Of(ledger, year, prevQ);
    prevVatOut = prev303.result.totalOutputVat;
    prevVatIn = prev303.result.totalInputVat;
  }

  const age = profile.birth_year ? Math.min(120, Math.max(16, year - profile.birth_year)) : 40;
  const reserve = calculateTaxReserve({
    fiscalYear: year,
    region,
    monthsElapsed,
    incomeToDate: nonNeg(incomeYtd),
    expensesToDate: nonNeg(expensesYtd),
    vatCollectedPending: Math.max(0, round2(m303.result.totalOutputVat + prevVatOut)),
    vatPaidPending: Math.max(0, round2(m303.result.totalInputVat + prevVatIn)),
    withholdingsToDate: nonNeg(withholdingsYtd),
    modelo130PaidToDate: round2(paid130Due),
    descendantsAges: profile.descendants_ages ?? [],
    age,
  });

  // Próximos plazos: el calendario es anual, así que se une con el del año siguiente
  // para que a final de año sigan apareciendo los vencimientos de enero.
  const calendarInput = {
    entity: (profile.entity_type === "sociedad" ? "sociedad" : "autonomo") as "sociedad" | "autonomo",
    irpfRegime: (profile.irpf_regime as "directa" | "modulos" | "exento_130") ?? "directa",
    employees: profile.has_employees,
    rentsPremises: profile.rents_premises,
    intraEu: profile.intra_eu,
  };
  const calYears = [thisYear, thisYear + 1].filter((y) => y >= 2025 && y <= 2027);
  const seen = new Set<string>();
  const upcoming = calYears
    .flatMap((y) => buildCalendar({ year: y, ...calendarInput }).deadlines)
    .filter((d) => d.date >= todayIso && !seen.has(d.key) && (seen.add(d.key), true))
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 4);

  return {
    year,
    quarter: currentQ,
    incomeYtd: round2(incomeYtd),
    expensesYtd: round2(expensesYtd),
    profitYtd: round2(incomeYtd - expensesYtd),
    months,
    modelo303: m303,
    modelo130: m130,
    /** 130 de trimestres anteriores cuyo plazo ya ha vencido (descontados de la reserva). */
    modelo130PaidToDate: round2(paid130Due),
    reserve,
    upcoming,
    /** Facturas confirmadas de ejercicios que el motor aún no calcula (no entran en las cifras). */
    outOfYearInvoices: invoices.filter((i) => i.status === "confirmed" && Number(i.issue_date.slice(0, 4)) > year).length,
    pendingReview: invoices.filter((i) => i.deductibility === "pending_review" && i.direction === "received").length,
    drafts: invoices.filter((i) => i.status === "draft").length,
  };
}

function rateOf(r: number): 21 | 10 | 4 | 0 {
  const n = Number(r);
  return n === 21 || n === 10 || n === 4 ? n : 0;
}
function round2(n: number) {
  return Math.round(n * 100) / 100;
}

const INVOICE_COLUMNS =
  "id,direction,number,issue_date,counterparty_name,concept,base_cents,vat_rate,vat_cents,withholding_cents,total_cents,category,deductibility,deductible_share,status";
const PAGE = 500;
const MAX_INVOICES = 20_000;

/**
 * Todas las facturas del usuario, por páginas: Supabase recorta cada respuesta a max_rows
 * (1000 por defecto) y un listado parcial daría cifras fiscales erróneas sin avisar.
 */
async function loadAllInvoices(supabase: SupabaseClient, userId: string): Promise<InvoiceRow[]> {
  const out: InvoiceRow[] = [];
  for (let from = 0; from < MAX_INVOICES; from += PAGE) {
    const { data, error } = await supabase
      .from("invoices")
      .select(INVOICE_COLUMNS)
      .eq("owner_id", userId)
      .order("issue_date", { ascending: false })
      .order("id", { ascending: true })
      .range(from, from + PAGE - 1)
      .returns<InvoiceRow[]>();
    if (error) throw new Error("No se han podido cargar las facturas");
    out.push(...(data ?? []));
    if (!data || data.length < PAGE) break;
  }
  return out;
}

export async function loadAccount(supabase: SupabaseClient, userId: string) {
  const [{ data: profile }, invoices] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", userId).single<ProfileRow>(),
    loadAllInvoices(supabase, userId),
  ]);
  return { profile, invoices };
}
