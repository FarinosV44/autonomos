/**
 * Predicción de tesorería: saldo de la cuenta semana a semana (13 semanas por defecto) a partir de datos reales.
 *
 * Es un cálculo de COMPOSICIÓN, como la liquidez (liquidez.ts): recibe el saldo indicado por el cliente, sus facturas
 * pendientes de cobro y de pago y los impuestos que el motor ya ha calculado (303, 130, 111 y 115, cada uno con su plazo
 * del calendario) y los coloca en el tiempo. No lee ningún banco ni mueve dinero. Todo en CÉNTIMOS enteros (aritmética
 * exacta) y con fechas ISO aaaa-mm-dd sin zona horaria («hoy» lo fija quien llama, en hora de Madrid).
 *
 * Criterios (todos se listan en `assumptions`):
 * - Cobros: en su vencimiento; sin vencimiento pactado, a los 30 días naturales de la factura. Es un SUPUESTO que toma el
 *   plazo que la Ley 3/2004 (art. 4.1) fija entre empresas cuando no se pacta otro; no es el plazo real de cada cliente.
 *   Un cobro con esa fecha ya pasada NO se da por cobrado: se enseña aparte.
 * - Pagos: en su vencimiento (o a los 30 días); uno ya vencido se supone pagado hoy (prudencia: lo debes).
 * - La retención de un gasto aún sin pagar se ingresa en el 111/115 del trimestre en que se paga (art. 78.1 RIRPF).
 * - Cuota de autónomos: la misma cada mes, cargada el último día hábil (festivos nacionales) del mes.
 * - El mismo día, primero las salidas y luego las entradas (el punto más bajo nunca se subestima).
 */
import { z } from "zod";
import { Trace, envelope } from "../core";
import { d, esAmount } from "../money";
import { getParams } from "../params";
import { FiscalYearSchema } from "../schemas";
import { src } from "../sources";
import type { CalculationResult, LegalSource } from "../types";
import { daysBetween } from "./cobros";
import { nationalHolidays, quarterDueDate } from "./calendar";
import { BALANCE_STALE_DAYS } from "./liquidez";

const MAX_CENTS = 1e10;
const Cents = z.number().int().min(-MAX_CENTS).max(MAX_CENTS);
const PositiveCents = z.number().int().min(0).max(MAX_CENTS);
const IsoDate = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, "Fecha ISO yyyy-mm-dd");
const Label = z.string().min(1).max(200);

/** Días que se suponen cuando la factura no fija vencimiento (el plazo entre empresas sin pacto del art. 4.1 Ley 3/2004). */
export const DEFAULT_PAYMENT_TERM_DAYS = 30;
export const FORECAST_DEFAULT_WEEKS = 13;

const LEY_3_2004: LegalSource = {
  id: "LEY_3_2004",
  title: "Ley 3/2004, de 29 de diciembre, por la que se establecen medidas de lucha contra la morosidad en las operaciones comerciales",
  url: "https://www.boe.es/eli/es/l/2004/12/29/3/con",
  reference: "Art. 4.1 (sin fecha o plazo pactado, el plazo de pago es de 30 días naturales desde la recepción de las mercancías o la prestación de los servicios)",
};
const RIRPF_78: LegalSource = {
  id: "RIRPF",
  title: "Real Decreto 439/2007, Reglamento del IRPF",
  url: "https://www.boe.es/buscar/act.php?id=BOE-A-2007-6820",
  reference: "Art. 78.1 (la obligación de retener nace al pagar o abonar los rendimientos): la retención se ingresa en el 111/115 del trimestre del pago",
};

export const ForecastReceivableSchema = z.object({
  id: z.string().min(1).max(100),
  /** Texto que identifica la factura en pantalla (número y cliente). */
  label: Label,
  issueDate: IsoDate,
  dueDate: IsoDate.nullish(),
  /** Lo que se cobrará (total con IVA y ya sin la retención del cliente). Un abono pendiente es negativo. */
  amountCents: Cents,
});
export const ForecastPayableSchema = z.object({
  id: z.string().min(1).max(100),
  label: Label,
  issueDate: IsoDate,
  dueDate: IsoDate.nullish(),
  /** Lo que se pagará al proveedor (base + IVA − retención practicada). */
  amountCents: Cents,
  /** Retención practicada aún sin asignar a ningún 111/115 (gasto sin fecha de pago): se ingresa en el trimestre del pago. */
  withholdingCents: PositiveCents.default(0),
  withholdingModel: z.enum(["111", "115"]).nullish(),
});
export const ForecastTaxSchema = z.object({
  /** Clave del plazo (303-2026-4…). */
  id: z.string().min(1).max(100),
  model: z.enum(["303", "130", "111", "115"]),
  /** Periodo legible (4T 2026). */
  period: z.string().min(1).max(40),
  dueDate: IsoDate,
  /** Importe a ingresar estimado por el motor (0 si sale a compensar o sin cuota). */
  amountCents: PositiveCents,
  /** El trimestre aún no ha terminado: la cifra cambiará con las facturas que falten. */
  provisional: z.boolean().default(false),
});

export const CashForecastInputSchema = z.object({
  fiscalYear: FiscalYearSchema,
  /** Hoy (aaaa-mm-dd, hora de Madrid): primer día de la semana 1. */
  today: IsoDate,
  weeks: z.number().int().min(1).max(26).default(FORECAST_DEFAULT_WEEKS),
  /** Último saldo indicado por el cliente; null si no ha indicado ninguno (se parte de 0 y se avisa). */
  opening: z.object({ balanceCents: Cents, date: IsoDate }).nullable(),
  receivables: z.array(ForecastReceivableSchema).max(20_000).default([]),
  payables: z.array(ForecastPayableSchema).max(20_000).default([]),
  taxes: z.array(ForecastTaxSchema).max(100).default([]),
  /** Cuota mensual de autónomos en céntimos; null si no se conoce (no se incluye y se avisa). */
  /**
   * Cuota de autónomos de cada mes (aaaa-mm), en céntimos: permite que cambie (fin de la tarifa plana, tipos de otro año).
   * Un mes que no aparece no lleva cuota (quien llama avisa del motivo). null: no se conoce ninguna (se avisa).
   * Puede incluir meses anteriores a hoy: sirven para avisar de las cuotas cargadas después de la fecha del saldo.
   */
  socialSecurityFees: z.array(z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/), feeCents: PositiveCents })).max(60).nullable(),
  /**
   * Con un saldo muy antiguo, quien llama solo revisa lo vencido desde esta fecha (posterior a la del saldo): el aviso de
   * «desde entonces vencieron…» cuenta desde aquí y dice que antes hubo más.
   */
  sinceBalanceFrom: IsoDate.optional(),
}).refine((v) => !v.opening || v.opening.date <= v.today, { message: "La fecha del saldo no puede ser futura.", path: ["opening", "date"] });
export type CashForecastInput = z.input<typeof CashForecastInputSchema>;

export type ForecastMovementKind = "cobro" | "pago" | "impuesto" | "retencion" | "cuota";

export interface ForecastMovement {
  /** Identificador estable de la línea (cobro:<id>, pago:<id>, impuesto:<clave>, retencion:<id>, cuota:<aaaa-mm>). */
  key: string;
  kind: ForecastMovementKind;
  date: string;
  /** Semana (0 = la que empieza hoy). */
  week: number;
  label: string;
  /** Con signo: positivo entra, negativo sale. */
  amountCents: number;
  /** Factura o plazo del que sale la línea (id de la factura o clave del plazo). */
  ref: string;
  /** Por qué cae en esa fecha. */
  basis: "vencimiento" | "plazo_legal" | "vencido_hoy" | "plazo_fiscal" | "ultimo_dia_habil";
  /** Impuesto de un trimestre aún abierto: la cifra puede cambiar. */
  provisional?: boolean;
}

export interface ForecastWeek {
  index: number;
  start: string;
  end: string;
  openingCents: number;
  inflowsCents: number;
  outflowsCents: number;
  closingCents: number;
  /** Saldo más bajo dentro de la semana (tras cada día con movimientos) y su fecha. */
  lowestCents: number;
  lowestDate: string;
}

export interface ForecastMonth {
  /** aaaa-mm */
  month: string;
  inflowsCents: number;
  outflowsCents: number;
  netCents: number;
  /** Saldo al final del mes (o del horizonte, si termina antes). */
  closingCents: number;
  /** El horizonte no cubre el mes entero. */
  partial: boolean;
}

export interface OverdueReceivable {
  id: string;
  label: string;
  /** Fecha en que debía cobrarse (vencimiento o fecha de la factura + 30 días). */
  expectedDate: string;
  basis: "vencimiento" | "plazo_legal";
  daysLate: number;
  amountCents: number;
}

export interface CashForecastResult {
  today: string;
  horizonEnd: string;
  opening: { balanceCents: number; date: string | null; ageDays: number | null; stale: boolean; assumedZero: boolean };
  weeks: ForecastWeek[];
  months: ForecastMonth[];
  movements: ForecastMovement[];
  lowest: { balanceCents: number; date: string; week: number };
  /** Primer día en que el saldo quedaría por debajo de cero (null si nunca). */
  firstNegative: { date: string; week: number; weekStart: string; balanceCents: number } | null;
  totals: { inflowsCents: number; outflowsCents: number; taxesCents: number; socialSecurityCents: number; closingCents: number };
  /** Cobros que ya deberían haber llegado: NO se cuentan en la previsión. */
  overdueReceivables: OverdueReceivable[];
  overdueReceivablesCents: number;
  /** Cobros y pagos previstos después del horizonte (no entran en la serie). */
  later: { receivablesCount: number; receivablesCents: number; payablesCount: number; payablesCents: number };
  socialSecurityIncluded: boolean;
}

const pad = (n: number) => String(n).padStart(2, "0");
const toIso = (t: number) => new Date(t).toISOString().slice(0, 10);
const utc = (s: string) => Date.UTC(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10)));
/** Suma días naturales a una fecha ISO (en UTC: no depende de la zona ni del cambio de hora). */
export function addDays(iso: string, days: number): string {
  return toIso(utc(iso) + days * 86_400_000);
}
/** Último día hábil del mes (sin sábados, domingos ni festivos nacionales). */
export function lastBusinessDayOfMonth(year: number, month: number): string {
  let t = Date.UTC(year, month, 0);
  for (;;) {
    const s = toIso(t);
    const dow = new Date(t).getUTCDay();
    if (dow !== 0 && dow !== 6 && !nationalHolidays(year).has(s)) return s;
    t -= 86_400_000;
  }
}
const quarterOfIso = (s: string) => (Math.floor((Number(s.slice(5, 7)) - 1) / 3) + 1) as 1 | 2 | 3 | 4;
const fmtDate = (s: string) => s.split("-").reverse().join("/");
const euros = (c: number) => d(c).div(100);
const KIND_ORDER: Record<ForecastMovementKind, number> = { impuesto: 0, retencion: 1, cuota: 2, pago: 3, cobro: 4 };

export function calculateCashForecast(raw: CashForecastInput): CalculationResult<CashForecastResult> {
  const i = CashForecastInputSchema.parse(raw);
  const p = getParams(i.fiscalYear);
  const t = new Trace();
  const today = i.today;
  const horizonEnd = addDays(today, i.weeks * 7 - 1);
  const weekOf = (date: string) => Math.floor(daysBetween(today, date) / 7);
  const inHorizon = (date: string) => date >= today && date <= horizonEnd;
  const movements: ForecastMovement[] = [];
  const push = (m: Omit<ForecastMovement, "week">) => movements.push({ ...m, week: weekOf(m.date) });

  // Punto de partida.
  const assumedZero = i.opening === null;
  const openingCents = i.opening?.balanceCents ?? 0;
  const ageDays = i.opening ? daysBetween(i.opening.date, today) : null;
  const stale = ageDays !== null && ageDays > BALANCE_STALE_DAYS;
  t.add("TES.SALDO_INICIAL", assumedZero ? "Saldo de partida: no has indicado ninguno, se parte de 0" : `Saldo de partida: el que indicaste a ${fmtDate(i.opening!.date)}`, euros(openingCents));

  // Cobros.
  const overdueReceivables: OverdueReceivable[] = [];
  const later = { receivablesCount: 0, receivablesCents: 0, payablesCount: 0, payablesCents: 0 };
  for (const r of i.receivables) {
    const basis = r.dueDate ? "vencimiento" : "plazo_legal";
    const expected = r.dueDate ?? addDays(r.issueDate, DEFAULT_PAYMENT_TERM_DAYS);
    if (expected < today) {
      overdueReceivables.push({ id: r.id, label: r.label, expectedDate: expected, basis, daysLate: daysBetween(expected, today), amountCents: r.amountCents });
    } else if (expected > horizonEnd) {
      later.receivablesCount += 1;
      later.receivablesCents += r.amountCents;
    } else {
      push({ key: `cobro:${r.id}`, kind: "cobro", date: expected, label: r.label, amountCents: r.amountCents, ref: r.id, basis });
    }
  }

  // Pagos y la retención que se ingresará al pagarlos.
  for (const pay of i.payables) {
    const expected = pay.dueDate ?? addDays(pay.issueDate, DEFAULT_PAYMENT_TERM_DAYS);
    if (expected > horizonEnd) {
      later.payablesCount += 1;
      later.payablesCents += pay.amountCents;
      continue;
    }
    const overdue = expected < today;
    const date = overdue ? today : expected;
    push({ key: `pago:${pay.id}`, kind: "pago", date, label: pay.label, amountCents: -pay.amountCents, ref: pay.id, basis: overdue ? "vencido_hoy" : pay.dueDate ? "vencimiento" : "plazo_legal" });
    if (pay.withholdingCents > 0 && pay.withholdingModel) {
      const q = quarterOfIso(date);
      const due = quarterDueDate(Number(date.slice(0, 4)), q, 20);
      if (inHorizon(due)) {
        push({ key: `retencion:${pay.id}`, kind: "retencion", date: due, label: `Retención de ${pay.label} (modelo ${pay.withholdingModel} del ${q}T ${date.slice(0, 4)})`, amountCents: -pay.withholdingCents, ref: pay.id, basis: "plazo_fiscal" });
      }
    }
  }

  // Impuestos con su plazo real.
  for (const tax of i.taxes) {
    if (!inHorizon(tax.dueDate) || tax.amountCents === 0) continue;
    push({ key: `impuesto:${tax.id}`, kind: "impuesto", date: tax.dueDate, label: `Modelo ${tax.model} del ${tax.period}`, amountCents: -tax.amountCents, ref: tax.id, basis: "plazo_fiscal", ...(tax.provisional ? { provisional: true } : {}) });
  }

  // Cuota de autónomos: la de cada mes, el último día hábil del mes, dentro del horizonte.
  const fees = i.socialSecurityFees;
  const feeCharges = (fees ?? [])
    .filter((f) => f.feeCents > 0)
    .map((f) => ({ ...f, date: lastBusinessDayOfMonth(Number(f.month.slice(0, 4)), Number(f.month.slice(5, 7))) }));
  const seenMonths = new Set<string>();
  for (const f of feeCharges) {
    if (!inHorizon(f.date) || seenMonths.has(f.month)) continue;
    seenMonths.add(f.month);
    push({ key: `cuota:${f.month}`, kind: "cuota", date: f.date, label: `Cuota de autónomos de ${MONTHS[Number(f.month.slice(5, 7)) - 1]} de ${f.month.slice(0, 4)}`, amountCents: -f.feeCents, ref: f.month, basis: "ultimo_dia_habil" });
  }

  // Pagos que vencieron entre la fecha del saldo y hoy: si ya se pagaron, el saldo indicado no los refleja.
  const sinceBalance: string[] = [];
  // Con un saldo muy antiguo solo se revisa desde `sinceBalanceFrom` (y se dice que antes hubo más).
  const gapStart = i.opening && i.sinceBalanceFrom && i.sinceBalanceFrom > i.opening.date ? i.sinceBalanceFrom : (i.opening?.date ?? today);
  const gapTruncated = gapStart !== (i.opening?.date ?? today);
  if (i.opening && i.opening.date < today) {
    const after = (date: string) => (gapTruncated ? date >= gapStart : date > gapStart) && date < today;
    for (const tax of [...i.taxes].sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.model.localeCompare(b.model))) {
      if (tax.amountCents > 0 && after(tax.dueDate)) sinceBalance.push(`el modelo ${tax.model} del ${tax.period}`);
    }
    const months = [...new Set(feeCharges.filter((f) => after(f.date)).map((f) => f.month))];
    if (months.length > 3) sinceBalance.push(`${months.length} cuotas de autónomos`);
    else if (months.length > 0) sinceBalance.push(`la cuota de autónomos de ${listEs(months.map((m) => MONTHS[Number(m.slice(5, 7)) - 1]))}`);
  }

  // Orden: por fecha; el mismo día, primero las salidas (prudencia) y después por clase y clave (determinista).
  movements.sort((a, b) => a.date.localeCompare(b.date) || Math.sign(a.amountCents) - Math.sign(b.amountCents) || KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.key.localeCompare(b.key));

  // Recorrido día a día: saldo tras cada movimiento.
  let running = openingCents;
  let lowest = { balanceCents: openingCents, date: today, week: 0 };
  let firstNegative: CashForecastResult["firstNegative"] = openingCents < 0 ? { date: today, week: 0, weekStart: today, balanceCents: openingCents } : null;
  const weeks: ForecastWeek[] = Array.from({ length: i.weeks }, (_, k) => {
    const start = addDays(today, k * 7);
    return { index: k, start, end: addDays(start, 6), openingCents: 0, inflowsCents: 0, outflowsCents: 0, closingCents: 0, lowestCents: 0, lowestDate: start };
  });
  let idx = 0;
  for (const w of weeks) {
    w.openingCents = running;
    w.lowestCents = running;
    w.lowestDate = w.start;
    while (idx < movements.length && movements[idx].week === w.index) {
      const mv = movements[idx++];
      running += mv.amountCents;
      if (mv.amountCents >= 0) w.inflowsCents += mv.amountCents;
      else w.outflowsCents += -mv.amountCents;
      if (running < w.lowestCents) {
        w.lowestCents = running;
        w.lowestDate = mv.date;
      }
      if (running < lowest.balanceCents) lowest = { balanceCents: running, date: mv.date, week: w.index };
      if (running < 0 && !firstNegative) firstNegative = { date: mv.date, week: w.index, weekStart: w.start, balanceCents: running };
    }
    w.closingCents = running;
  }

  // Totales por mes.
  const months: ForecastMonth[] = [];
  let monthBalance = openingCents;
  let y = Number(today.slice(0, 4));
  let m = Number(today.slice(5, 7));
  while (`${y}-${pad(m)}` <= horizonEnd.slice(0, 7)) {
    const key = `${y}-${pad(m)}`;
    const list = movements.filter((mv) => mv.date.startsWith(key));
    const inflowsCents = list.filter((mv) => mv.amountCents >= 0).reduce((a, mv) => a + mv.amountCents, 0);
    const outflowsCents = list.filter((mv) => mv.amountCents < 0).reduce((a, mv) => a - mv.amountCents, 0);
    monthBalance += inflowsCents - outflowsCents;
    const lastDay = toIso(Date.UTC(y, m, 0));
    months.push({ month: key, inflowsCents, outflowsCents, netCents: inflowsCents - outflowsCents, closingCents: monthBalance, partial: today > `${key}-01` || horizonEnd < lastDay });
    m += 1;
    if (m === 13) {
      m = 1;
      y += 1;
    }
  }

  const sumBy = (pred: (mv: ForecastMovement) => boolean) => movements.filter(pred).reduce((a, mv) => a + mv.amountCents, 0);
  const inflowsCents = sumBy((mv) => mv.amountCents >= 0);
  const outflowsCents = -sumBy((mv) => mv.amountCents < 0);
  const taxesCents = -sumBy((mv) => mv.kind === "impuesto" || mv.kind === "retencion");
  const socialSecurityCents = -sumBy((mv) => mv.kind === "cuota");
  const overdueReceivablesCents = overdueReceivables.reduce((a, r) => a + r.amountCents, 0);
  t.add("TES.COBROS", "Cobros previstos de facturas emitidas en su vencimiento", euros(sumBy((mv) => mv.kind === "cobro")));
  t.add("TES.PAGOS", "Pagos previstos de facturas recibidas", euros(sumBy((mv) => mv.kind === "pago")));
  t.add("TES.IMPUESTOS", "Impuestos en su plazo (303, 130, 111 y 115)", euros(-taxesCents));
  t.add("TES.CUOTA", "Cuotas de autónomos", euros(-socialSecurityCents));
  t.add("TES.SALDO_FINAL", `Saldo previsto a ${fmtDate(horizonEnd)}`, euros(running));
  t.add("TES.PUNTO_BAJO", `Punto más bajo (${fmtDate(lowest.date)})`, euros(lowest.balanceCents));
  if (overdueReceivables.length > 0) t.add("TES.COBROS_VENCIDOS", "Cobros que ya deberían haber llegado (no se cuentan)", euros(overdueReceivablesCents));

  const warnings: string[] = [];
  if (firstNegative && openingCents < 0) warnings.push(`Tu cuenta ya parte en descubierto: el saldo que indicaste el ${fmtDate(i.opening!.date)} es de ${esAmount(euros(openingCents))} €.${lowest.balanceCents < openingCents ? ` Con lo previsto, el punto más bajo sería ${esAmount(euros(lowest.balanceCents))} € el ${fmtDate(lowest.date)}.` : ""}`);
  else if (firstNegative) warnings.push(`Te quedarías en descubierto la semana del ${fmtDate(firstNegative.weekStart)}: el ${fmtDate(firstNegative.date)} el saldo bajaría a ${esAmount(euros(firstNegative.balanceCents))} €.`);
  if (assumedZero) warnings.push("No has indicado el saldo de tu cuenta: la previsión parte de 0 € y solo muestra cuánto sube o baja. Indícalo en el resumen para ver el saldo real.");
  else if (stale) warnings.push(`El saldo del que parte la previsión tiene ${ageDays} días: actualízalo para que sea fiable.`);
  if (gapTruncated && i.opening) warnings.push(`Tu saldo es del ${fmtDate(i.opening.date)}: ${sinceBalance.length > 0 ? `desde el ${fmtDate(gapStart)} vencieron ${listEs(sinceBalance)}, y antes, otros pagos que no hemos revisado` : "es tan antiguo que la previsión no refleja lo que has cobrado y pagado desde entonces"}. Actualiza el saldo para que la previsión parta de la cifra real.`);
  else if (sinceBalance.length > 0) warnings.push(`Tu saldo es del ${fmtDate(i.opening!.date)}; desde entonces vencieron ${listEs(sinceBalance)}: si ya los pagaste, actualiza el saldo para que la previsión parta de la cifra real.`);
  if (fees === null) warnings.push("No has indicado tu base de cotización: la previsión no incluye la cuota de autónomos.");
  if (overdueReceivables.length > 0) warnings.push(`Tienes ${overdueReceivables.length === 1 ? "1 cobro que ya debería haber llegado" : `${overdueReceivables.length} cobros que ya deberían haber llegado`} (${esAmount(euros(overdueReceivablesCents))} €): no se cuentan en la previsión hasta que los cobres o les pongas una fecha nueva.`);
  if (movements.some((mv) => mv.provisional)) warnings.push("Algún impuesto es del trimestre en curso: su importe es provisional y cambiará con las facturas que registres hasta el cierre.");

  const result: CashForecastResult = {
    today,
    horizonEnd,
    opening: { balanceCents: openingCents, date: i.opening?.date ?? null, ageDays, stale, assumedZero },
    weeks,
    months,
    movements,
    lowest,
    firstNegative,
    totals: { inflowsCents, outflowsCents, taxesCents, socialSecurityCents, closingCents: running },
    overdueReceivables,
    overdueReceivablesCents,
    later,
    socialSecurityIncluded: movements.some((mv) => mv.kind === "cuota"),
  };

  return envelope({
    calculation: "cash-forecast",
    input: i,
    params: p,
    trace: t,
    result,
    sources: [LEY_3_2004, RIRPF_78, ...src("LIVA", "LIRPF", "AEAT_CALENDARIO", "LGSS")],
    assumptions: [
      "El saldo de partida es el último que indicaste, como si fuera el de hoy: no leemos tu banco.",
      `Cada factura emitida pendiente se cobra el día de su vencimiento. Si no tiene vencimiento, suponemos ${DEFAULT_PAYMENT_TERM_DAYS} días desde su fecha: es el plazo que fija la Ley 3/2004 (art. 4.1) entre empresas cuando no se pacta otro, no el plazo real de tu cliente; pon el vencimiento en la factura si lo conoces.`,
      "Los cobros que ya deberían haber llegado no se dan por cobrados: se enseñan aparte.",
      `Cada factura recibida pendiente se paga en su vencimiento (o a los ${DEFAULT_PAYMENT_TERM_DAYS} días de su fecha); las ya vencidas, hoy.`,
      "Los impuestos son los que calcula tu panel con las facturas registradas (303 y 130; 111 y 115 si tienes retenciones), en el último día de su plazo. Los del trimestre en curso cambiarán con las facturas que faltan. Un 303 a compensar no sale de la cuenta.",
      "La retención de un gasto aún sin pagar se ingresa en el 111 o 115 del trimestre en que lo pagues.",
      "La cuota de autónomos de cada mes es la de la tarifa plana mientras dure y, después, la de tu base de cotización actual con los tipos de ese año; se carga el último día hábil del mes.",
      "El mismo día, primero salen los pagos y después entran los cobros.",
    ],
    limitations: [
      "No incluye gastos que aún no has registrado (alquiler, nóminas, préstamos, compras futuras), facturas que emitirás ni retiradas personales.",
      "No incluye la declaración de la renta (modelo 100), el modelo 131 de módulos, el Impuesto sobre Sociedades ni aplazamientos o fraccionamientos de pago.",
      "Si domicilias los impuestos, el cargo es el último día del plazo; los festivos autonómicos y locales no se tienen en cuenta.",
    ],
    warnings,
  });
}

/** «a», «a y b», «a, b y c». */
function listEs(items: readonly string[]): string {
  return items.length <= 1 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} y ${items[items.length - 1]}`;
}

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
