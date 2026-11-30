/**
 * La Palma (disposición adicional 57.ª de la Ley del IRPF, en la redacción del RDL 13/2025 para 2025 y del RDL 23/2026 para 2026).
 *
 * La DA extiende a la isla la deducción del art. 68.4.1.º y las referencias a Ceuta y Melilla del art. 101 de la Ley y de su desarrollo
 * reglamentario, pero su apartado 2 la limita, en el ejercicio, a:
 *  - el tipo de retención e ingreso a cuenta de los rendimientos satisfechos desde la entrada en vigor del real decreto-ley, y
 *  - el tipo del pago fraccionado cuyo plazo de presentación no había empezado en esa fecha.
 * Las fechas y el primer trimestre salen de los parámetros del ejercicio (`laPalma`).
 */
import type { TaxParameters } from "../params/types";
import type { FiscalYear } from "../types";

type Quarter = 1 | 2 | 3 | 4;

/** ¿Alcanza la reducción de La Palma al pago fraccionado (modelos 130 y 131) de este trimestre? */
export function laPalmaPaymentApplies(p: TaxParameters, quarter: Quarter): boolean {
  return quarter >= p.laPalma.fromQuarter;
}

/**
 * Posición de un trimestre respecto a la entrada en vigor del real decreto-ley, para retenciones (modelos 111 y 115):
 *  - `before`: todo el trimestre es anterior; no se aplica la reducción;
 *  - `partial`: el trimestre contiene la fecha; solo los rendimientos satisfechos desde ella llevan el tipo reducido;
 *  - `full`: el trimestre empieza en la fecha o después; todo el trimestre lleva el tipo reducido.
 */
export type LaPalmaWithholdingPeriod = "before" | "partial" | "full";

const QUARTER_BOUNDS: Record<Quarter, [string, string]> = {
  1: ["01-01", "03-31"],
  2: ["04-01", "06-30"],
  3: ["07-01", "09-30"],
  4: ["10-01", "12-31"],
};

export function laPalmaWithholdingPeriod(p: TaxParameters, fiscalYear: FiscalYear, quarter: Quarter): LaPalmaWithholdingPeriod {
  const [from, to] = QUARTER_BOUNDS[quarter];
  const start = `${fiscalYear}-${from}`;
  const end = `${fiscalYear}-${to}`;
  const entry = p.laPalma.entryInForce;
  if (end < entry) return "before";
  if (start >= entry) return "full";
  return "partial";
}

/** Fecha de entrada en vigor en formato «27/11/2025» para los textos. */
export function laPalmaEntryLabel(p: TaxParameters): string {
  const [y, m, day] = p.laPalma.entryInForce.split("-");
  return `${day}/${m}/${y}`;
}
