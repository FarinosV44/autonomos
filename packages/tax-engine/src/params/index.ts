import type { FiscalYear } from "../types";
import { PARAMS_2025 } from "./2025";
import { PARAMS_2026 } from "./2026";
import { PARAMS_2027 } from "./2027";
import type { TaxParameters } from "./types";

export type { TaxParameters, Bracket, RetaBracket } from "./types";

const REGISTRY: Record<FiscalYear, TaxParameters> = {
  2025: PARAMS_2025,
  2026: PARAMS_2026,
  2027: PARAMS_2027,
};

export function getParams(year: FiscalYear): TaxParameters {
  const p = REGISTRY[year];
  if (!p) throw new Error(`Ejercicio ${year} no soportado por el motor fiscal`);
  return p;
}

export function listParamSets(): TaxParameters[] {
  return Object.values(REGISTRY);
}
