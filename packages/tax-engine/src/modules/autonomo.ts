import { z } from "zod";
import { Trace, envelope, solveMonotonic } from "../core";
import { D, type Dec, ZERO, clampZero, d, eur, min, pct, ratio } from "../money";
import { FiscalYearSchema, MoneySchema, RegionSchema } from "../schemas";
import { src } from "../sources";
import type { CalculationResult } from "../types";
import { computeIrpf } from "./irpf";
import { computeReta } from "./reta";

export const AutonomoInputSchema = z.object({
  fiscalYear: FiscalYearSchema,
  region: RegionSchema,
  /** Ingresos anuales de la actividad, sin IVA. */
  annualRevenue: MoneySchema,
  /** Gastos deducibles anuales sin IVA, SIN incluir la cuota de autónomos. */
  annualExpenses: MoneySchema.default(0),
  age: z.number().int().min(16).max(120).default(40),
  descendantsAges: z.array(z.number().int().min(0).max(25)).max(15).default([]),
  flatRate: z.boolean().default(false),
  /** Porcentaje de la facturación sujeta a retención de IRPF (clientes empresa, actividad profesional). */
  withholdingShare: z.number().min(0).max(100).default(0),
  /** Retención del 7 % de nuevo profesional (año de alta y dos siguientes). */
  newProfessional: z.boolean().default(false),
  /** Estimación directa simplificada (aplica gastos de difícil justificación). */
  simplifiedDirectEstimation: z.boolean().default(true),
  /** Sustituye el porcentaje (%) de gastos de difícil justificación del ejercicio (p. ej. 5 % en 2027, sin la DA 67.ª). */
  hardToJustifyRate: z.number().min(0).max(100).optional(),
  /** Sustituye el tope anual de gastos de difícil justificación del ejercicio. */
  hardToJustifyCap: MoneySchema.optional(),
});
export type AutonomoInput = z.input<typeof AutonomoInputSchema>;

export interface AutonomoResult {
  annualRevenue: number;
  annualExpenses: number;
  socialSecurityAnnual: number;
  socialSecurityMonthly: number;
  hardToJustifyExpenses: number;
  activityNetIncome: number;
  irpfAnnual: number;
  withholdings: number;
  irpfPendingAfterWithholdings: number;
  netIncomeAnnual: number;
  netIncomeMonthly: number;
  /** Dinero total que conviene apartar para Hacienda y Seguridad Social cada mes. */
  monthlyReserve: number;
  effectiveTaxRate: number;
  marginalRate: number;
}

/**
 * Provisiones y gastos de difícil justificación en estimación directa simplificada: porcentaje del
 * rendimiento neto previo positivo (art. 30.2.4.ª RIRPF), con tope anual. Lo comparten el cálculo
 * del autónomo, la renta anual y el asistente de decisiones 2027 (que usa el porcentaje sin la DA 67.ª).
 */
export function hardToJustifyExpenses(preliminary: Dec, rate: number, cap: number): Dec {
  return preliminary.gt(0) ? min(preliminary.times(pct(rate)), cap) : ZERO;
}

export function computeAutonomo(raw: AutonomoInput, trace = new Trace()) {
  const i = AutonomoInputSchema.parse(raw);
  const revenue = d(i.annualRevenue);
  const expenses = d(i.annualExpenses);
  trace.add("AUT.INGRESOS", "Ingresos anuales (sin IVA)", revenue);
  trace.add("AUT.GASTOS", "Gastos deducibles (sin cuota de autónomos)", expenses.neg());

  const reta = computeReta(
    { fiscalYear: i.fiscalYear, annualNetIncomeBeforeSocialSecurity: revenue.minus(expenses).toNumber(), flatRate: i.flatRate },
    new Trace(),
  );
  trace.merge("Cuota de autónomos", reta.trace.steps);
  const ssAnnual = reta.values.monthlyFee.times(12);
  trace.add("AUT.CUOTA_ANUAL", "Cuota de autónomos anual (gasto deducible)", ssAnnual.neg());

  const preliminary = revenue.minus(expenses).minus(ssAnnual);
  let hardToJustify: Dec = ZERO;
  const p = reta.params;
  if (i.simplifiedDirectEstimation && preliminary.gt(0)) {
    const hardRate = i.hardToJustifyRate ?? p.irpf.edsHardToJustifyRate;
    const hardCap = i.hardToJustifyCap ?? p.irpf.edsHardToJustifyCap;
    hardToJustify = hardToJustifyExpenses(preliminary, hardRate, hardCap);
    trace.add("AUT.DIFICIL_JUSTIFICACION", `Gastos de difícil justificación (${hardRate} %, máx. ${hardCap} €)`, hardToJustify.neg());
  }
  const activityNet = preliminary.minus(hardToJustify);
  trace.add("AUT.RENDIMIENTO_NETO", "Rendimiento neto de la actividad", activityNet);

  const whRate = i.newProfessional ? p.irpf.professionalWithholdingNewRate : p.irpf.professionalWithholdingRate;
  const withholdings = revenue.times(pct(i.withholdingShare)).times(pct(whRate));

  const irpf = computeIrpf(
    {
      fiscalYear: i.fiscalYear,
      region: i.region,
      age: i.age,
      descendantsAges: i.descendantsAges,
      activityNetIncome: activityNet.toNumber(),
      withholdingsAndPayments: 0,
    },
    new Trace(),
  );
  trace.merge("IRPF", irpf.trace.steps);
  const irpfAnnual = irpf.values.totalQuota;
  if (withholdings.gt(0)) trace.add("AUT.RETENCIONES", `Retenciones practicadas por clientes (${whRate} %)`, withholdings);

  // Lo que entra en tu bolsillo: ingresos - gastos - cuota - IRPF (los gastos de difícil
  // justificación son una deducción fiscal, no un pago real).
  const netAnnual = revenue.minus(expenses).minus(ssAnnual).minus(irpfAnnual);
  trace.add("AUT.NETO_ANUAL", "Ingreso neto anual estimado", netAnnual);
  const pendingIrpf = irpfAnnual.minus(withholdings);
  const monthlyReserve = clampZero(pendingIrpf).div(12).plus(reta.values.monthlyFee);
  trace.add("AUT.RESERVA", "Reserva mensual recomendada (IRPF pendiente + cuota)", monthlyReserve, "EUR/mes");

  return {
    input: i,
    params: p,
    trace,
    values: { revenue, expenses, ssAnnual, ssMonthly: reta.values.monthlyFee, hardToJustify, activityNet, irpfAnnual, withholdings, pendingIrpf, netAnnual, monthlyReserve, marginal: irpf.values.marginal },
  };
}

export function calculateAutonomoNetIncome(raw: AutonomoInput): CalculationResult<AutonomoResult> {
  const c = computeAutonomo(raw);
  const v = c.values;
  return envelope({
    calculation: "autonomo_net_income",
    input: c.input,
    params: c.params,
    region: c.input.region,
    regime: c.input.simplifiedDirectEstimation ? "IRPF estimación directa simplificada + RETA" : "IRPF estimación directa normal + RETA",
    trace: c.trace,
    result: {
      annualRevenue: eur(v.revenue),
      annualExpenses: eur(v.expenses),
      socialSecurityAnnual: eur(v.ssAnnual),
      socialSecurityMonthly: eur(v.ssMonthly),
      hardToJustifyExpenses: eur(v.hardToJustify),
      activityNetIncome: eur(v.activityNet),
      irpfAnnual: eur(v.irpfAnnual),
      withholdings: eur(v.withholdings),
      irpfPendingAfterWithholdings: eur(v.pendingIrpf),
      netIncomeAnnual: eur(v.netAnnual),
      netIncomeMonthly: eur(v.netAnnual.div(12)),
      monthlyReserve: eur(v.monthlyReserve),
      effectiveTaxRate: ratio(v.irpfAnnual.plus(v.ssAnnual), v.revenue),
      marginalRate: v.marginal,
    },
    sources: src("LIRPF", "RIRPF", "LGSS", "RDL_13_2022", "SS_AUTONOMOS"),
    assumptions: [
      "Ingresos y gastos se reparten de forma homogénea durante el año.",
      "Única fuente de renta: la actividad económica.",
      "Los gastos introducidos cumplen los requisitos de deducibilidad (afectación, factura, registro).",
    ],
    limitations: [
      "No incluye el IVA: lo cobras y lo ingresas, no es renta tuya. Usa la calculadora de IVA para el trimestre.",
      "Sin deducciones autonómicas ni planes de pensiones.",
    ],
  });
}

/* ------------------------------------------------------------------ */
/* ¿Cuánto tengo que facturar para ganar X netos al mes?               */
/* ------------------------------------------------------------------ */

export const RequiredRevenueInputSchema = AutonomoInputSchema.omit({ annualRevenue: true, annualExpenses: true }).extend({
  targetNetMonthly: z.number().min(1).max(1_000_000),
  /** Gastos fijos anuales de la actividad (sin IVA y sin la cuota). */
  annualExpenses: MoneySchema.default(0),
});
export type RequiredRevenueInput = z.input<typeof RequiredRevenueInputSchema>;

export interface RequiredRevenueResult {
  targetNetMonthly: number;
  requiredAnnualRevenue: number;
  requiredMonthlyRevenue: number;
  requiredMonthlyRevenueWithVat: number;
  socialSecurityMonthly: number;
  irpfAnnual: number;
  /** Tarifa por hora mínima con las horas facturables indicadas. */
  breakdown: AutonomoResult;
}

export function calculateRequiredRevenue(raw: RequiredRevenueInput): CalculationResult<RequiredRevenueResult> {
  const i = RequiredRevenueInputSchema.parse(raw);
  const target = d(i.targetNetMonthly).times(12);
  const base = { ...i, annualExpenses: i.annualExpenses };
  const netFor = (rev: Dec) => computeAutonomo({ ...base, annualRevenue: rev.toNumber() }, new Trace()).values.netAnnual;
  const hi = target.times(4).plus(i.annualExpenses).plus(50000);
  const revenue = solveMonotonic(netFor, target, d(i.annualExpenses), hi).toDecimalPlaces(0, D.ROUND_UP);
  const c = computeAutonomo({ ...base, annualRevenue: revenue.toNumber() });
  const res = calculateAutonomoNetIncome({ ...base, annualRevenue: revenue.toNumber() }).result;
  c.trace.add("REQ.OBJETIVO", "Objetivo neto anual", target);
  c.trace.add("REQ.FACTURACION", "Facturación anual necesaria (sin IVA)", revenue);
  return envelope({
    calculation: "required_revenue",
    input: i,
    params: c.params,
    region: i.region,
    regime: "IRPF estimación directa simplificada + RETA",
    trace: c.trace,
    result: {
      targetNetMonthly: i.targetNetMonthly,
      requiredAnnualRevenue: eur(revenue),
      requiredMonthlyRevenue: eur(revenue.div(12)),
      requiredMonthlyRevenueWithVat: eur(revenue.div(12).times(1 + c.params.iva.general / 100)),
      socialSecurityMonthly: eur(c.values.ssMonthly),
      irpfAnnual: eur(c.values.irpfAnnual),
      breakdown: res,
    },
    sources: src("LIRPF", "RIRPF", "LGSS", "RDL_13_2022"),
    assumptions: [
      "Se resuelve numéricamente buscando la facturación cuyo neto (tras gastos, cuota e IRPF) iguala el objetivo.",
      "El IVA se muestra solo como referencia de lo que cobrarás a clientes al tipo general.",
    ],
    limitations: ["Sin deducciones autonómicas. Gastos fijos independientes del volumen de facturación."],
  });
}
