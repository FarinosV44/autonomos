import "server-only";
import { SUPPORTED_YEARS, buildCalendar, buildLedger, LEDGER_QUARTERS, type LedgerBook, type LedgerQuarter, quarterDueDate, calculateModelo130, calculateModelo303FromInvoices, calculateTaxReserve, LedgerEntrySchema, type LedgerEntryInput, type FiscalYear, type Region } from "@cuadra/tax-engine";
import type { SupabaseClient } from "@supabase/supabase-js";
import { toLedgerEntry } from "@/lib/ledger-entry";
import { madridIso } from "@/lib/madrid-date";
import { unrecognisedVatWarning, vatRateRecognised } from "@/lib/vat-rates";
import { keysetAfter } from "./keyset";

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
 * En los gastos solo cuenta la parte deducible. El libro que llega aquí solo contiene facturas
 * con un tipo reconocido (ver summarize): las demás se excluyen y se avisan.
 */
function vatLines(book: LedgerBook, q: LedgerQuarter, deductible: boolean) {
  return book.byRate[q]
    .map((g) => ({
      base: (deductible ? g.deductibleBaseCents : g.baseCents) / 100,
      quota: (deductible ? g.deductibleVatCents : g.vatCents) / 100,
      rate: g.rate as 21 | 10 | 4 | 0,
    }))
    .filter((l) => !deductible || l.base !== 0 || l.quota !== 0);
}

function modelo303Of(ledger: { issued: LedgerBook; received: LedgerBook }, year: FiscalYear, q: LedgerQuarter) {
  return calculateModelo303FromInvoices({ fiscalYear: year, quarter: q, sales: vatLines(ledger.issued, q, false), purchases: vatLines(ledger.received, q, true) });
}


/** Tope de importes que admite el motor (MoneySchema): 100 M€. */
const MAX_ENGINE_EUR = 100_000_000;
/**
 * Tope para la reserva de impuestos: anualiza lo acumulado (×12 como mucho) y el motor admite hasta
 * 100 M€ anuales, así que por encima de 8 M€ se acota y se avisa en lugar de dar error.
 */
const MAX_RESERVE_EUR = 8_000_000;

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
  // Filas con importes o fechas fuera de rango: se omiten y se avisa (el panel nunca debe dar error 500).
  const valid: { inv: InvoiceRow; entry: LedgerEntryInput }[] = [];
  let skipped = 0;
  for (const inv of confirmed) {
    const entry = toLedgerEntry(inv);
    if (LedgerEntrySchema.safeParse(entry).success) valid.push({ inv, entry });
    else skipped += 1;
  }
  const ledger = buildLedger({ year, entries: valid.map((v) => v.entry) });
  // El 303 solo recoge tipos reconocidos: una factura con otro tipo (p. ej. 5 %) se queda en el libro y en
  // el 130, pero se excluye del 303 con aviso, en lugar de colarla como 0 % con cuota.
  const unrecognised = valid.filter((v) => !vatRateRecognised(v.inv));
  const ledger303 = unrecognised.length === 0 ? ledger : buildLedger({ year, entries: valid.filter((v) => vatRateRecognised(v.inv)).map((v) => v.entry) });
  const warnings: string[] = [];
  if (skipped > 0) warnings.push(`${skipped === 1 ? "1 factura tiene" : `${skipped} facturas tienen`} importes o fechas fuera de rango y no entra${skipped === 1 ? "" : "n"} en los cálculos: revísa${skipped === 1 ? "la" : "las"}.`);
  const vatWarning = unrecognisedVatWarning(unrecognised.map((v) => v.inv));
  if (vatWarning) warnings.push(vatWarning);
  // El 130 y el 303 usan los importes reales (con el tope del motor, 100 M€); solo la reserva, que anualiza, se acota más.
  let cappedEngine = false;
  let cappedReserve = false;
  /** Importe no negativo para el 130: acotado al máximo que admite el motor. */
  const money = (n: number) => {
    const v = nonNeg(n);
    if (v <= MAX_ENGINE_EUR) return v;
    cappedEngine = true;
    return MAX_ENGINE_EUR;
  };
  /** Importe no negativo para la reserva: acotado al máximo que admite una vez anualizado. */
  const nn = (n: number) => {
    const v = money(n);
    if (v <= MAX_RESERVE_EUR) return v;
    cappedReserve = true;
    return MAX_RESERVE_EUR;
  };
  const months = Array.from({ length: 12 }, (_, m) => ({ month: m + 1, income: 0, expenses: 0 }));
  for (const r of ledger.issued.rows) months[Number(r.date.slice(5, 7)) - 1].income += eur(r.baseCents);
  for (const r of ledger.received.rows) months[Number(r.date.slice(5, 7)) - 1].expenses += eur(r.deductibleBaseCents);
  const incomeYtd = eur(ledger.issued.year.baseCents);
  const expensesYtd = eur(ledger.received.year.deductibleBaseCents);
  const withholdingsYtd = eur(ledger.issued.year.withholdingCents);

  const m303 = modelo303Of(ledger303, year, currentQ);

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
        cumulativeIncome: money(eur(cum((k) => ledger.issued.quarters[k].baseCents))),
        cumulativeExpenses: money(eur(cum((k) => ledger.received.quarters[k].deductibleBaseCents))),
        cumulativeWithholdings: money(eur(cum((k) => ledger.issued.quarters[k].withholdingCents))),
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
    const prev303 = modelo303Of(ledger303, year, prevQ);
    prevVatOut = prev303.result.totalOutputVat;
    prevVatIn = prev303.result.totalInputVat;
  }

  const age = profile.birth_year ? Math.min(120, Math.max(16, year - profile.birth_year)) : 40;
  const reserve = calculateTaxReserve({
    fiscalYear: year,
    region,
    monthsElapsed,
    incomeToDate: nn(incomeYtd),
    expensesToDate: nn(expensesYtd),
    vatCollectedPending: nn(m303.result.totalOutputVat + prevVatOut),
    vatPaidPending: nn(m303.result.totalInputVat + prevVatIn),
    withholdingsToDate: nn(withholdingsYtd),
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

  if (cappedEngine) warnings.push("Hay importes superiores a 100 millones de euros: los cálculos se han acotado a ese máximo y no son fiables; revisa tus facturas.");
  else if (cappedReserve) warnings.push("Tus importes superan los 8 millones de euros: la reserva de impuestos se ha calculado con ese máximo (el 130 y el 303 usan tus cifras reales).");

  return {
    year,
    quarter: currentQ,
    /** Avisos sobre datos que no se han podido usar tal cual (se muestran en el panel y en Impuestos). */
    warnings,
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

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

const INVOICE_COLUMNS =
  "id,direction,number,issue_date,counterparty_name,concept,base_cents,vat_rate,vat_cents,withholding_cents,total_cents,category,deductibility,deductible_share,status";
const PAGE = 500;
const MAX_INVOICES = 20_000;

/**
 * Todas las facturas del usuario, por páginas con clave (issue_date desc, id asc): Supabase recorta
 * cada respuesta a max_rows (1000 por defecto) y un listado parcial daría cifras fiscales erróneas
 * sin avisar. Al superar MAX_INVOICES devuelve las más recientes con `truncated: true` (se avisa en
 * pantalla); con exactamente ese número se pide una página más y solo se marca si hay filas detrás.
 */
export async function loadAllInvoices(supabase: SupabaseClient, userId: string): Promise<{ invoices: InvoiceRow[]; truncated: boolean }> {
  const out: InvoiceRow[] = [];
  let after: { issue_date: string; id: string } | null = null;
  for (;;) {
    let q = supabase.from("invoices").select(INVOICE_COLUMNS).eq("owner_id", userId);
    if (after) q = q.or(keysetAfter(after, "desc"));
    const { data, error } = await q
      .order("issue_date", { ascending: false })
      .order("id", { ascending: true })
      .limit(PAGE)
      .returns<InvoiceRow[]>();
    if (error) throw new Error("No se han podido cargar las facturas");
    const rows = data ?? [];
    if (out.length + rows.length > MAX_INVOICES) {
      out.push(...rows.slice(0, MAX_INVOICES - out.length));
      return { invoices: out, truncated: true };
    }
    out.push(...rows);
    if (rows.length < PAGE) return { invoices: out, truncated: false };
    after = { issue_date: rows[rows.length - 1].issue_date, id: rows[rows.length - 1].id };
  }
}

export const TRUNCATED_WARNING = `Tienes más de ${MAX_INVOICES.toLocaleString("es-ES")} facturas: solo se han cargado las más recientes y las cifras pueden estar incompletas. Contacta con soporte.`;

export async function loadAccount(supabase: SupabaseClient, userId: string) {
  const [{ data: profile }, { invoices, truncated }] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", userId).single<ProfileRow>(),
    loadAllInvoices(supabase, userId),
  ]);
  /** Avisos de carga: se suman a los de summarize() en las pantallas. */
  const warnings = truncated ? [TRUNCATED_WARNING] : [];
  return { profile, invoices, warnings };
}
