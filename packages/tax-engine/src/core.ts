import { D, d, type Dec, type Num, ZERO, clampZero, pct } from "./money";
import type { Bracket, TaxParameters } from "./params/types";
import {
  isProvisionalYear,
  type CalculationResult,
  type FiscalYear,
  type LegalSource,
  type Region,
  type ReviewStatus,
  type TraceStep,
} from "./types";

export const ENGINE_VERSION = "0.15.1";

/** Aplica una escala progresiva a una base. */
export function applyScale(base: Num, scale: Bracket[]): Dec {
  const b = clampZero(base);
  let total: Dec = ZERO;
  for (let i = 0; i < scale.length; i++) {
    const from = d(scale[i].from);
    const to = i + 1 < scale.length ? d(scale[i + 1].from) : null;
    if (b.lte(from)) break;
    const upper = to && b.gt(to) ? to : b;
    total = total.plus(upper.minus(from).times(pct(scale[i].rate)));
  }
  return total;
}

/** Tipo marginal (%) aplicable a una base dentro de una escala. */
export function marginalRate(base: Num, scale: Bracket[]): number {
  const b = d(base);
  let rate = scale[0].rate;
  for (const br of scale) if (b.gt(br.from)) rate = br.rate;
  return rate;
}

/**
 * Hash FNV-1a de 64 bits sobre JSON canónico: identificador de cálculo
 * determinista e idéntico en navegador, API y MCP para iguales entradas y versión.
 */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value ?? null);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
}

export function fnv1a64(input: string): string {
  let h = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  const mask = 0xffffffffffffffffn;
  for (let i = 0; i < input.length; i++) {
    h ^= BigInt(input.charCodeAt(i));
    h = (h * prime) & mask;
  }
  return h.toString(16).padStart(16, "0");
}

/** Acumulador de pasos del cálculo: cada cifra mostrada sabe de dónde sale. */
export class Trace {
  readonly steps: TraceStep[] = [];
  add(ruleId: string, label: string, value: Dec | number | string, unit: TraceStep["unit"] = "EUR", detail?: string) {
    const v = value instanceof D ? value.toDecimalPlaces(2, D.ROUND_HALF_UP).toNumber() : value;
    this.steps.push({ ruleId, label, value: v, unit, ...(detail ? { detail } : {}) });
    return value;
  }
  merge(prefix: string, steps: TraceStep[]) {
    for (const s of steps) this.steps.push({ ...s, label: `${prefix}: ${s.label}` });
  }
}

export interface EnvelopeInput<R> {
  calculation: string;
  input: unknown;
  params: TaxParameters;
  region?: Region;
  regime?: string;
  result: R;
  trace: Trace;
  sources: LegalSource[];
  assumptions?: string[];
  limitations?: string[];
  warnings?: string[];
  reviewStatus?: ReviewStatus;
  /**
   * El cálculo solo usa parámetros VERIFICADOS aunque el conjunto del ejercicio sea provisional (p. ej. el Impuesto sobre Sociedades
   * de 2027, fijado por la DT 44.ª de la Ley 27/2014): no lleva el aviso de «parámetros pendientes» y su estado es «verified».
   */
  verifiedScope?: boolean;
}

export function rulesetVersion(params: TaxParameters): string {
  return `${params.year}@${params.version}`;
}

export function envelope<R>(e: EnvelopeInput<R>): CalculationResult<R> {
  const warnings = [...(e.warnings ?? [])];
  const status = e.verifiedScope ? "verified" : e.params.status;
  if (status !== "verified") {
    warnings.push(
      status === "provisional"
        ? isProvisionalYear(e.params.year)
          ? `Parámetros de ${e.params.year} pendientes de publicación: este cálculo es provisional y usa los parámetros vigentes de ${e.params.year - 1} (cuota de autónomos, SMI y otros valores del año aún no aprobados).`
          : `Parámetros del ejercicio ${e.params.year} provisionales: algunos valores aún no se han contrastado con la norma publicada.`
        : `Parámetros del ejercicio ${e.params.year} pendientes de verificación final.`,
    );
  }
  if (e.region === "otra") {
    warnings.push(
      "Tu comunidad no tiene escala autonómica propia modelada todavía: se usa una escala supletoria igual a la estatal. El resultado puede variar.",
    );
  }
  const id = fnv1a64(
    canonicalJson({ c: e.calculation, i: e.input, r: rulesetVersion(e.params), v: ENGINE_VERSION }),
  );
  const seen = new Set<string>();
  const sources = e.sources.filter((s) => (seen.has(s.id) ? false : (seen.add(s.id), true)));
  return {
    calculationId: `calc_${id}`,
    calculation: e.calculation,
    engineVersion: ENGINE_VERSION,
    rulesetVersion: rulesetVersion(e.params),
    fiscalYear: e.params.year as FiscalYear,
    ...(e.region ? { region: e.region } : {}),
    ...(e.regime ? { regime: e.regime } : {}),
    currency: "EUR",
    result: e.result,
    breakdown: e.trace.steps,
    sources,
    assumptions: e.assumptions ?? [],
    limitations: e.limitations ?? [],
    warnings,
    parameterStatus: status,
    reviewStatus: e.reviewStatus ?? "pending_professional_review",
    normativeUpdatedAt: e.params.updatedAt,
    isEstimate: true,
  };
}

/** Bisección monótona sobre decimales (para "¿cuánto debo facturar?"). */
export function solveMonotonic(
  f: (x: Dec) => Dec,
  target: Dec,
  lo: Dec,
  hi: Dec,
  tolerance: Dec = new D("0.005"),
  maxIter = 200,
): Dec {
  let a = lo;
  let b = hi;
  for (let i = 0; i < maxIter; i++) {
    const mid = a.plus(b).div(2);
    const v = f(mid);
    if (v.minus(target).abs().lte(tolerance)) return mid;
    if (v.lt(target)) a = mid;
    else b = mid;
  }
  return a.plus(b).div(2);
}
