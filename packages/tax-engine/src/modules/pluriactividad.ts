import { z } from "zod";
import { Trace, envelope } from "../core";
import { d, eur } from "../money";
import { getParams } from "../params";
import { FiscalYearSchema } from "../schemas";
import { src } from "../sources";
import type { CalculationResult, FiscalYear } from "../types";

/**
 * Reintegro de cuotas en pluriactividad (art. 313 LGSS y art. 48 del Reglamento general sobre cotización):
 * 50 % del exceso de las cotizaciones por contingencias comunes (RETA + Régimen General, empresa y trabajador)
 * sobre la cuantía anual, con el tope del 50 % de las cuotas por contingencias comunes ingresadas en el RETA.
 */
export const PluriactividadRefundInputSchema = z.object({
  fiscalYear: FiscalYearSchema,
  /** Cuotas por contingencias comunes ingresadas en el RETA en el año (€). */
  retaCommonContributions: z.number().min(0).max(1_000_000),
  /** Cotizaciones por contingencias comunes del Régimen General en el año, parte de la empresa más la del trabajador (€). */
  generalRegimeCommonContributions: z.number().min(0).max(1_000_000),
});
export type PluriactividadRefundInput = z.input<typeof PluriactividadRefundInputSchema>;

export interface PluriactividadRefundResult {
  totalCommonContributions: number;
  threshold: number;
  excess: number;
  halfExcess: number;
  cap: number;
  refund: number;
  capApplied: boolean;
}

/** Cuantía anual del ejercicio, o null si no está cargada en los parámetros. */
export function pluriactividadRefundThreshold(fiscalYear: number): number | null {
  return getParams(fiscalYear as FiscalYear).reta.pluriactividadRefundThreshold;
}

export function calculatePluriactividadRefund(raw: PluriactividadRefundInput): CalculationResult<PluriactividadRefundResult> {
  const i = PluriactividadRefundInputSchema.parse(raw);
  const p = getParams(i.fiscalYear);
  const threshold = p.reta.pluriactividadRefundThreshold;
  if (threshold === null) throw new Error(`La cuantía del reintegro en pluriactividad de ${i.fiscalYear} no está cargada en el motor.`);
  const trace = new Trace();
  const reta = d(i.retaCommonContributions);
  const total = reta.plus(i.generalRegimeCommonContributions);
  trace.add("PLURI.TOTAL", "Cotizaciones por contingencias comunes (RETA + Régimen General)", total);
  trace.add("PLURI.UMBRAL", `Cuantía del ejercicio ${i.fiscalYear}`, d(threshold));
  const excess = total.minus(threshold).isNegative() ? d(0) : total.minus(threshold);
  trace.add("PLURI.EXCESO", "Exceso sobre la cuantía", excess);
  const halfExcess = excess.div(2).toDecimalPlaces(2);
  const cap = reta.div(2).toDecimalPlaces(2);
  const capApplied = halfExcess.gt(cap);
  const refund = capApplied ? cap : halfExcess;
  trace.add("PLURI.REINTEGRO", capApplied ? "Reintegro: tope del 50 % de las cuotas del RETA" : "Reintegro: 50 % del exceso", refund);
  return envelope({
    calculation: "pluriactividad_reintegro",
    input: i,
    params: p,
    regime: "RETA — pluriactividad",
    trace,
    result: {
      totalCommonContributions: eur(total),
      threshold,
      excess: eur(excess),
      halfExcess: eur(halfExcess),
      cap: eur(cap),
      refund: eur(refund),
      capApplied,
    },
    sources: src("LGSS", "RGC_2064_1995", "ORDEN_PJC_297_2026"),
    assumptions: ["Solo se computan las cotizaciones por contingencias comunes del año, tal como las indica la persona."],
    limitations: ["El reintegro lo calcula y abona de oficio la Tesorería General de la Seguridad Social tras la regularización anual; esta cifra es una estimación."],
  });
}
