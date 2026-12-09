import { cache } from "react";
import "server-only";
import { SUPPORTED_YEARS, isProvisionalYear, analyzeReceivables, analyzePayables, isInvestmentGood, buildCalendar, buildLedger, LEDGER_QUARTERS, type LedgerBook, type LedgerQuarter, quarterDueDate, calculateModelo130, calculateModelo303FromInvoices, calculateTaxReserve, calculateMoneySplit, calculateRetaRegularization, retaMonthlyFee, LedgerEntrySchema, type LedgerEntryInput, type FiscalYear, type Modelo303FromInvoicesInput, type Region } from "@cuadra/tax-engine";
import type { SupabaseClient } from "@supabase/supabase-js";
import { toLedgerEntry } from "@/lib/ledger-entry";
import { FIXED_ASSET_COLUMNS, amortizationForAccount, capQuarterCents, normaliseAssetRow, type FixedAssetRow } from "@/lib/fixed-assets";
import { withholdingQuarter } from "@/lib/withholdings";
import { quarterToClose } from "@/lib/quarter-close";
import { madridIso } from "@/lib/madrid-date";
import { unrecognisedVatWarning, vatRateRecognised } from "@/lib/vat-rates";
import { openItems } from "@/lib/open-items";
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
  /** Serie de numeración (facturas emitidas). */
  series?: string | null;
  counterparty_tax_id?: string | null;
  withholding_rate?: number | null;
  /** Clase de retención practicada en un gasto: va al modelo 111 (profesional) o al 115 (alquiler). */
  withholding_kind?: "profesional" | "alquiler" | null;
  /** Fecha de pago (gasto) o de cobro (ingreso): en un gasto con retención decide el trimestre del 111 o 115. */
  payment_date?: string | null;
  /** % de IVA deducible si difiere del del IRPF (vehículo de uso mixto…). */
  deductible_share_iva?: number | string | null;
  /** Estado de cobro de una factura emitida: unknown se trata como cobrada. */
  payment_status?: "unknown" | "pending" | "paid" | null;
  /** Vencimiento pactado de una factura emitida (aaaa-mm-dd). */
  due_date?: string | null;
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
  /** Base de cotización mensual elegida en el RETA (€/mes); null si no se ha indicado. */
  reta_base_monthly?: number | null;
  /** Inicio de la actividad (aaaa-mm-dd): el rendimiento anual se proyecta solo desde esa fecha. */
  activity_start_date?: string | null;
  /** Fin de la tarifa plana (aaaa-mm-dd): mientras dure, la cuota no se regulariza. */
  flat_rate_until?: string | null;
  /** «Tu año fiscal» (migración 20261201000900). */
  iae_code?: string | null;
  vat_regime?: "general" | "recargo_equivalencia" | "exento" | "criterio_caja" | null;
  estimation_mode?: "directa_simplificada" | "directa_normal" | "modulos" | null;
  bills_companies?: boolean | null;
  expected_net_monthly?: number | string | null;
  /** Porcentaje de la vivienda habitual afecto a la actividad (m² dedicados / m² totales × 100); sirve para sugerir el 30 % de los suministros. */
  home_office_percent?: number | null;
}

/**
 * Meses de actividad en el ejercicio hasta hoy: desde enero, o desde el mes de inicio de la actividad si empezó
 * este año (mes de inicio incluido). Un inicio futuro o de otro año no cambia nada. Entre 1 y 12.
 */
export function activityMonths(monthsFromJanuary: number, year: number, startDate: string | null | undefined): number {
  if (!startDate || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(startDate) || Number(startDate.slice(0, 4)) !== year) return monthsFromJanuary;
  return Math.min(12, Math.max(1, monthsFromJanuary - Number(startDate.slice(5, 7)) + 1));
}

/** Plazo del calendario con la cifra estimada de su modelo cuando el panel puede calcularla. */
export interface UpcomingDeadline {
  key: string;
  date: string;
  model: string;
  title: string;
  period: string;
  /** Importe estimado (303 y 130); null si el panel no lo calcula para este modelo. */
  estimate: { amount: number; outcome: "a_ingresar" | "a_compensar" | "sin_cuota"; provisional: boolean } | null;
}

const eur = (c: number) => c / 100;
const quarterOf = (iso: string) => (Math.floor((Number(iso.slice(5, 7)) - 1) / 3) + 1) as 1 | 2 | 3 | 4;
const nonNeg = (n: number) => Math.max(0, round2(n));


/**
 * Ejercicio que puede calcular el motor para la fecha dada. Si el año en curso aún no
 * tiene parámetros publicados, devuelve el último disponible y lo indica.
 */
export function resolveFiscalYear(now = new Date()): { year: FiscalYear; currentYear: number; unsupported: boolean; provisional: boolean } {
  const currentYear = Number(madridIso(now).slice(0, 4));
  const max = Math.max(...SUPPORTED_YEARS) as FiscalYear;
  const min = Math.min(...SUPPORTED_YEARS) as FiscalYear;
  if ((SUPPORTED_YEARS as readonly number[]).includes(currentYear)) return { year: currentYear as FiscalYear, currentYear, unsupported: false, provisional: isProvisionalYear(currentYear) };
  const year = currentYear > max ? max : min;
  return { year, currentYear, unsupported: currentYear > max, provisional: isProvisionalYear(year) };
}

/**
 * Qué ejercicio y trimestre se enseñan por defecto en «Impuestos» y en las hojas de presentación. Mientras el plazo del 4T del
 * año anterior no ha vencido (en enero, hasta el 20 de enero o el 30 de enero según el modelo), lo que toca presentar es el 4T
 * del ejercicio anterior con SUS parámetros, no el 1T del año nuevo (que aún no ha terminado). Pasado ese plazo, el trimestre en curso.
 * `quarter` va vacío cuando se usa el trimestre en curso del ejercicio (comportamiento de siempre).
 */
export function resolveViewPeriod(now = new Date()): { fy: ReturnType<typeof resolveFiscalYear>; quarter: 1 | 2 | 3 | 4 | null } {
  const fy = resolveFiscalYear(now);
  const today = madridIso(now);
  const close = quarterToClose(today);
  if (close.year < fy.currentYear && (SUPPORTED_YEARS as readonly number[]).includes(close.year)) {
    const year = close.year as FiscalYear;
    return { fy: { year, currentYear: fy.currentYear, unsupported: false, provisional: isProvisionalYear(year) }, quarter: close.quarter };
  }
  return { fy, quarter: null };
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
      base: (deductible ? g.deductibleVatBaseCents : g.baseCents) / 100,
      quota: (deductible ? g.deductibleVatCents : g.vatCents) / 100,
      rate: g.rate as 21 | 10 | 4 | 0,
    }))
    .filter((l) => !deductible || l.base !== 0 || l.quota !== 0);
}

/**
 * `investment`: libro de los gastos que son bienes de inversión del IVA (equipos de más de 3.005,06 €, art. 108 LIVA): su
 * base y su cuota deducibles van a las casillas 30 y 31, no a las 28 y 29.
 */
function input303Of(ledger: { issued: LedgerBook; received: LedgerBook }, investment: { received: LedgerBook }, year: FiscalYear, q: LedgerQuarter): Modelo303FromInvoicesInput {
  const inv = investment.received.quarters[q];
  return {
    fiscalYear: year,
    quarter: q,
    sales: vatLines(ledger.issued, q, false),
    purchases: vatLines(ledger.received, q, true),
    investmentBase: Math.max(0, inv.deductibleVatBaseCents) / 100,
    investmentVat: Math.max(0, inv.deductibleVatCents) / 100,
  };
}

function modelo303Of(ledger: { issued: LedgerBook; received: LedgerBook }, investment: { received: LedgerBook }, year: FiscalYear, q: LedgerQuarter) {
  return calculateModelo303FromInvoices(input303Of(ledger, investment, year, q));
}


/**
 * Próximos plazos del calendario para el perfil: el calendario es anual, así que se une con el del año
 * siguiente para que a final de año sigan apareciendo los vencimientos de enero. Ordenados por fecha.
 */
export function relevantDeadlines(profile: Pick<ProfileRow, "entity_type" | "irpf_regime" | "has_employees" | "rents_premises" | "intra_eu"> & Partial<Pick<ProfileRow, "vat_regime">>, todayIso: string) {
  const thisYear = Number(todayIso.slice(0, 4));
  const calendarInput = {
    entity: (profile.entity_type === "sociedad" ? "sociedad" : "autonomo") as "sociedad" | "autonomo",
    irpfRegime: (profile.irpf_regime as "directa" | "modulos" | "exento_130") ?? "directa",
    employees: profile.has_employees,
    rentsPremises: profile.rents_premises,
    intraEu: profile.intra_eu,
    // 303 y 390 solo en régimen general o criterio de caja (recargo de equivalencia y actividades exentas no los presentan).
    vat: !profile.vat_regime || profile.vat_regime === "general" || profile.vat_regime === "criterio_caja",
  };
  const seen = new Set<string>();
  return [thisYear, thisYear + 1]
    .filter((y) => y >= 2025 && y <= 2027)
    .flatMap((y) => buildCalendar({ year: y, ...calendarInput }).deadlines)
    .filter((d) => d.date >= todayIso && !seen.has(d.key) && (seen.add(d.key), true))
    .sort((a, b) => a.date.localeCompare(b.date));
}

/** Tope de importes que admite el motor (MoneySchema): 100 M€. */
const MAX_ENGINE_EUR = 100_000_000;
/**
 * Tope para la reserva de impuestos: anualiza lo acumulado (×12 como mucho) y el motor admite hasta
 * 100 M€ anuales, así que por encima de 8 M€ se acota y se avisa en lugar de dar error.
 */
const MAX_RESERVE_EUR = 8_000_000;

/** Resumen calculado con el motor fiscal a partir de las facturas confirmadas. */
export function summarize(profile: ProfileRow, invoices: InvoiceRow[], year: FiscalYear, now = new Date(), assets: readonly FixedAssetRow[] = []) {
  const todayIso = madridIso(now);
  const thisYear = Number(todayIso.slice(0, 4));
  const confirmed = invoices.filter((i) => i.status === "confirmed" && i.issue_date.startsWith(String(year)));
  const currentQ = thisYear === year ? quarterOf(todayIso) : 4;
  const monthsElapsed = thisYear === year ? Number(todayIso.slice(5, 7)) : 12;
  const region: Region = profile.region ?? "otra";

  // Única fuente de las cifras: el libro registro del motor (céntimos por factura). El 130 y el 303
  // se alimentan de sus totales, así que nunca discrepan de lo que ve el cliente en /app/libros/.
  // Filas con importes o fechas fuera de rango: se omiten y se avisa (el panel nunca debe dar error 500).
  // Bienes amortizables (#28): la amortización del ejercicio es un gasto más del 130 y de la renta, y la factura de compra de un
  // bien deja de contar como gasto corriente (no se cuenta dos veces); su IVA no cambia.
  const amortization = amortizationForAccount(profile, invoices, assets, year);
  const valid: { inv: InvoiceRow; entry: LedgerEntryInput }[] = [];
  let skipped = 0;
  for (const inv of confirmed) {
    const entry = toLedgerEntry(inv);
    if (amortization.linkedInvoiceIds.has(inv.id)) entry.deductiblePercent = 0;
    if (LedgerEntrySchema.safeParse(entry).success) valid.push({ inv, entry });
    else skipped += 1;
  }
  const ledger = buildLedger({ year, entries: valid.map((v) => v.entry) });
  // El 303 solo recoge tipos reconocidos: una factura con otro tipo (p. ej. 5 %) se queda en el libro y en
  // el 130, pero se excluye del 303 con aviso, en lugar de colarla como 0 % con cuota.
  const unrecognised = valid.filter((v) => !vatRateRecognised(v.inv));
  // Bienes de inversión del IVA (equipos de más de 3.005,06 €): van aparte, a las casillas 30 y 31 del 303.
  const isInvestment = (v: { inv: InvoiceRow }) => v.inv.direction === "received" && isInvestmentGood(v.inv.category, Number(v.inv.base_cents));
  const recognised = valid.filter((v) => vatRateRecognised(v.inv));
  const investmentLedger = buildLedger({ year, entries: recognised.filter(isInvestment).map((v) => v.entry) });
  const ledger303 = unrecognised.length === 0 && investmentLedger.received.year.count === 0 ? ledger : buildLedger({ year, entries: recognised.filter((v) => !isInvestment(v)).map((v) => v.entry) });
  const warnings: string[] = [...amortization.warnings];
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
  // Amortización deducible: acumulada al cierre de cada trimestre (casilla 02 del 130) y la de cada trimestre por separado.
  const amortCum = amortization.calc?.result.quarterCumulativeDeductibleCents ?? [0, 0, 0, 0];
  // En el ejercicio en curso solo cuentan los trimestres ya empezados: los posteriores no tienen gasto (todas las vistas dan la misma cifra).
  const amortQuarter = capQuarterCents(amortization.calc?.result.quarterDeductibleCents ?? [0, 0, 0, 0], currentQ);
  const amortCumToQuarter = (q: number) => amortCum[Math.min(3, Math.max(0, q - 1))];
  const months = Array.from({ length: 12 }, (_, m) => ({ month: m + 1, income: 0, expenses: 0 }));
  // En la serie mensual, la amortización de cada trimestre se anota en su último mes.
  for (let q = 0; q < 4; q++) months[q * 3 + 2].expenses += eur(amortQuarter[q]);
  for (const r of ledger.issued.rows) months[Number(r.date.slice(5, 7)) - 1].income += eur(r.baseCents);
  for (const r of ledger.received.rows) months[Number(r.date.slice(5, 7)) - 1].expenses += eur(r.deductibleBaseCents);
  const incomeYtd = eur(ledger.issued.year.baseCents);
  const expensesYtd = eur(ledger.received.year.deductibleBaseCents + amortCumToQuarter(currentQ));
  const withholdingsYtd = eur(ledger.issued.year.withholdingCents);
  /** Cifras por trimestre natural en céntimos (informes y exportación). El IVA solo recoge tipos reconocidos, como el 303. */
  const quarterly = LEDGER_QUARTERS.map((q) => ({
    quarter: q,
    invoiceCount: ledger.issued.quarters[q].count + ledger.received.quarters[q].count,
    incomeCents: ledger.issued.quarters[q].baseCents,
    expenseCents: ledger.received.quarters[q].deductibleBaseCents + amortQuarter[q - 1],
    vatOutCents: ledger303.issued.quarters[q].vatCents,
    vatInCents: ledger303.received.quarters[q].deductibleVatCents + investmentLedger.received.quarters[q].deductibleVatCents,
    withholdingCents: ledger.issued.quarters[q].withholdingCents,
  }));

  const m303 = modelo303Of(ledger303, investmentLedger, year, currentQ);
  // 303 de cada trimestre ya empezado: alimenta los plazos con importe, el IVA ya vencido y los informes.
  const m303ByQuarter = new Map<number, ReturnType<typeof modelo303Of>>();
  // Las mismas líneas que alimentan cada 303: el resumen anual (390) las suma.
  const m303InputByQuarter = new Map<number, Modelo303FromInvoicesInput>();
  for (let q = 1 as LedgerQuarter; q <= currentQ; q = (q + 1) as LedgerQuarter) {
    m303InputByQuarter.set(q, input303Of(ledger303, investmentLedger, year, q));
    m303ByQuarter.set(q, q === currentQ ? m303 : modelo303Of(ledger303, investmentLedger, year, q));
    if (q === 4) break;
  }

  // Modelo 130 trimestre a trimestre: cada uno descuenta los pagos fraccionados anteriores
  // (casilla 05). Los acumulados se acotan a cero: un abono no puede dejar el año en negativo.
  const directa = profile.irpf_regime === "directa" || !profile.irpf_regime;
  let m130: ReturnType<typeof calculateModelo130> | null = null;
  let paid130BeforeCurrent = 0;
  // Para la reserva solo se descuenta lo que ya ha vencido: hasta el día 20 del primer mes
  // del trimestre, el 130 del trimestre anterior aún está por pagar.
  let paid130Due = 0;
  const m130ByQuarter = new Map<number, ReturnType<typeof calculateModelo130>>();
  if (directa) {
    for (let q = 1 as 1 | 2 | 3 | 4; q <= currentQ; q = (q + 1) as 1 | 2 | 3 | 4) {
      const upTo = LEDGER_QUARTERS.filter((k) => k <= q);
      const cum = (pick: (k: LedgerQuarter) => number) => upTo.reduce((a, k) => a + pick(k), 0);
      const r = calculateModelo130({
        fiscalYear: year,
        quarter: q,
        cumulativeIncome: money(eur(cum((k) => ledger.issued.quarters[k].baseCents))),
        cumulativeExpenses: money(eur(cum((k) => ledger.received.quarters[k].deductibleBaseCents) + amortCumToQuarter(q))),
        cumulativeWithholdings: money(eur(cum((k) => ledger.issued.quarters[k].withholdingCents))),
        previousPayments: round2(paid130BeforeCurrent),
      });
      m130ByQuarter.set(q, r);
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
    const prev303 = modelo303Of(ledger303, investmentLedger, year, prevQ);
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

  const estimateFor = (key: string): UpcomingDeadline["estimate"] => {
    const m = /^(303|130)-(\d{4})-([1-4])$/.exec(key);
    if (!m || Number(m[2]) !== year) return null;
    const q = Number(m[3]);
    // El trimestre en curso aún no ha terminado: la cifra cambiará con las facturas que falten.
    const provisional = thisYear === year && q === quarterOf(todayIso);
    if (m[1] === "303") {
      const r = m303ByQuarter.get(q);
      if (!r) return null;
      const amount = r.result.finalResult;
      return { amount: amount > 0 ? amount : 0, outcome: amount > 0 ? "a_ingresar" : amount < 0 ? "a_compensar" : "sin_cuota", provisional };
    }
    const r = m130ByQuarter.get(q);
    if (!r) return null;
    return { amount: r.result.amountToPay, outcome: r.result.amountToPay > 0 ? "a_ingresar" : "sin_cuota", provisional };
  };
  const upcoming: UpcomingDeadline[] = relevantDeadlines(profile, todayIso)
    .slice(0, 6)
    .map((d) => ({ key: d.key, date: d.date, model: d.model, title: d.title, period: d.period, estimate: estimateFor(d.key) }));

  // IVA de trimestres vencidos que se da por ingresado (solo lo positivo: un saldo a compensar no sale de la cuenta).
  let vatSettled = 0;
  for (let q = 1 as LedgerQuarter; q < currentQ; q = (q + 1) as LedgerQuarter) {
    if (quarterDueDate(year, q) < todayIso) vatSettled += Math.max(0, m303ByQuarter.get(q)!.result.finalResult);
  }
  const clampSigned = (n: number) => {
    if (Math.abs(n) <= MAX_ENGINE_EUR) return round2(n);
    cappedEngine = true;
    return Math.sign(n) * MAX_ENGINE_EUR;
  };
  // Facturas emitidas pendientes de cobro: el dinero no está en la cuenta, pero su IVA ya está devengado (art. 75 LIVA).
  const receivables = analyzeReceivables({
    today: todayIso,
    entries: valid
      .filter((v) => v.inv.direction === "issued")
      .map((v) => ({ id: v.inv.id, issueDate: v.inv.issue_date, dueDate: v.inv.due_date ?? null, paymentStatus: v.inv.payment_status ?? "unknown", vatCents: Number(v.inv.vat_cents), totalCents: Number(v.inv.total_cents) })),
  });
  // Gastos pendientes de pago del ejercicio: el dinero sigue en la cuenta (sube el dinero estimado) pero se debe a proveedores.
  const payablesYear = analyzePayables({
    today: todayIso,
    entries: valid
      .filter((v) => v.inv.direction === "received")
      .map((v) => ({ id: v.inv.id, issueDate: v.inv.issue_date, dueDate: v.inv.due_date ?? null, paymentStatus: v.inv.payment_status ?? "unknown", totalCents: Number(v.inv.total_cents) })),
  });
  const pending = pendingItems(invoices, todayIso);
  // Retenciones practicadas (111 y 115): no se pagaron al proveedor, así que siguen en la cuenta pero son de Hacienda hasta
  // que se ingresan. Se asignan al trimestre de la fecha de pago; las de trimestres con plazo vencido se dan por ingresadas.
  let withholdingsToReserve = 0;
  let withholdingsSettled = 0;
  for (let q = 1 as LedgerQuarter; q <= currentQ; q = (q + 1) as LedgerQuarter) {
    for (const model of ["111", "115"] as const) {
      const r = withholdingQuarter(model, invoices, year, q).calc.result;
      if (r.dueDate < todayIso) withholdingsSettled += r.amountToPay;
      else withholdingsToReserve += r.amountToPay;
    }
    if (q === 4) break;
  }
  const retaBase = profile.reta_base_monthly != null && Number.isFinite(Number(profile.reta_base_monthly)) ? Number(profile.reta_base_monthly) : null;
  
  const onFlatRate = Boolean(profile.flat_rate_until) && (profile.flat_rate_until as string) >= todayIso;
  const socialSecurityMonthlyFee = onFlatRate ? retaMonthlyFee(year, 0, true) : retaBase !== null ? retaMonthlyFee(year, retaBase) : 0;
  const moneySplit = calculateMoneySplit({
    fiscalYear: year,
    collectedToDate: clampSigned(eur(ledger.issued.year.totalCents)),
    paidToDate: clampSigned(eur(ledger.received.year.totalCents)),
    vatSettledToDate: money(vatSettled),
    modelo130PaidToDate: money(paid130Due),
    vatToReserve: reserve.result.vatToReserve,
    irpfToReserve: reserve.result.irpfToReserve,
    modelo130ThisQuarter: m130 ? m130.result.amountToPay : 0,
    socialSecurityMonthlyFee,
    pendingCollectionToDate: money(eur(receivables.pendingTotalCents)),
    pendingCollectionVat: money(eur(receivables.pendingVatCents)),
    pendingPaymentToDate: money(eur(payablesYear.pendingTotalCents)),
    withholdingsToReserve: money(withholdingsToReserve),
    withholdingsSettledToDate: money(withholdingsSettled),
  });

  // Aviso de regularización de la cuota de autónomos: solo con la base elegida y para autónomos.
  // Con la tarifa plana vigente no se regulariza (art. 38 ter.5 y 6 de la Ley 20/2007): no se calcula y se dice por qué.
  const retaApplies = retaBase !== null && profile.entity_type === "autonomo" && retaBase >= 300 && retaBase <= 10_000;
  const retaRegularizationSkipped: "tarifa_plana" | null = retaApplies && onFlatRate ? "tarifa_plana" : null;
  const retaRegularization =
    retaApplies && !onFlatRate
      ? calculateRetaRegularization({ fiscalYear: year, chosenMonthlyBase: retaBase!, incomeToDate: nn(incomeYtd), expensesToDate: nn(expensesYtd), monthsElapsed: activityMonths(monthsElapsed, year, profile.activity_start_date) })
      : null;

  if (cappedEngine) warnings.push("Hay importes superiores a 100 millones de euros: los cálculos se han acotado a ese máximo y no son fiables; revisa tus facturas.");
  else if (cappedReserve) warnings.push("Tus importes superan los 8 millones de euros: la reserva de impuestos se ha calculado con ese máximo (el 130 y el 303 usan tus cifras reales).");

  return {
    year,
    quarter: currentQ,
    /** Avisos sobre datos que no se han podido usar tal cual (se muestran en el panel y en Impuestos). */
    warnings,
    quarterly,
    incomeYtd: round2(incomeYtd),
    expensesYtd: round2(expensesYtd),
    profitYtd: round2(incomeYtd - expensesYtd),
    months,
    modelo303: m303,
    modelo130: m130,
    /** 130 de trimestres anteriores cuyo plazo ya ha vencido (descontados de la reserva). */
    modelo130PaidToDate: round2(paid130Due),
    reserve,
    /** Reparto del dinero entre Hacienda y el cliente (F1). */
    moneySplit,
    /** Facturas emitidas pendientes de cobro y vencidas (motor `analyzeReceivables`). */
    receivables,
    /** Amortización de bienes del ejercicio (motor `calculateAmortization`) y facturas vinculadas a un bien (ya no son gasto corriente). */
    amortization: {
      calc: amortization.calc,
      mode: amortization.mode,
      linkedInvoiceIds: amortization.linkedInvoiceIds,
      /** Bienes guardados que no se cuentan, con su motivo (se listan en Amortizaciones). */
      excluded: amortization.excluded,
      /** Amortización deducible acumulada hasta el trimestre en curso (céntimos): la que cuenta en el gasto acumulado. */
      ytdCents: amortCumToQuarter(currentQ),
      cumulativeByQuarterCents: amortCum,
      /** Amortización deducible de cada trimestre (céntimos), a cero en los que aún no han empezado: la que usan los informes. */
      quarterCents: amortQuarter,
      hasAssets: amortization.calc !== null && amortization.calc.result.assets.length > 0,
    },
    /** Hoy (aaaa-mm-dd, hora de Madrid), la fecha con la que se calcularon vencimientos y plazos. */
    today: todayIso,
    /** Cobros y pagos pendientes de TODOS los ejercicios (una factura sin cobrar del año pasado sigue pendiente), con sus partidas ordenadas. */
    pending,
    /** Cuota de autónomos frente a los rendimientos proyectados; null si no se ha indicado la base. */
    retaRegularization,
    /** Motivo por el que no se calcula la regularización teniendo la base elegida. */
    retaRegularizationSkipped,
    /** Cuota mensual de la base elegida (0 si no se ha indicado). */
    socialSecurityMonthlyFee,
    /** 303 y 130 de cada trimestre ya empezado (informes). */
    m303ByQuarter,
    m303InputByQuarter,
    m130ByQuarter,
    upcoming,
    /** Facturas confirmadas de ejercicios que el motor aún no calcula (no entran en las cifras). */
    outOfYearInvoices: invoices.filter((i) => i.status === "confirmed" && Number(i.issue_date.slice(0, 4)) > year).length,
    pendingReview: invoices.filter((i) => i.deductibility === "pending_review" && i.direction === "received").length,
    drafts: invoices.filter((i) => i.status === "draft").length,
  };
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const OPEN_ITEMS_SHOWN = 5;

/** Factura confirmada pendiente de cobro o de pago con fechas e importes dentro de rango (la que cuenta como pendiente). */
export function isOpenInvoice(i: InvoiceRow): boolean {
  return (
    i.status === "confirmed" &&
    i.payment_status === "pending" &&
    ISO_DATE.test(i.issue_date) &&
    (i.due_date == null || ISO_DATE.test(i.due_date)) &&
    Number.isSafeInteger(Number(i.total_cents)) &&
    Math.abs(Number(i.total_cents)) <= 1e10 &&
    Number.isSafeInteger(Number(i.vat_cents)) &&
    Math.abs(Number(i.vat_cents)) <= 1e10
  );
}

/**
 * Cobros y pagos pendientes de las facturas confirmadas de cualquier ejercicio (las filas con importes o fechas fuera de
 * rango se omiten, como en el resto del panel). El motor clasifica; `openItems` solo ordena y recorta para enseñarlas.
 */
export function pendingItems(invoices: readonly InvoiceRow[], todayIso: string) {
  const open = invoices.filter(isOpenInvoice);
  const issued = open.filter((i) => i.direction === "issued");
  const received = open.filter((i) => i.direction === "received");
  const receivables = analyzeReceivables({
    today: todayIso,
    entries: issued.map((i) => ({ id: i.id, issueDate: i.issue_date, dueDate: i.due_date ?? null, paymentStatus: "pending" as const, vatCents: Number(i.vat_cents), totalCents: Number(i.total_cents) })),
  });
  const payables = analyzePayables({
    today: todayIso,
    entries: received.map((i) => ({ id: i.id, issueDate: i.issue_date, dueDate: i.due_date ?? null, paymentStatus: "pending" as const, totalCents: Number(i.total_cents), withholdingCents: pendingWithholdingCents(i) })),
  });
  return {
    receivables,
    payables,
    receivableItems: openItems(issued, receivables.overdueDays, new Set(), OPEN_ITEMS_SHOWN),
    payableItems: openItems(received, payables.overdueDays, new Set(payables.dueSoonIds), OPEN_ITEMS_SHOWN),
  };
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

export const INVOICE_COLUMNS =
  "id,direction,number,issue_date,counterparty_name,concept,base_cents,vat_rate,vat_cents,withholding_cents,total_cents,category,deductibility,deductible_share,status,series,counterparty_tax_id,withholding_rate,withholding_kind,payment_status,due_date,payment_date,deductible_share_iva";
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

/** Por petición (React cache): si layout, página o componentes lo piden con el mismo cliente, se carga una vez. */
export const loadAccount = cache(loadAccountUncached);

async function loadAccountUncached(supabase: SupabaseClient, userId: string) {
  const [{ data: profile }, { invoices, truncated }, loadedAssets] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", userId).single<ProfileRow>(),
    loadAllInvoices(supabase, userId),
    loadFixedAssets(supabase, userId),
  ]);
  /** Avisos de carga: se suman a los de summarize() en las pantallas. */
  const warnings = [...(truncated ? [TRUNCATED_WARNING] : []), ...loadedAssets.warnings];
  return { profile, invoices, warnings, assets: loadedAssets.assets };
}

/** Tope de bienes que se cargan (la base de datos limita a 500 por titular). */
const MAX_ASSETS = 1000;
/** Códigos de «la tabla no existe» (Postgres y PostgREST): antes de aplicar la migración 20261202000200 no hay bienes y no es un error. */
const MISSING_TABLE = new Set(["42P01", "PGRST205"]);

/**
 * Bienes amortizables del titular. Si la tabla aún no existe (migración sin aplicar) devuelve una lista vacía sin avisar; ante
 * cualquier otro error devuelve un aviso: el 130 y la renta no incluirían la amortización y no se calla.
 */
export async function loadFixedAssets(supabase: SupabaseClient, userId: string): Promise<{ assets: FixedAssetRow[]; warnings: string[] }> {
  const { data, error } = await supabase.from("fixed_assets").select(FIXED_ASSET_COLUMNS).eq("owner_id", userId).order("in_service_date", { ascending: true }).order("id", { ascending: true }).limit(MAX_ASSETS);
  if (error) {
    if (error.code && MISSING_TABLE.has(error.code)) return { assets: [], warnings: [] };
    return { assets: [], warnings: ["No se han podido cargar tus bienes amortizables: el modelo 130 y la renta no incluyen su amortización hasta que se cargue."] };
  }
  return { assets: (data ?? []).map((r) => normaliseAssetRow(r as Record<string, unknown>)), warnings: [] };
}

/**
 * Retención de un gasto pendiente que aún no figura en ningún 111/115: sin fecha de pago, `withholdingQuarter` lo deja
 * fuera. Al pagarlo se ingresa a Hacienda, así que la liquidez la aparta ya. Con fecha de pago ya cuenta en su trimestre.
 */
export function pendingWithholdingCents(i: InvoiceRow): number {
  if (i.payment_date || (i.withholding_kind !== "profesional" && i.withholding_kind !== "alquiler")) return 0;
  const cents = Number(i.withholding_cents);
  return Number.isSafeInteger(cents) && cents > 0 && cents <= 1e10 ? cents : 0;
}
