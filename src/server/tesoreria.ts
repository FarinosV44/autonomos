import "server-only";
import { SUPPORTED_YEARS, addDays, calculateCashForecast, retaMonthlyFee, type CalculationResult, type CashForecastInput, type CashForecastResult, type FiscalYear } from "@cuadra/tax-engine";
import type { FixedAssetRow } from "@/lib/fixed-assets";
import { madridIso } from "@/lib/madrid-date";
import { withholdingQuarter } from "@/lib/withholdings";
import { isOpenInvoice, pendingWithholdingCents, relevantDeadlines, resolveFiscalYear, summarize, type InvoiceRow, type ProfileRow } from "./account";
import type { BalanceRow } from "./liquidity";

/**
 * Predicción de tesorería (plan Pro): reúne las ENTRADAS del motor `calculateCashForecast` con los datos del titular. Aquí
 * solo se seleccionan facturas y plazos; los importes de los impuestos salen del motor (303 y 130 vía `summarize`, 111 y 115
 * vía `withholdingQuarter`) y la composición semana a semana también es del motor.
 */
export const FORECAST_WEEKS = 13;

type Summary = ReturnType<typeof summarize>;
const supported = (y: number): y is FiscalYear => (SUPPORTED_YEARS as readonly number[]).includes(y);
const toCents = (eur: number) => Math.round(eur * 100);
const quarterOf = (iso: string) => (Math.floor((Number(iso.slice(5, 7)) - 1) / 3) + 1) as 1 | 2 | 3 | 4;
const label = (i: Pick<InvoiceRow, "number" | "counterparty_name" | "direction">) => {
  const who = i.counterparty_name?.trim() || (i.direction === "issued" ? "cliente sin nombre" : "proveedor sin nombre");
  const num = i.number?.trim() || "sin número";
  return `${num} · ${who}`.slice(0, 200);
};

export interface ForecastInputs {
  input: CashForecastInput;
  /** Resumen del ejercicio en curso (avisos del panel y cuota). */
  summary: Summary;
  /** Avisos de datos que la previsión no ha podido usar. */
  notes: string[];
}

/**
 * Entradas del motor a partir del perfil, las facturas y el último saldo. Puro (sin E/S), para poder probarlo.
 * `now` es el reloj (inyectable en pruebas).
 */
export function forecastInputs(profile: ProfileRow, invoices: InvoiceRow[], assets: readonly FixedAssetRow[], balance: BalanceRow | null, now = new Date(), weeks = FORECAST_WEEKS): ForecastInputs {
  const today = madridIso(now);
  const horizonEnd = addDays(today, weeks * 7 - 1);
  const fy = resolveFiscalYear(now);
  const notes: string[] = [];
  const summaries = new Map<number, Summary>();
  const summaryOf = (y: number): Summary | null => {
    if (!supported(y)) return null;
    if (!summaries.has(y)) summaries.set(y, summarize(profile, invoices, y, now, assets));
    return summaries.get(y)!;
  };
  const summary = summaryOf(fy.year)!;

  // Facturas pendientes de cualquier ejercicio.
  const open = invoices.filter(isOpenInvoice);
  const receivables = open
    .filter((i) => i.direction === "issued")
    .map((i) => ({ id: i.id, label: label(i), issueDate: i.issue_date, dueDate: i.due_date ?? null, amountCents: Number(i.total_cents) }));
  const payables = open
    .filter((i) => i.direction === "received")
    .map((i) => {
      const w = pendingWithholdingCents(i);
      return { id: i.id, label: label(i), issueDate: i.issue_date, dueDate: i.due_date ?? null, amountCents: Number(i.total_cents), withholdingCents: w, withholdingModel: w > 0 ? (i.withholding_kind === "alquiler" ? ("115" as const) : ("111" as const)) : null };
    });

  // 303 y 130 de los plazos del calendario del perfil dentro del horizonte.
  const taxes: CashForecastInput["taxes"] = [];
  const unsupportedYears = new Set<number>();
  for (const d of relevantDeadlines(profile, today)) {
    if (d.date > horizonEnd) continue;
    const m = /^(303|130)-(\d{4})-([1-4])$/.exec(d.key);
    if (!m) continue;
    const y = Number(m[2]);
    const q = Number(m[3]);
    const s = summaryOf(y);
    if (!s) {
      unsupportedYears.add(y);
      continue;
    }
    const provisional = y === Number(today.slice(0, 4)) && q === quarterOf(today);
    const amount = m[1] === "303" ? Math.max(0, s.m303ByQuarter.get(q)?.result.finalResult ?? 0) : (s.m130ByQuarter.get(q)?.result.amountToPay ?? 0);
    if (m[1] === "303" ? !s.m303ByQuarter.has(q) : !s.m130ByQuarter.has(q)) continue;
    taxes.push({ id: d.key, model: m[1] as "303" | "130", period: d.period, dueDate: d.date, amountCents: toCents(amount), provisional });
  }
  // 111 y 115 del trimestre en curso y del anterior (los únicos cuyo plazo puede caer en el horizonte) si tienen importe.
  const thisQ = { y: Number(today.slice(0, 4)), q: quarterOf(today) };
  const prevQ = thisQ.q === 1 ? { y: thisQ.y - 1, q: 4 as const } : { y: thisQ.y, q: (thisQ.q - 1) as 1 | 2 | 3 };
  for (const { y, q } of [prevQ, thisQ]) {
    if (!supported(y)) continue;
    for (const model of ["111", "115"] as const) {
      const r = withholdingQuarter(model, invoices, y, q).calc.result;
      if (r.amountToPay <= 0 || r.dueDate < today || r.dueDate > horizonEnd) continue;
      taxes.push({ id: `${model}-${y}-${q}`, model, period: `${q}T ${y}`, dueDate: r.dueDate, amountCents: toCents(r.amountToPay), provisional: y === thisQ.y && q === thisQ.q });
    }
  }
  if (unsupportedYears.size > 0) notes.push(`No se han podido estimar los impuestos de ${[...unsupportedYears].join(" y ")}: el motor aún no tiene los parámetros de ese ejercicio.`);

  // Cuota de autónomos: la de la base indicada (o la tarifa plana vigente). Sin base: desconocida.
  const onFlatRate = Boolean(profile.flat_rate_until) && (profile.flat_rate_until as string) >= today;
  const base = profile.reta_base_monthly != null && Number.isFinite(Number(profile.reta_base_monthly)) ? Number(profile.reta_base_monthly) : null;
  const fee = onFlatRate ? retaMonthlyFee(fy.year, 0, true) : base !== null && base > 0 ? retaMonthlyFee(fy.year, base) : null;

  return {
    input: {
      fiscalYear: fy.year,
      today,
      weeks,
      opening: balance ? { balanceCents: balance.balanceCents, date: balance.balanceDate } : null,
      receivables,
      payables,
      taxes,
      socialSecurityMonthlyFeeCents: fee === null ? null : toCents(fee),
    },
    summary,
    notes,
  };
}

/** Previsión calculada por el motor; null si el motor rechaza las entradas (nunca un error 500 en la pantalla). */
export function buildCashForecast(inputs: ForecastInputs): CalculationResult<CashForecastResult> | null {
  try {
    return calculateCashForecast(inputs.input);
  } catch {
    return null;
  }
}
