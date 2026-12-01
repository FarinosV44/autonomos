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
import { type Dec, ZERO, clampZero, d, esAmount, eur, min, ratio } from "../money";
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
  /** Aportaciones propias a planes de pensiones individuales (límite general de 1.500 €). */
  pensionPlanContributions: MoneySchema.default(0),
  /** Aportaciones propias a planes de empleo de autónomos o sectoriales (incremento de hasta 4.250 €, art. 52.1.b.2.º LIRPF). */
  pensionPlanSelfEmployedContributions: MoneySchema.default(0),
  /** Contribuciones empresariales al plan de pensiones (incremento de hasta 8.500 €, art. 52.1.b.1.º LIRPF). */
  pensionPlanEmployerContributions: MoneySchema.default(0),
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
  pensionContributed: number;
  pensionApplied: number;
  /** Positivo: a pagar. Negativo: a devolver. */
  result: number;
  /** Solo en 2026 con estimación simplificada: el mismo resultado sin la DA 67.ª (5 % y 2.000 €), por si el RDL 43/2026 no se convalida. */
  resultWithoutDa67: number | null;
  outcome: "a_pagar" | "a_devolver" | "cero";
  effectiveRate: number;
  marginalRate: number;
}

/** Cálculo de la cuota con un porcentaje y un tope de difícil justificación dados. */
function run(i: z.infer<typeof RentaAutonomoInputSchema>, hardRate: number, hardCap: number, trace: Trace, withTrace: boolean) {
  const revenue = d(i.annualRevenue);
  const expenses = d(i.annualExpenses);
  const ss = d(i.socialSecurityPaid);
  const preliminary = revenue.minus(expenses).minus(ss);
  const hard: Dec = i.simplifiedDirectEstimation ? hardToJustifyExpenses(preliminary, hardRate, hardCap) : ZERO;
  const activityNet = preliminary.minus(hard);
  if (withTrace) {
    trace.add("RENTA.INGRESOS", "Ingresos de la actividad (sin IVA)", revenue);
    trace.add("RENTA.GASTOS", "Gastos deducibles (sin la cuota de autónomos)", expenses.neg());
    if (ss.gt(0)) trace.add("RENTA.CUOTA_RETA", "Cuotas de autónomos pagadas en el año", ss.neg());
    if (hard.gt(0)) trace.add("RENTA.DIFICIL_JUSTIFICACION", `Provisiones y gastos de difícil justificación (${hardRate} %, máx. ${hardCap} €)`, hard.neg());
    trace.add("RENTA.RENDIMIENTO_NETO", "Rendimiento neto de la actividad", activityNet);
  }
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
      pensionPlanSelfEmployedContributions: i.pensionPlanSelfEmployedContributions,
      pensionPlanEmployerContributions: i.pensionPlanEmployerContributions,
      withholdingsAndPayments: 0,
    },
    new Trace(),
  );
  if (withTrace) {
    // Del cómputo del IRPF solo se muestran los pasos hasta la cuota total (el resultado se rehace aquí con cada pago).
    const steps = irpf.trace.steps;
    trace.merge("IRPF", steps.slice(0, steps.findIndex((s) => s.ruleId === "IRPF.CUOTA_TOTAL") + 1));
  }
  const quota = irpf.values.totalQuota;
  const deductions = min(d(i.otherQuotaDeductions), quota);
  const quotaAfter = quota.minus(deductions);
  if (withTrace) {
    if (deductions.gt(0)) trace.add("RENTA.DEDUCCIONES", "Deducciones en la cuota indicadas por ti", deductions.neg());
    trace.add("RENTA.CUOTA_LIQUIDA", "Cuota líquida tras las deducciones", quotaAfter);
  }
  const whActivity = d(i.activityWithholdings);
  const whWork = d(i.workWithholdings);
  const paid130 = d(i.modelo130Paid);
  const totalPaid = whActivity.plus(whWork).plus(paid130);
  if (withTrace) {
    if (whActivity.gt(0)) trace.add("RENTA.RETENCIONES_ACTIVIDAD", "Retenciones soportadas en tus facturas", whActivity.neg());
    if (whWork.gt(0)) trace.add("RENTA.RETENCIONES_TRABAJO", "Retenciones de la nómina", whWork.neg());
    if (paid130.gt(0)) trace.add("RENTA.PAGOS_130", "Pagos fraccionados (modelo 130) ya ingresados", paid130.neg());
  }
  const result = quotaAfter.minus(totalPaid);
  if (withTrace) trace.add("RENTA.RESULTADO", result.gt(0) ? "Resultado de la renta: a pagar" : result.lt(0) ? "Resultado de la renta: a devolver" : "Resultado de la renta: cero", result);
  return { hard, activityNet, irpf, quota, deductions, quotaAfter, whActivity, whWork, paid130, totalPaid, result };
}

export function calculateRentaAutonomo(raw: RentaAutonomoInput): CalculationResult<RentaAutonomoResult> {
  const i = RentaAutonomoInputSchema.parse(raw);
  const t = new Trace();
  const p = getParams(i.fiscalYear);
  const c = run(i, p.irpf.edsHardToJustifyRate, p.irpf.edsHardToJustifyCap, t, true);
  const iv = c.irpf.values;

  // DA 67.ª LIRPF (RDL 43/2026, pendiente de convalidación): en 2026 el porcentaje y el tope son mayores que los base (2025).
  const base = getParams(2025).irpf;
  const da67 = i.fiscalYear === 2026 && i.simplifiedDirectEstimation && (p.irpf.edsHardToJustifyRate !== base.edsHardToJustifyRate || p.irpf.edsHardToJustifyCap !== base.edsHardToJustifyCap);
  const alt = da67 ? run(i, base.edsHardToJustifyRate, base.edsHardToJustifyCap, new Trace(), false) : null;

  const warnings: string[] = [];
  if (da67 && alt) {
    warnings.push(
      `Para 2026 se aplica la disposición adicional 67.ª de la Ley del IRPF (Real Decreto-ley 43/2026, pendiente de convalidación en el Congreso): ${p.irpf.edsHardToJustifyRate} % de difícil justificación con máximo de ${esAmount(p.irpf.edsHardToJustifyCap)} €. Sin ella (${base.edsHardToJustifyRate} % y ${esAmount(base.edsHardToJustifyCap)} €) el resultado sería ${esAmount(alt.result)} € (${alt.result.gte(0) ? "a pagar" : "a devolver"}).`,
    );
  }
  if (c.paid130.isZero() && i.simplifiedDirectEstimation && c.activityNet.gt(0)) {
    warnings.push("No has indicado pagos fraccionados (modelo 130). Si presentaste el 130 durante el año, indícalos o el resultado saldrá más alto de lo real.");
  }
  if (d(i.annualRevenue).gt(0) && d(i.socialSecurityPaid).isZero()) {
    warnings.push("No has indicado cuotas de autónomos: son un gasto deducible. Si ya las registraste como gasto, no las repitas; si no, añádelas.");
  }
  if (iv.pensionContributed.gt(iv.pension)) {
    warnings.push(
      `Solo se aplican ${esAmount(iv.pension)} € de los ${esAmount(iv.pensionContributed)} € aportados a planes de pensiones (límite del ejercicio: ${esAmount(iv.pensionLimit)} €). El exceso por insuficiencia de base o por el límite del 30 % se puede reducir en los cinco ejercicios siguientes (art. 52.2 de la Ley del IRPF); el cálculo no lo arrastra.`,
    );
  }

  const totalIncome = iv.totalIncome;
  return envelope({
    calculation: "renta_autonomo",
    input: i,
    params: p,
    region: i.region,
    regime: i.simplifiedDirectEstimation ? "IRPF anual: estimación directa simplificada" : "IRPF anual: estimación directa normal",
    trace: t,
    result: {
      activityNetIncome: eur(c.activityNet),
      hardToJustifyExpenses: eur(c.hard),
      generalTaxableBase: eur(iv.generalTaxable),
      personalFamilyMinimum: eur(iv.mpf),
      totalQuota: eur(c.quota),
      quotaDeductions: eur(c.deductions),
      quotaAfterDeductions: eur(c.quotaAfter),
      activityWithholdings: eur(c.whActivity),
      workWithholdings: eur(c.whWork),
      modelo130Paid: eur(c.paid130),
      totalPaidOnAccount: eur(c.totalPaid),
      pensionContributed: eur(iv.pensionContributed),
      pensionApplied: eur(iv.pension),
      result: eur(c.result),
      resultWithoutDa67: alt ? eur(alt.result) : null,
      outcome: c.result.gt(0) ? "a_pagar" : c.result.lt(0) ? "a_devolver" : "cero",
      effectiveRate: ratio(c.quotaAfter, clampZero(totalIncome)),
      marginalRate: iv.marginal,
    },
    // El RDL 43/2026 solo interviene en 2026 (DA 67.ª LIRPF).
    sources: src("LIRPF", "RIRPF", "AEAT_MANUAL_RENTA", ...(da67 ? (["RDL_43_2026"] as const) : [])),
    assumptions: [
      "Tributación individual y residencia fiscal en España durante todo el ejercicio; la actividad es tu única actividad económica.",
      "Ingresos y gastos son los del ejercicio completo, sin IVA; las cuotas de autónomos se tratan como gasto deducible del titular.",
      "El mínimo personal y familiar se calcula con la edad y los descendientes indicados (computados íntegramente por ti).",
      "Los pagos fraccionados y las retenciones se restan de la cuota líquida; el 4.º trimestre del 130 se ingresa en enero pero es pago a cuenta del ejercicio.",
      "Planes de pensiones: límite del art. 52.1 LIRPF (el menor del 30 % de los rendimientos y 1.500 € más los incrementos por contribuciones empresariales y planes de empleo de autónomos, con máximo conjunto de 8.500 €); la escala de la contribución empresarial no se modela.",
    ],
    limitations: [
      "No calcula deducciones estatales ni autonómicas (maternidad, familia numerosa, donativos, alquiler, vivienda...): solo resta el importe que indiques.",
      "No modela discapacidad, ascendientes, pensiones compensatorias, tributación conjunta, rendimientos del capital, ganancias patrimoniales ni bases negativas de otros años.",
      "No arrastra los excesos de aportaciones a planes de pensiones de otros ejercicios (art. 52.2).",
      "No es la declaración: el borrador de la AEAT puede incluir datos que tú no tienes aquí (rentas, retenciones de terceros, deducciones).",
    ],
    warnings,
  });
}
