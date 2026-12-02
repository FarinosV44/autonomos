/**
 * Liquidez real: saldo de la cuenta (indicado a mano) frente al beneficio y a la reserva fiscal.
 *
 * Es un cálculo de COMPOSICIÓN, como el reparto de «tu dinero frente a Hacienda» (panel.ts): recibe cifras que el motor
 * ya ha calculado (lo que es de Hacienda: IVA, IRPF, retenciones practicadas) y las compara con lo que de verdad hay en
 * la cuenta. No lee ningún banco ni mueve dinero. Toda la aritmética es decimal (decimal.js).
 *
 * Criterio: del saldo, no es tuyo (1) lo que debes ingresar a Hacienda (IVA, pagos fraccionados, IRPF de la renta y
 * retenciones que descontaste a profesionales y arrendadores) y (2) lo que debes a proveedores en facturas aún sin
 * pagar. Lo que te quede es dinero libre. Lo que te deben tus clientes se muestra aparte: aún no está en la cuenta.
 */
import { z } from "zod";
import { Trace, envelope } from "../core";
import { ZERO, clampZero, d, esAmount, eur, max, ratio } from "../money";
import { getParams } from "../params";
import { FiscalYearSchema, MoneySchema } from "../schemas";
import { src } from "../sources";
import type { CalculationResult } from "../types";
import { daysBetween } from "./cobros";

/** Importe con signo (la cuenta puede estar en descubierto; el beneficio, en pérdidas), con el tope de cordura del motor. */
const SignedMoney = z.number().min(-100_000_000).max(100_000_000);
const IsoDate = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, "Fecha ISO yyyy-mm-dd");

/** Días a partir de los cuales el saldo indicado se considera desfasado. */
export const BALANCE_STALE_DAYS = 30;
/** Diferencia mínima (en euros y en proporción) entre el saldo y la estimación con facturas para avisar. */
export const GAP_MIN_EUR = 100;
export const GAP_MIN_SHARE = 0.1;

export const LiquidityInputSchema = z
  .object({
    fiscalYear: FiscalYearSchema,
    /** Saldo de la cuenta que el cliente indica (€, puede ser negativo). */
    balance: SignedMoney,
    /** Fecha a la que corresponde ese saldo (aaaa-mm-dd). */
    balanceDate: IsoDate,
    /** Fecha de hoy (aaaa-mm-dd, hora de Madrid). */
    today: IsoDate,
    /** Lo que es de Hacienda según el reparto del panel: IVA + IRPF (130 y renta) + retenciones practicadas pendientes. */
    haciendaTotal: MoneySchema.default(0),
    /** Facturas de gastos pendientes de pago (total con IVA y sin la retención): lo que debes a proveedores. */
    pendingPayables: MoneySchema.default(0),
    /** Retenciones de gastos pendientes y sin fecha de pago (aún en ningún 111/115): al pagar se ingresan a Hacienda. */
    pendingWithholdings: MoneySchema.default(0),
    /** Facturas emitidas pendientes de cobro (total con IVA): dinero que aún no está en la cuenta. */
    pendingReceivables: MoneySchema.default(0),
    /** Cuota mensual de autónomos de la base elegida (0 si no se conoce). */
    socialSecurityMonthlyFee: MoneySchema.default(0),
    /** Beneficio del año (ingresos − gastos deducibles, sin IVA). */
    profitYtd: SignedMoney,
    /** Dinero estimado con las facturas (cifra del reparto del panel), para compararlo con el saldo real. */
    cashEstimate: SignedMoney,
  })
  .refine((v) => v.balanceDate <= v.today, { message: "La fecha del saldo no puede ser futura.", path: ["balanceDate"] });
export type LiquidityInput = z.input<typeof LiquidityInputSchema>;

export type LiquidityCoverage = "holgada" | "justa" | "insuficiente";

export interface LiquidityResult {
  /** Saldo indicado y su fecha. */
  balance: number;
  balanceDate: string;
  /** Días entre la fecha del saldo y hoy. */
  balanceAgeDays: number;
  /** El saldo tiene más de `BALANCE_STALE_DAYS` días: conviene actualizarlo. */
  stale: boolean;
  /** Lo que es de Hacienda y debes apartar (reserva fiscal sugerida). */
  haciendaReserve: number;
  /** Lo que debes a proveedores en facturas aún sin pagar. */
  payables: number;
  /** Dinero libre: saldo − reserva fiscal − pagos pendientes (puede ser negativo). */
  free: number;
  /** Lo libre una vez apartada la próxima cuota de autónomos. */
  freeAfterSocialSecurity: number;
  /** Lo que falta para cubrir lo que debes (0 si ya está cubierto). */
  shortfall: number;
  /** insuficiente: no cubre lo que debes; justa: lo cubre pero no alcanza para la próxima cuota de autónomos; holgada: sobra. */
  coverage: LiquidityCoverage;
  /** Porcentaje del saldo que es de Hacienda (0 si el saldo no es positivo). */
  haciendaSharePercent: number;
  /** Facturas emitidas por cobrar (aún no están en el saldo). */
  toCollect: number;
  /** Dinero libre cuando cobres lo pendiente. */
  freeWhenCollected: number;
  /** Beneficio del año (para compararlo con el saldo: no son lo mismo). */
  profitYtd: number;
  /** Dinero estimado con las facturas. */
  cashEstimate: number;
  /** Saldo − dinero estimado con facturas. */
  estimateGap: number;
  /** La diferencia es grande: probablemente falta algún cobro, gasto o movimiento por registrar. */
  gapIsLarge: boolean;
}

export function calculateLiquidity(raw: LiquidityInput): CalculationResult<LiquidityResult> {
  const i = LiquidityInputSchema.parse(raw);
  const p = getParams(i.fiscalYear);
  const t = new Trace();
  const balance = d(i.balance);
  const age = daysBetween(i.balanceDate, i.today);
  t.add("LIQ.SALDO", `Saldo de tu cuenta a ${i.balanceDate.split("-").reverse().join("/")} (indicado por ti)`, balance);
  const hacienda = d(i.haciendaTotal).plus(i.pendingWithholdings);
  t.add("LIQ.RESERVA", "Reserva fiscal: lo que es de Hacienda (IVA, IRPF y retenciones practicadas)", hacienda.neg());
  if (i.pendingWithholdings > 0) t.add("LIQ.RETENCION_PENDIENTE", "De ella, retenciones de gastos aún sin pagar (se ingresan cuando pagues)", d(i.pendingWithholdings).neg());
  const payables = d(i.pendingPayables);
  if (payables.gt(0)) t.add("LIQ.PAGOS_PENDIENTES", "Facturas de gastos pendientes de pago a proveedores", payables.neg());
  const free = balance.minus(hacienda).minus(payables);
  t.add("LIQ.LIBRE", "Dinero libre", free);
  const fee = d(i.socialSecurityMonthlyFee);
  const afterSs = free.minus(fee);
  if (fee.gt(0)) t.add("LIQ.TRAS_CUOTA", "Dinero libre tras la próxima cuota de autónomos", afterSs);
  const toCollect = d(i.pendingReceivables);
  const whenCollected = free.plus(toCollect);
  if (toCollect.gt(0)) t.add("LIQ.LIBRE_AL_COBRAR", "Dinero libre cuando cobres las facturas pendientes", whenCollected);
  const cash = d(i.cashEstimate);
  const gap = balance.minus(cash);
  t.add("LIQ.DIFERENCIA", "Diferencia entre tu saldo y el dinero estimado con tus facturas", gap);

  const shortfall = clampZero(free.neg());
  const coverage: LiquidityCoverage = free.lt(0) ? "insuficiente" : fee.gt(0) && afterSs.lt(0) ? "justa" : "holgada";
  const stale = age > BALANCE_STALE_DAYS;
  // Solo cuando el saldo es MENOR que lo estimado: la estimación no incluye el saldo a 1 de enero, así que un saldo mayor
  // se explica por ahorros previos y no indica que falte nada por registrar.
  const gapIsLarge = gap.lt(0) && gap.abs().gte(GAP_MIN_EUR) && gap.abs().gte(max(cash.abs(), balance.abs()).times(GAP_MIN_SHARE));

  const warnings: string[] = [];
  if (coverage === "insuficiente") warnings.push("Tu saldo no cubre lo que debes a Hacienda y a tus proveedores: faltan " + esAmount(shortfall) + " €. Conviene apartar dinero antes de los próximos plazos.");
  else if (coverage === "justa") warnings.push("Tu saldo cubre lo que debes, pero no alcanza para la próxima cuota de autónomos una vez apartado todo lo demás.");
  if (stale) warnings.push(`El saldo que indicaste tiene ${age} días: actualízalo para que la comparación sea fiable.`);
  if (gapIsLarge) warnings.push("Tu saldo es bastante menor que el dinero estimado con tus facturas de este año: puede faltar algún gasto o pago por registrar, o haber retiradas personales de la cuenta.");

  return envelope({
    calculation: "liquidity",
    input: i,
    params: p,
    regime: "IVA régimen general + IRPF estimación directa",
    trace: t,
    result: {
      balance: eur(balance),
      balanceDate: i.balanceDate,
      balanceAgeDays: age,
      stale,
      haciendaReserve: eur(hacienda),
      payables: eur(payables),
      free: eur(free),
      freeAfterSocialSecurity: eur(afterSs),
      shortfall: eur(shortfall),
      coverage,
      haciendaSharePercent: balance.gt(0) ? ratio(hacienda, balance) : eur(ZERO),
      toCollect: eur(toCollect),
      freeWhenCollected: eur(whenCollected),
      profitYtd: eur(i.profitYtd),
      cashEstimate: eur(cash),
      estimateGap: eur(gap),
      gapIsLarge,
    },
    sources: [...src("LIVA", "LIRPF", "RIRPF", "LGSS")],
    assumptions: [
      "El saldo es el que tú indicas, a la fecha que indicas: no leemos tu banco.",
      "La reserva fiscal es la del reparto de «Tu dinero frente a Hacienda» a día de hoy: IVA y pagos fraccionados de los trimestres en curso, IRPF que se regulariza en la renta y retenciones practicadas pendientes de ingresar. Los trimestres con plazo vencido se dan por ingresados.",
      "Los gastos que marcaste como pendientes de pago se restan porque ese dinero ya es de tus proveedores; los gastos sin marcar se dan por pagados.",
    ],
    limitations: [
      "El beneficio y el saldo no son lo mismo: el beneficio no incluye el IVA ni lo que aún no has cobrado o pagado, y el saldo puede incluir dinero personal.",
      "La estimación con facturas solo cuenta los movimientos de este año (no el saldo a 1 de enero): solo se avisa si tu saldo es bastante menor.",
      "No incluye otras deudas (préstamos, impuestos locales) ni gastos futuros previstos, y no sustituye el consejo de tu asesor.",
    ],
    warnings,
  });
}
