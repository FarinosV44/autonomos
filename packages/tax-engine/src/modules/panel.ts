/**
 * Panel «tu dinero frente a Hacienda» y aviso de regularización de la cuota de autónomos.
 *
 * Son cálculos de COMPOSICIÓN: reciben cifras que el motor ya ha calculado a partir del libro
 * registro (reserva, 303, 130) y las ordenan en lo que es de Hacienda y lo que es del cliente.
 * Toda la aritmética es decimal (decimal.js) y cada cifra deja su paso en el desglose.
 */
import { z } from "zod";
import { Trace, envelope } from "../core";
import { type Dec, ZERO, clampZero, d, esAmount, eur, max } from "../money";
import { getParams } from "../params";
import { FiscalYearSchema, MoneySchema } from "../schemas";
import { src } from "../sources";
import type { CalculationResult, FiscalYear } from "../types";
import { computeReta } from "./reta";

/* ------------------------------------------------------------------ */
/* F1 · Tu dinero frente a Hacienda                                     */
/* ------------------------------------------------------------------ */

/** Importe con signo (un abono o una diferencia puede ser negativa), con el tope de cordura del motor. */
const SignedMoney = z.number().min(-100_000_000).max(100_000_000);

export const MoneySplitInputSchema = z.object({
  fiscalYear: FiscalYearSchema,
  /** Cobrado en el año: suma de los totales de las facturas emitidas (ya sin la retención que practicó el cliente). */
  collectedToDate: SignedMoney,
  /** Pagado en el año: suma de los totales de las facturas de gastos (IVA incluido). */
  paidToDate: SignedMoney.default(0),
  /** IVA de trimestres cuyo plazo ya venció y que se da por ingresado. */
  vatSettledToDate: MoneySchema.default(0),
  /** Pagos fraccionados (130) de trimestres cuyo plazo ya venció y que se dan por ingresados. */
  modelo130PaidToDate: MoneySchema.default(0),
  /** IVA pendiente de ingresar (303 del trimestre en curso y, si no ha vencido, el anterior). */
  vatToReserve: MoneySchema.default(0),
  /** IRPF pendiente según la reserva fiscal (ya descontadas retenciones y 130 vencidos). */
  irpfToReserve: MoneySchema.default(0),
  /** 130 del trimestre en curso (0 si no presenta el 130). */
  modelo130ThisQuarter: MoneySchema.default(0),
  /** Cuota mensual de autónomos de la base elegida (0 si no se conoce). */
  socialSecurityMonthlyFee: MoneySchema.default(0),
  /**
   * Total (con IVA) de las facturas emitidas marcadas como pendientes de cobro: forma parte de `collectedToDate`
   * pero el dinero aún no está en la cuenta, así que se resta del dinero estimado.
   */
  pendingCollectionToDate: MoneySchema.default(0),
  /**
   * IVA de esas facturas pendientes de cobro. El IVA se devenga al emitir, no al cobrar (art. 75 LIVA): sigue
   * incluido en lo que es de Hacienda aunque el dinero no esté cobrado. Solo se muestra aparte.
   */
  pendingCollectionVat: MoneySchema.default(0),
  /**
   * Total (con IVA y sin la retención) de las facturas de gastos marcadas como pendientes de pago: forma parte de
   * `paidToDate` pero el dinero sigue en la cuenta, así que se suma al dinero estimado y se aparta como deuda con
   * proveedores (no es tuyo). No cambia ningún impuesto.
   */
  pendingPaymentToDate: MoneySchema.default(0),
  /**
   * Retenciones que has practicado a profesionales y arrendadores (modelos 111 y 115) de trimestres aún por ingresar.
   * El dinero retenido no se pagó al proveedor (la factura se registra neta), así que sigue en tu cuenta pero es de Hacienda.
   */
  withholdingsToReserve: MoneySchema.default(0),
  /** Retenciones (111 y 115) de trimestres cuyo plazo ya venció y que se dan por ingresadas: ya no están en tu cuenta. */
  withholdingsSettledToDate: MoneySchema.default(0),
});
export type MoneySplitInput = z.input<typeof MoneySplitInputSchema>;

export interface MoneySplitResult {
  /** Dinero que tendrías según tus facturas, antes de repartirlo. */
  cashEstimate: number;
  /** IVA que es de Hacienda. */
  vat: number;
  /** IRPF a corto plazo: el 130 del trimestre. */
  irpfModelo130: number;
  /** IRPF que se regulariza en la renta (reserva por encima del 130). */
  irpfAnnual: number;
  /** IVA + IRPF. */
  haciendaTotal: number;
  /** Lo que queda como tuyo (puede ser negativo si lo registrado no cubre lo que debes apartar). */
  yours: number;
  /** Lo tuyo una vez apartada la próxima cuota de autónomos. */
  yoursAfterSocialSecurity: number;
  /** Porcentaje del dinero estimado que es de Hacienda (0 si no hay dinero). */
  haciendaSharePercent: number;
  /** Total de las facturas emitidas pendientes de cobro (ya restado del dinero estimado). */
  pendingCollection: number;
  /** IVA de las facturas pendientes de cobro: es de Hacienda (criterio de devengo) aunque aún no lo hayas cobrado. */
  unpaidVat: number;
  /** Retenciones practicadas (111 y 115) pendientes de ingresar: son de Hacienda y están incluidas en `haciendaTotal`. */
  withholdings: number;
  /** Facturas de gastos aún no pagadas (ya sumadas al dinero estimado y apartadas de lo tuyo). */
  pendingPayment: number;
}

export function calculateMoneySplit(raw: MoneySplitInput): CalculationResult<MoneySplitResult> {
  const i = MoneySplitInputSchema.parse(raw);
  const p = getParams(i.fiscalYear);
  const t = new Trace();
  const collected = d(i.collectedToDate);
  const paid = d(i.paidToDate);
  t.add("SPLIT.COBRADO", "Facturado en el año según tus facturas (con IVA)", collected);
  const pendingCollection = d(i.pendingCollectionToDate);
  const unpaidVat = d(i.pendingCollectionVat);
  if (pendingCollection.gt(0)) t.add("SPLIT.PENDIENTE_COBRO", "Facturas emitidas aún no cobradas (con IVA)", pendingCollection.neg());
  t.add("SPLIT.PAGADO", "Pagado en el año en gastos (IVA incluido)", paid.neg());
  const pendingPayment = d(i.pendingPaymentToDate);
  if (pendingPayment.gt(0)) t.add("SPLIT.PENDIENTE_PAGO", "Facturas de gastos aún no pagadas (el dinero sigue en tu cuenta)", pendingPayment);
  const vatSettled = d(i.vatSettledToDate);
  if (vatSettled.gt(0)) t.add("SPLIT.IVA_INGRESADO", "IVA de trimestres vencidos, dado por ingresado", vatSettled.neg());
  const paid130 = d(i.modelo130PaidToDate);
  if (paid130.gt(0)) t.add("SPLIT.130_INGRESADO", "Pagos fraccionados (130) de trimestres vencidos, dados por ingresados", paid130.neg());
  const whSettled = d(i.withholdingsSettledToDate);
  if (whSettled.gt(0)) t.add("SPLIT.RETENCIONES_INGRESADAS", "Retenciones (111 y 115) de trimestres vencidos, dadas por ingresadas", whSettled.neg());
  const cash = collected.minus(pendingCollection).minus(paid).plus(pendingPayment).minus(vatSettled).minus(paid130).minus(whSettled);
  t.add("SPLIT.DINERO", "Dinero estimado según tus facturas", cash);

  const vat = d(i.vatToReserve);
  t.add("SPLIT.IVA", "IVA que es de Hacienda", vat);
  if (unpaidVat.gt(0)) t.add("SPLIT.IVA_NO_COBRADO", "De ese IVA, el de facturas aún no cobradas (se ingresa igualmente: criterio de devengo)", unpaidVat);
  const r130 = d(i.modelo130ThisQuarter);
  const irpfReserve = d(i.irpfToReserve);
  // El 130 es un adelanto de la renta: el IRPF a apartar nunca baja de lo que hay que ingresar este trimestre.
  const irpfTotal = max(irpfReserve, r130);
  const irpfAnnual = irpfTotal.minus(r130);
  t.add("SPLIT.IRPF_130", "IRPF del trimestre (modelo 130)", r130);
  t.add("SPLIT.IRPF_RENTA", "IRPF que se regulariza en la renta", irpfAnnual);
  const withholdings = d(i.withholdingsToReserve);
  if (withholdings.gt(0)) t.add("SPLIT.RETENCIONES", "Retenciones practicadas (111 y 115) pendientes de ingresar", withholdings);
  const hacienda = vat.plus(irpfTotal).plus(withholdings);
  t.add("SPLIT.HACIENDA", "Total que es de Hacienda", hacienda);
  // Lo que debes a tus proveedores sigue en la cuenta pero no es tuyo (igual que lo de Hacienda).
  const yours = cash.minus(hacienda).minus(pendingPayment);
  t.add("SPLIT.TUYO", "Lo que es tuyo", yours);
  const fee = d(i.socialSecurityMonthlyFee);
  const afterSs = yours.minus(fee);
  if (fee.gt(0)) t.add("SPLIT.TUYO_TRAS_CUOTA", "Lo tuyo tras la próxima cuota de autónomos", afterSs);

  const share = cash.gt(0) ? hacienda.div(cash).times(100) : ZERO;
  const warnings: string[] = [];
  if (yours.lt(0)) warnings.push("Lo que has registrado no cubre lo que tendrás que ingresar: faltan " + esAmount(yours.neg()) + " €. Revisa que estén todos los cobros y los gastos del año.");
  else if (fee.gt(0) && afterSs.lt(0)) warnings.push("Una vez apartada la próxima cuota de autónomos, el saldo estimado queda en negativo.");

  return envelope({
    calculation: "money_split",
    input: i,
    params: p,
    regime: "IVA régimen general + IRPF estimación directa",
    trace: t,
    result: {
      cashEstimate: eur(cash),
      vat: eur(vat),
      irpfModelo130: eur(r130),
      irpfAnnual: eur(irpfAnnual),
      haciendaTotal: eur(hacienda),
      yours: eur(yours),
      yoursAfterSocialSecurity: eur(afterSs),
      haciendaSharePercent: eur(share),
      pendingCollection: eur(pendingCollection),
      unpaidVat: eur(unpaidVat),
      withholdings: eur(withholdings),
      pendingPayment: eur(pendingPayment),
    },
    sources: [...src("LIVA", "LIRPF", "RIRPF", "LGSS").map((s) => (s.id === "LIVA" ? { ...s, reference: "Art. 75 (devengo en el momento de prestar el servicio o entregar el bien, no al cobrar) y art. 80.Cuatro (modificación de la base por impago)" } : s))],
    assumptions: [
      "Se supone que las facturas confirmadas están cobradas y pagadas salvo las emitidas que marcaste como pendientes de cobro y los gastos que marcaste como pendientes de pago: el panel no conoce tu saldo bancario (si lo indicas, la liquidez real lo usa).",
      "El IVA de una factura emitida se ingresa en el trimestre en que se emite, aunque tu cliente aún no la haya pagado (criterio de devengo); el régimen especial del criterio de caja no está modelado.",
      "El IVA y el 130 de trimestres ya vencidos se dan por ingresados; los del trimestre en curso se apartan.",
      "Si registras la cuota de autónomos como un gasto, ya está restada del dinero estimado; si no, la cifra «tras la cuota» te da una idea de lo que queda libre.",
    ],
    limitations: [
      "No es tu saldo bancario ni mueve dinero: es una estimación para saber cuánto no es tuyo.",
      "No incluye otras obligaciones (111, 115, impuestos locales) ni la cuota de autónomos pendiente de regularizar.",
    ],
    warnings,
  });
}

/** Base de cotización mensual mínima y máxima que admite la tabla del ejercicio (para validar lo que elige el cliente). */
export function retaBaseRange(fiscalYear: FiscalYear): { min: number; max: number } {
  const b = getParams(fiscalYear).reta.brackets;
  return { min: Math.min(...b.map((x) => x.baseMin)), max: Math.max(...b.map((x) => x.baseMax)) };
}

/** Cuota mensual de autónomos de una base de cotización elegida (base × tipo total del ejercicio, o la cuota fija de la tarifa plana), a céntimos. */
export function retaMonthlyFee(fiscalYear: FiscalYear, monthlyBase: number, flatRate = false): number {
  const p = getParams(fiscalYear);
  // Con la tarifa plana vigente la cuota es la fija del ejercicio, no base × tipo.
  if (flatRate) return p.reta.flatRateMonthly;
  return eur(d(monthlyBase).times(d(p.reta.totalRate).div(100)));
}

/* ------------------------------------------------------------------ */
/* Regularización de la cuota de autónomos (RETA)                       */
/* ------------------------------------------------------------------ */

export const RetaRegularizationInputSchema = z.object({
  fiscalYear: FiscalYearSchema,
  /** Base de cotización mensual elegida (€/mes). */
  chosenMonthlyBase: z.number().min(300).max(10_000),
  /** Ingresos acumulados del año (sin IVA). */
  incomeToDate: MoneySchema,
  /** Gastos acumulados del año SIN la cuota de autónomos. */
  expensesToDate: MoneySchema.default(0),
  /** Meses transcurridos del año (1 a 12): se proyecta el rendimiento anual. */
  monthsElapsed: z.number().int().min(1).max(12),
  /** Autónomo societario o familiar colaborador. */
  corporate: z.boolean().default(false),
});
export type RetaRegularizationInput = z.input<typeof RetaRegularizationInputSchema>;

export interface RetaRegularizationResult {
  projectedAnnualNetIncome: number;
  chosenMonthlyBase: number;
  expectedBracket: number;
  expectedBaseMin: number;
  expectedBaseMax: number;
  /** a_pagar: cotizas menos de lo que te corresponde; a_devolver: más; sin_diferencia: dentro del tramo. */
  outcome: "a_pagar" | "a_devolver" | "sin_diferencia";
  /** Diferencia anual estimada: positiva si habría que pagar, negativa si te devolverían. */
  annualDifference: number;
  /** Diferencia mensual de la cuota entre tu base y la que te correspondería. */
  monthlyBaseGap: number;
  /** Conviene revisar la base (hay diferencia y quedan meses para cambiarla). */
  shouldReview: boolean;
  /** Menos de tres meses de datos: la proyección es poco fiable. */
  lowConfidence: boolean;
}

export function calculateRetaRegularization(raw: RetaRegularizationInput): CalculationResult<RetaRegularizationResult> {
  const i = RetaRegularizationInputSchema.parse(raw);
  const p = getParams(i.fiscalYear);
  const t = new Trace();
  const factor = d(12).div(i.monthsElapsed);
  const net = d(i.incomeToDate).minus(i.expensesToDate);
  const projected = net.times(factor);
  t.add("REG.PROYECCION", `Rendimiento neto anual proyectado (×12/${i.monthsElapsed})`, projected);
  const reta = computeReta({ fiscalYear: i.fiscalYear, annualNetIncomeBeforeSocialSecurity: Math.min(100_000_000, Math.max(-10_000_000, projected.toNumber())), corporate: i.corporate }, t);
  const bracket = reta.values.bracket;
  const base = d(i.chosenMonthlyBase);
  t.add("REG.BASE_ELEGIDA", "Base de cotización que has elegido", base, "EUR/mes");
  t.add("REG.TRAMO_ESPERADO", `Base permitida en el tramo ${reta.values.index + 1}`, `${bracket.baseMin}–${bracket.baseMax} €/mes`, "texto");

  // Con el sistema de ingresos reales se cotiza dentro de la horquilla del tramo que corresponde al rendimiento real:
  // por debajo de la base mínima se paga la diferencia; por encima de la máxima se devuelve el exceso (art. 308 LGSS).
  const minBase = i.corporate ? max(bracket.baseMin, p.reta.corporateMinBase) : d(bracket.baseMin);
  // Con la base mínima específica de los societarios (1.000 €) puede superar la máxima del tramo: la horquilla nunca queda invertida.
  const maxBase = max(bracket.baseMax, minBase);
  const rate = d(p.reta.totalRate).div(100);
  let gap: Dec = ZERO;
  let outcome: RetaRegularizationResult["outcome"] = "sin_diferencia";
  if (base.lt(minBase)) {
    gap = minBase.minus(base);
    outcome = "a_pagar";
  } else if (base.gt(maxBase)) {
    gap = maxBase.minus(base);
    outcome = "a_devolver";
  }
  const annual = gap.times(rate).times(12);
  t.add("REG.DIFERENCIA_BASE", "Diferencia entre tu base y la que te correspondería", gap, "EUR/mes");
  t.add("REG.DIFERENCIA_ANUAL", outcome === "a_devolver" ? "Cuotas pagadas de más (se devolverían)" : "Cuotas pagadas de menos (habría que pagarlas)", annual.abs());

  const lowConfidence = i.monthsElapsed < 3;
  const shouldReview = outcome !== "sin_diferencia" && i.monthsElapsed < 12;
  const warnings: string[] = [];
  if (lowConfidence) warnings.push("Llevas menos de tres meses de datos: la proyección anual puede cambiar mucho. Úsala solo como orientación.");
  if (net.lt(0)) warnings.push("Con lo registrado hasta hoy el rendimiento es negativo: se aplica el primer tramo de la tabla.");
  return envelope({
    calculation: "reta_regularization",
    input: i,
    params: p,
    regime: i.corporate ? "RETA — autónomo societario" : "RETA — cotización por ingresos reales",
    trace: t,
    result: {
      projectedAnnualNetIncome: eur(projected),
      chosenMonthlyBase: eur(base),
      expectedBracket: reta.values.index + 1,
      expectedBaseMin: eur(minBase),
      expectedBaseMax: eur(maxBase),
      outcome,
      annualDifference: outcome === "a_devolver" ? -eur(annual.abs()) : eur(annual),
      monthlyBaseGap: eur(clampZero(gap.abs())),
      shouldReview,
      lowConfidence,
    },
    sources: src("LGSS", "RDL_13_2022", "SS_AUTONOMOS"),
    assumptions: [
      "El ritmo de ingresos y gastos que llevas se mantiene el resto del año (proyección lineal).",
      "La cuota se estima con el tipo total del ejercicio sobre la diferencia de base, durante los 12 meses.",
    ],
    limitations: [
      "La regularización real la hace la Seguridad Social el año siguiente con los rendimientos que le comunica la Agencia Tributaria, no con tu libro registro.",
      "Los gastos no deben incluir la propia cuota de autónomos; si la registras como gasto, el rendimiento sale algo menor del real.",
      "Con la tarifa plana no se regulariza durante esos meses y esta estimación no se aplica.",
      "No incluye pluriactividad, bonificaciones autonómicas ni cambios de base ya solicitados que aún no hayan surtido efecto.",
    ],
    warnings,
  });
}
