/**
 * F11-lite · «Tu renta de autónomo»: estimación de la declaración anual del IRPF (modelo 100) de quien
 * lleva su actividad en estimación directa (simplificada por defecto) y, opcionalmente, otros rendimientos
 * del trabajo. Se apoya en `computeIrpf` (escalas, mínimo personal y familiar, reducciones y planes de
 * pensiones) y en `hardToJustifyExpenses`: no repite ningún tipo ni escala.
 *
 * Es una estimación, no la declaración: no incluye deducciones estatales ni autonómicas (solo un importe que
 * introduce la persona), ni discapacidad, ni tributación conjunta, ni rendimientos del capital o ganancias.
 */
import { z } from "zod";
import { Trace, envelope } from "../core";
import { type Dec, ZERO, clampZero, d, eur, min, ratio } from "../money";
import { getParams } from "../params";
import { FiscalYearSchema, MoneySchema, RegionSchema } from "../schemas";
import { src } from "../sources";
import type { CalculationResult } from "../types";
import { hardToJustifyExpenses } from "./autonomo";
import { computeIrpf } from "./irpf";

export const RentaAutonomoInputSchema = z.object({
  fiscalYear: FiscalYearSchema,
  region: RegionSchema,
  age: z.number().int().min(16).max(120).default(40),
  descendantsAges: z.array(z.number().int().min(0).max(25)).max(15).default([]),
  /** Ingresos íntegros de la actividad del ejercicio, sin IVA. */
  annualRevenue: MoneySchema,
  /** Gastos deducibles de la actividad, sin IVA y SIN la cuota de autónomos. */
  annualExpenses: MoneySchema.default(0),
  /** Cuotas de autónomos (RETA) pagadas en el ejercicio: gasto deducible del titular. */
  socialSecurityPaid: MoneySchema.default(0),
  /** Estimación directa simplificada (aplica provisiones y gastos de difícil justificación). */
  simplifiedDirectEstimation: z.boolean().default(true),
  /** Retenciones que te han practicado tus clientes en las facturas del ejercicio. */
  activityWithholdings: MoneySchema.default(0),
  /** Pagos fraccionados (modelo 130) del ejercicio, incluido el del 4.º trimestre que se ingresa en enero. */
  modelo130Paid: MoneySchema.default(0),
  /** Otros rendimientos íntegros del trabajo (nómina) del ejercicio. */
  workGrossIncome: MoneySchema.default(0),
  /** Cotizaciones a la Seguridad Social de esa nómina. */
  workSocialSecurity: MoneySchema.default(0),
  /** Retenciones practicadas en esa nómina. */
  workWithholdings: MoneySchema.default(0),
  /** Aportaciones a planes de pensiones (se limitan al máximo del ejercicio). */
  pensionPlanContributions: MoneySchema.default(0),
  /** Deducciones en la cuota (estatales o autonómicas) que ya conozcas y quieras aplicar: el motor no las calcula. */
  otherQuotaDeductions: MoneySchema.default(0),
});
export type RentaAutonomoInput = z.input<typeof RentaAutonomoInputSchema>;

export interface RentaAutonomoResult {
  activityNetIncome: number;
  hardToJustifyExpenses: number;
  generalTaxableBase: number;
  personalFamilyMinimum: number;
  totalQuota: number;
  quotaDeductions: number;
  quotaAfterDeductions: number;
  activityWithholdings: number;
  workWithholdings: number;
  modelo130Paid: number;
  totalPaidOnAccount: number;
  /** Positivo: a pagar. Negativo: a devolver. */
  result: number;
  outcome: "a_pagar" | "a_devolver" | "cero";
  effectiveRate: number;
  marginalRate: number;
}

export function calculateRentaAutonomo(raw: RentaAutonomoInput): CalculationResult<RentaAutonomoResult> {
  const i = RentaAutonomoInputSchema.parse(raw);
  const t = new Trace();

  const revenue = d(i.annualRevenue);
  const expenses = d(i.annualExpenses);
  const ss = d(i.socialSecurityPaid);
  t.add("RENTA.INGRESOS", "Ingresos de la actividad (sin IVA)", revenue);
  t.add("RENTA.GASTOS", "Gastos deducibles (sin la cuota de autónomos)", expenses.neg());
  if (ss.gt(0)) t.add("RENTA.CUOTA_RETA", "Cuotas de autónomos pagadas en el año", ss.neg());
  const preliminary = revenue.minus(expenses).minus(ss);

  const p = getParams(i.fiscalYear);
  const hard: Dec = i.simplifiedDirectEstimation ? hardToJustifyExpenses(preliminary, p.irpf.edsHardToJustifyRate, p.irpf.edsHardToJustifyCap) : ZERO;
  if (hard.gt(0)) {
    t.add("RENTA.DIFICIL_JUSTIFICACION", `Provisiones y gastos de difícil justificación (${p.irpf.edsHardToJustifyRate} %, máx. ${p.irpf.edsHardToJustifyCap} €)`, hard.neg());
  }
  const activityNet = preliminary.minus(hard);
  t.add("RENTA.RENDIMIENTO_NETO", "Rendimiento neto de la actividad", activityNet);

  // Cuota íntegra sin pagos a cuenta: los pagos y retenciones se restan aquí, uno a uno, para que cada uno tenga su paso.
  const irpf = computeIrpf(
    {
      fiscalYear: i.fiscalYear,
      region: i.region,
      age: i.age,
      descendantsAges: i.descendantsAges,
      workGrossIncome: i.workGrossIncome,
      workSocialSecurity: i.workSocialSecurity,
      activityNetIncome: activityNet.toNumber(),
      pensionPlanContributions: i.pensionPlanContributions,
      withholdingsAndPayments: 0,
    },
    new Trace(),
  );
  // Del cómputo del IRPF solo se muestran los pasos hasta la cuota total (el resultado se rehace aquí con cada pago).
  const upToQuota = irpf.trace.steps.slice(0, irpf.trace.steps.findIndex((s) => s.ruleId === "IRPF.CUOTA_TOTAL") + 1);
  t.merge("IRPF", upToQuota);

  const quota = irpf.values.totalQuota;
  const deductions = min(d(i.otherQuotaDeductions), quota);
  if (deductions.gt(0)) t.add("RENTA.DEDUCCIONES", "Deducciones en la cuota indicadas por ti", deductions.neg());
  const quotaAfter = quota.minus(deductions);
  t.add("RENTA.CUOTA_LIQUIDA", "Cuota líquida tras las deducciones", quotaAfter);

  const whActivity = d(i.activityWithholdings);
  const whWork = d(i.workWithholdings);
  const paid130 = d(i.modelo130Paid);
  if (whActivity.gt(0)) t.add("RENTA.RETENCIONES_ACTIVIDAD", "Retenciones soportadas en tus facturas", whActivity.neg());
  if (whWork.gt(0)) t.add("RENTA.RETENCIONES_TRABAJO", "Retenciones de la nómina", whWork.neg());
  if (paid130.gt(0)) t.add("RENTA.PAGOS_130", "Pagos fraccionados (modelo 130) ya ingresados", paid130.neg());
  const totalPaid = whActivity.plus(whWork).plus(paid130);
  const result = quotaAfter.minus(totalPaid);
  t.add("RENTA.RESULTADO", result.gt(0) ? "Resultado de la renta: a pagar" : result.lt(0) ? "Resultado de la renta: a devolver" : "Resultado de la renta: cero", result);

  const warnings: string[] = [];
  if (paid130.isZero() && i.simplifiedDirectEstimation && activityNet.gt(0)) {
    warnings.push("No has indicado pagos fraccionados (modelo 130). Si presentaste el 130 durante el año, indícalos o el resultado saldrá más alto de lo real.");
  }
  if (revenue.gt(0) && ss.isZero()) {
    warnings.push("No has indicado cuotas de autónomos: son un gasto deducible. Si ya las registraste como gasto, no las repitas; si no, añádelas.");
  }
  if (!d(i.pensionPlanContributions).isZero() && irpf.trace.steps.every((s) => s.ruleId !== "IRPF.PLAN_PENSIONES")) {
    warnings.push("Las aportaciones a planes de pensiones no reducen la base porque no hay rendimientos del trabajo ni de actividades positivos.");
  }

  const totalIncome = irpf.values.totalIncome;
  return envelope({
    calculation: "renta_autonomo",
    input: i,
    params: p,
    region: i.region,
    regime: i.simplifiedDirectEstimation ? "IRPF anual: estimación directa simplificada" : "IRPF anual: estimación directa normal",
    trace: t,
    result: {
      activityNetIncome: eur(activityNet),
      hardToJustifyExpenses: eur(hard),
      generalTaxableBase: eur(irpf.values.generalTaxable),
      personalFamilyMinimum: eur(irpf.values.mpf),
      totalQuota: eur(quota),
      quotaDeductions: eur(deductions),
      quotaAfterDeductions: eur(quotaAfter),
      activityWithholdings: eur(whActivity),
      workWithholdings: eur(whWork),
      modelo130Paid: eur(paid130),
      totalPaidOnAccount: eur(totalPaid),
      result: eur(result),
      outcome: result.gt(0) ? "a_pagar" : result.lt(0) ? "a_devolver" : "cero",
      effectiveRate: ratio(quotaAfter, clampZero(totalIncome)),
      marginalRate: irpf.values.marginal,
    },
    sources: src("LIRPF", "RIRPF", "AEAT_MANUAL_RENTA", "RDL_43_2026"),
    assumptions: [
      "Tributación individual y residencia fiscal en España durante todo el ejercicio; la actividad es tu única actividad económica.",
      "Ingresos y gastos son los del ejercicio completo, sin IVA; las cuotas de autónomos se tratan como gasto deducible del titular.",
      "El mínimo personal y familiar se calcula con la edad y los descendientes indicados (computados íntegramente por ti).",
      "Los pagos fraccionados y las retenciones se restan de la cuota líquida; el 4.º trimestre del 130 se ingresa en enero pero es pago a cuenta del ejercicio.",
    ],
    limitations: [
      "No calcula deducciones estatales ni autonómicas (maternidad, familia numerosa, donativos, alquiler, vivienda...): solo resta el importe que indiques.",
      "No modela discapacidad, ascendientes, pensiones compensatorias, tributación conjunta, rendimientos del capital, ganancias patrimoniales ni bases negativas de otros años.",
      "No es la declaración: el borrador de la AEAT puede incluir datos que tú no tienes aquí (rentas, retenciones de terceros, deducciones).",
    ],
    warnings,
  });
}
