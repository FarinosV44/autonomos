import "server-only";
import { SUPPORTED_YEARS, addDays, calculateCashForecast, isProvisionalYear, retaMonthlyFee, type CalculationResult, type CashForecastInput, type CashForecastResult, type FiscalYear } from "@cuadra/tax-engine";
import type { FixedAssetRow } from "@/lib/fixed-assets";
import { madridIso } from "@/lib/madrid-date";
import { vat303EstimateBlocked } from "@/lib/vat-303-estimate";
import { withholdingQuarter } from "@/lib/withholdings";
import { isOpenInvoice, pendingWithholdingCents, relevantDeadlines, resolveFiscalYear, summarize, type InvoiceRow, type ProfileRow } from "./account";
import type { BalanceRow } from "./liquidity";

/**
 * Predicción de tesorería (plan Pro): reúne las ENTRADAS del motor `calculateCashForecast` con los datos del titular. Aquí
 * solo se seleccionan facturas y plazos; los importes de los impuestos salen del motor (303 y 130 vía `summarize`, 111 y 115
 * vía `withholdingQuarter`) y la composición semana a semana también es del motor.
 */
export const FORECAST_WEEKS = 13;
/** Meses hacia atrás que se revisan para avisar de lo que venció después de la fecha del saldo. */
export const GAP_LOOKBACK_MONTHS = 12;

/** Misma fecha `months` meses antes o después (el día se acota al último del mes). */
function addMonthsIso(iso: string, months: number): string {
  const total = Number(iso.slice(0, 4)) * 12 + Number(iso.slice(5, 7)) - 1 + months;
  const y = Math.floor(total / 12);
  const m = (total % 12) + 1;
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${y}-${String(m).padStart(2, "0")}-${String(Math.min(Number(iso.slice(8, 10)), last)).padStart(2, "0")}`;
}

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

  // Lo que venció entre la fecha del saldo y hoy se revisa (para avisar) como mucho en los últimos 12 meses: así las entradas del
  // motor siempre son válidas aunque el saldo sea muy antiguo, y el aviso lo dice.
  const lookbackFloor = addMonthsIso(today, -GAP_LOOKBACK_MONTHS);
  const from = balance && balance.balanceDate < today ? (balance.balanceDate < lookbackFloor ? lookbackFloor : balance.balanceDate) : today;
  const gapFrom = balance && balance.balanceDate < lookbackFloor ? lookbackFloor : undefined;

  // 303 y 130 de los plazos del calendario del perfil hasta el final del horizonte. El 303 solo en régimen general: con
  // criterio de caja o en módulos la cifra del panel (IVA por fecha de factura) no vale y no se estima (igual que en «Tu trimestre»).
  // Los plazos del horizonte salen SIEMPRE del calendario de hoy (este año y el siguiente); los de antes de hoy, del de `from`.
  const taxes: CashForecastInput["taxes"] = [];
  const unsupportedYears = new Set<number>();
  const vatBlock = vat303EstimateBlocked(profile);
  let vatSkipped = false;
  const seenKeys = new Set<string>();
  const deadlines = [...relevantDeadlines(profile, today), ...(from < today ? relevantDeadlines(profile, from).filter((d) => d.date < today) : [])].filter((d) => (seenKeys.has(d.key) ? false : (seenKeys.add(d.key), true)));
  for (const d of deadlines) {
    if (d.date > horizonEnd) continue;
    const m = /^(303|130)-(\d{4})-([1-4])$/.exec(d.key);
    if (!m) continue;
    if (m[1] === "303" && vatBlock) {
      if (d.date >= today) vatSkipped = true;
      continue;
    }
    const y = Number(m[2]);
    const q = Number(m[3]);
    const s = summaryOf(y);
    if (!s) {
      unsupportedYears.add(y);
      continue;
    }
    if (m[1] === "303" ? !s.m303ByQuarter.has(q) : !s.m130ByQuarter.has(q)) continue;
    const provisional = y === Number(today.slice(0, 4)) && q === quarterOf(today);
    const amount = m[1] === "303" ? Math.max(0, s.m303ByQuarter.get(q)!.result.finalResult) : s.m130ByQuarter.get(q)!.result.amountToPay;
    taxes.push({ id: d.key, model: m[1] as "303" | "130", period: d.period, dueDate: d.date, amountCents: toCents(amount), provisional });
  }
  if (vatSkipped && vatBlock) notes.push(vatBlock === "criterio_caja" ? "Con criterio de caja el IVA se ingresa según lo que cobras y pagas, no por la fecha de la factura: la previsión no incluye el modelo 303. Apártalo tú en su plazo." : "En módulos el IVA va por el régimen simplificado, con otro cálculo: la previsión no incluye el modelo 303 (ni el 131). Apártalos tú en su plazo.");
  // 111 y 115 de los trimestres cuyo plazo puede caer entre `from` y el final del horizonte, si tienen importe.
  const thisQ = { y: Number(today.slice(0, 4)), q: quarterOf(today) };
  type Q = { y: number; q: 1 | 2 | 3 | 4 };
  const next = (k: Q): Q => (k.q === 4 ? { y: k.y + 1, q: 1 } : { y: k.y, q: (k.q + 1) as 2 | 3 | 4 });
  const quarters: Q[] = [];
  // Desde el trimestre anterior al de `from` (su plazo vence ya en el de `from`) hasta el en curso; como mucho 12.
  let k: Q = quarterOf(from) === 1 ? { y: Number(from.slice(0, 4)) - 1, q: 4 } : { y: Number(from.slice(0, 4)), q: (quarterOf(from) - 1) as 1 | 2 | 3 };
  for (let guard = 0; guard < 12; guard++) {
    quarters.push(k);
    if (k.y === thisQ.y && k.q === thisQ.q) break;
    k = next(k);
  }
  for (const { y, q } of quarters) {
    if (!supported(y)) continue;
    for (const model of ["111", "115"] as const) {
      const r = withholdingQuarter(model, invoices, y, q).calc.result;
      if (r.amountToPay <= 0 || r.dueDate < from || r.dueDate > horizonEnd) continue;
      taxes.push({ id: `${model}-${y}-${q}`, model, period: `${q}T ${y}`, dueDate: r.dueDate, amountCents: toCents(r.amountToPay), provisional: y === thisQ.y && q === thisQ.q });
    }
  }
  if (unsupportedYears.size > 0) notes.push(`No se han podido estimar los impuestos de ${[...unsupportedYears].join(" y ")}: el motor aún no tiene los parámetros de ese ejercicio.`);

  const fees = monthlyFees(profile, from, horizonEnd, today, notes);

  return {
    input: {
      fiscalYear: fy.year,
      today,
      weeks,
      opening: balance ? { balanceCents: balance.balanceCents, date: balance.balanceDate } : null,
      receivables,
      payables,
      taxes,
      socialSecurityFees: fees,
      ...(gapFrom ? { sinceBalanceFrom: gapFrom } : {}),
    },
    summary,
    notes,
  };
}

/**
 * Cuota de autónomos de cada mes entre `from` y el final del horizonte: la tarifa plana en los meses hasta el de su fin
 * (`flat_rate_until`) y, después, la de la base indicada con los tipos de ese año (los del último ejercicio disponible si el
 * motor aún no tiene ese año). Sin tarifa plana ni base: null (desconocida). Los motivos de lo que falta van a `notes`.
 */
export function monthlyFees(profile: Pick<ProfileRow, "flat_rate_until" | "reta_base_monthly">, from: string, horizonEnd: string, today: string, notes: string[]): { month: string; feeCents: number }[] | null {
  const flatUntil = profile.flat_rate_until && /^\d{4}-\d{2}-\d{2}$/.test(profile.flat_rate_until) ? profile.flat_rate_until : null;
  const flatActive = flatUntil !== null && flatUntil >= from;
  const base = profile.reta_base_monthly != null && Number.isFinite(Number(profile.reta_base_monthly)) && Number(profile.reta_base_monthly) > 0 ? Number(profile.reta_base_monthly) : null;
  if (!flatActive && base === null) return null;
  const latest = Math.max(...SUPPORTED_YEARS) as FiscalYear;
  const out: { month: string; feeCents: number }[] = [];
  const fallbackYears = new Set<number>();
  const provisionalYears = new Set<number>();
  let missingAfterFlat = false;
  let y = Number(from.slice(0, 4));
  let m = Number(from.slice(5, 7));
  while (`${y}-${String(m).padStart(2, "0")}` <= horizonEnd.slice(0, 7)) {
    const month = `${y}-${String(m).padStart(2, "0")}`;
    const year = supported(y) ? y : latest;
    const inHorizon = month >= today.slice(0, 7);
    if (flatUntil !== null && month <= flatUntil.slice(0, 7)) {
      out.push({ month, feeCents: toCents(retaMonthlyFee(year, 0, true)) });
    } else if (base !== null) {
      out.push({ month, feeCents: toCents(retaMonthlyFee(year, base)) });
    } else if (inHorizon) {
      missingAfterFlat = true;
    }
    if (inHorizon && year !== y) fallbackYears.add(y);
    if (inHorizon && year === y && isProvisionalYear(y)) provisionalYears.add(y);
    m += 1;
    if (m === 13) {
      m = 1;
      y += 1;
    }
  }
  if (missingAfterFlat && flatUntil) notes.push(`Tu tarifa plana termina el ${flatUntil.split("-").reverse().join("/")} y no has indicado tu base de cotización: desde entonces la previsión no incluye la cuota de autónomos. Indícala en Ajustes.`);
  if (fallbackYears.size > 0) notes.push(`Aún no hay tipos de cotización de ${[...fallbackYears].join(" y ")}: la cuota de esos meses se calcula con los de ${latest}.`);
  if (provisionalYears.size > 0) notes.push(`La cuota de autónomos de ${[...provisionalYears].join(" y ")} usa parámetros provisionales (aún sin publicar en el BOE).`);
  return out;
}

/** Previsión calculada por el motor; null si el motor rechaza las entradas (nunca un error 500 en la pantalla). */
export function buildCashForecast(inputs: ForecastInputs): CalculationResult<CashForecastResult> | null {
  try {
    return calculateCashForecast(inputs.input);
  } catch {
    return null;
  }
}
