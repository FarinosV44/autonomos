import { z } from "zod";
import { Trace, envelope } from "../core";
import { type Dec, d, eur, pct } from "../money";
import { getParams } from "../params";
import type { RetaBracket, TaxParameters } from "../params/types";
import { FiscalYearSchema } from "../schemas";
import { src } from "../sources";
import type { CalculationResult } from "../types";

export const RetaInputSchema = z.object({
  fiscalYear: FiscalYearSchema,
  /**
   * Rendimiento neto anual previsto ANTES de restar la propia cuota de autónomos
   * (ingresos - gastos de la actividad sin la cuota). Art. 308 LGSS.
   */
  annualNetIncomeBeforeSocialSecurity: z.number().min(-10_000_000).max(100_000_000),
  /** Autónomo societario o familiar colaborador: deducción genérica del 3 % y base mínima específica. */
  corporate: z.boolean().default(false),
  /** Primer año con tarifa plana (80 €/mes). */
  flatRate: z.boolean().default(false),
  /** Elegir la base máxima del tramo en lugar de la mínima. */
  useMaxBase: z.boolean().default(false),
});
export type RetaInput = z.input<typeof RetaInputSchema>;

export interface RetaResult {
  monthlyComputableIncome: number;
  bracket: number;
  bracketFrom: number;
  bracketTo: number | null;
  contributionBase: number;
  rate: number;
  monthlyFee: number;
  annualFee: number;
  flatRateApplied: boolean;
  rateBreakdown: Array<{ concept: string; rate: number; monthly: number }>;
}

export function findRetaBracket(p: TaxParameters, monthly: Dec): { index: number; bracket: RetaBracket } {
  const idx = p.reta.brackets.findIndex((b) => b.to === null || monthly.lte(b.to));
  const index = idx === -1 ? p.reta.brackets.length - 1 : idx;
  return { index, bracket: p.reta.brackets[index] };
}

export function computeReta(raw: RetaInput, trace = new Trace()) {
  const i = RetaInputSchema.parse(raw);
  const p = getParams(i.fiscalYear);
  const genericRate = i.corporate ? p.reta.genericExpensesRateCorporate : p.reta.genericExpensesRate;
  const annual = d(i.annualNetIncomeBeforeSocialSecurity);
  trace.add("RETA.RENDIMIENTO", "Rendimiento neto anual (sin la cuota)", annual);
  const afterGeneric = annual.times(d(1).minus(pct(genericRate)));
  trace.add("RETA.GASTOS_GENERICOS", `Deducción por gastos genéricos (${genericRate} %)`, annual.minus(afterGeneric).neg());
  const monthly = afterGeneric.div(12);
  trace.add("RETA.MENSUAL", "Rendimiento mensual computable", monthly, "EUR/mes");
  const { index, bracket } = findRetaBracket(p, monthly);
  let base = d(i.useMaxBase ? bracket.baseMax : bracket.baseMin);
  if (i.corporate && base.lt(p.reta.corporateMinBase)) base = d(p.reta.corporateMinBase);
  trace.add("RETA.TRAMO", `Tramo ${index + 1} de la tabla de cotización`, `${bracket.from}–${bracket.to ?? "∞"} €/mes`, "texto");
  trace.add("RETA.BASE", "Base de cotización", base, "EUR/mes");
  // Redondeo al céntimo una sola vez: todos los cálculos usan la cuota que realmente se carga.
  const fullFee = base.times(pct(p.reta.totalRate)).toDecimalPlaces(2);
  let monthlyFee = fullFee;
  const flatRateApplied = i.flatRate && !i.corporate;
  if (flatRateApplied) {
    monthlyFee = d(p.reta.flatRateMonthly);
    trace.add("RETA.TARIFA_PLANA", "Tarifa plana (primeros 12 meses)", monthlyFee, "EUR/mes");
  } else {
    trace.add("RETA.CUOTA", `Cuota mensual (${p.reta.totalRate} % sobre la base)`, monthlyFee, "EUR/mes");
  }
  return { input: i, params: p, trace, values: { monthly, index, bracket, base, monthlyFee, fullFee, flatRateApplied } };
}

export function calculateReta(raw: RetaInput): CalculationResult<RetaResult> {
  const c = computeReta(raw);
  const v = c.values;
  const p = c.params;
  return envelope({
    calculation: "reta",
    input: c.input,
    params: p,
    regime: c.input.corporate ? "RETA — autónomo societario" : "RETA — cotización por ingresos reales",
    trace: c.trace,
    result: {
      monthlyComputableIncome: eur(v.monthly),
      bracket: v.index + 1,
      bracketFrom: v.bracket.from,
      bracketTo: v.bracket.to,
      contributionBase: eur(v.base),
      rate: p.reta.totalRate,
      monthlyFee: eur(v.monthlyFee),
      annualFee: eur(v.monthlyFee.times(12)),
      flatRateApplied: v.flatRateApplied,
      rateBreakdown: Object.entries(p.reta.rateBreakdown).map(([concept, rate]) => ({
        concept,
        rate,
        monthly: v.flatRateApplied ? 0 : eur(v.base.times(pct(rate))),
      })),
    },
    sources: src("LGSS", "RDL_13_2022", "SS_AUTONOMOS"),
    assumptions: [
      "Se cotiza por la base mínima del tramo salvo que se indique lo contrario.",
      "El rendimiento se reparte uniformemente entre los 12 meses.",
    ],
    limitations: [
      "La cuota definitiva se regulariza al año siguiente con los rendimientos comunicados por la AEAT.",
      "No incluye bonificaciones autonómicas, pluriactividad, cuidado de menores ni otras reducciones específicas.",
    ],
    warnings: v.flatRateApplied
      ? ["La tarifa plana exige no haber estado de alta en los 2 años anteriores (3 si ya la disfrutaste). Revisa los requisitos."]
      : [],
  });
}
