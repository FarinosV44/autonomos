/** Tipos compartidos por todos los módulos del motor fiscal. */

export type FiscalYear = 2025 | 2026 | 2027;
export const SUPPORTED_YEARS: readonly FiscalYear[] = [2025, 2026, 2027] as const;

/**
 * Ejercicios cuyos parámetros aún no están aprobados o publicados (estado `provisional`): el motor los calcula con los
 * del ejercicio anterior y todos los resultados lo advierten. Ver `params/2027.ts`.
 */
export const PROVISIONAL_YEARS: readonly FiscalYear[] = [2027] as const;
export const isProvisionalYear = (y: number): boolean => (PROVISIONAL_YEARS as readonly number[]).includes(y);

/**
 * Comunidades con escala autonómica modelada. El resto usa la escala supletoria
 * (igual a la estatal) y el resultado lo advierte explícitamente.
 */
export type Region =
  | "madrid"
  | "cataluna"
  | "valencia"
  | "andalucia"
  | "otra";

export const REGIONS: Record<Region, string> = {
  madrid: "Comunidad de Madrid",
  cataluna: "Cataluña",
  valencia: "Comunitat Valenciana",
  andalucia: "Andalucía",
  otra: "Otra comunidad (escala supletoria)",
};

/** Estado de verificación de un parámetro o regla. */
export type VerificationStatus =
  /** Contrastado con la fuente oficial citada. */
  | "verified"
  /** Valor tomado de la fuente pero sin contraste final por un segundo revisor. */
  | "pending_verification"
  /** Valor provisional: la norma del ejercicio no se ha localizado o no está publicada. */
  | "provisional";

/** Revisión profesional del criterio (distinta de la verificación del dato). */
export type ReviewStatus = "pending_professional_review" | "professionally_reviewed";

export interface LegalSource {
  id: string;
  title: string;
  url: string;
  /** Artículo o apartado concreto. */
  reference?: string;
}

export interface TraceStep {
  /** Identificador de regla (ver rules.ts). */
  ruleId: string;
  label: string;
  /** Importe con dos decimales, porcentaje o valor descriptivo. */
  value: number | string;
  unit?: "EUR" | "%" | "EUR/mes" | "meses" | "texto";
  /** Detalle opcional para explicar la fórmula aplicada. */
  detail?: string;
}

/**
 * Sobre de resultado común a TODOS los cálculos. Es lo que reciben la web,
 * la API REST y el servidor MCP: el mismo objeto, sin reinterpretaciones.
 */
export interface CalculationResult<R> {
  calculationId: string;
  calculation: string;
  engineVersion: string;
  rulesetVersion: string;
  fiscalYear: FiscalYear;
  region?: Region;
  regime?: string;
  currency: "EUR";
  result: R;
  breakdown: TraceStep[];
  sources: LegalSource[];
  assumptions: string[];
  limitations: string[];
  warnings: string[];
  parameterStatus: VerificationStatus;
  reviewStatus: ReviewStatus;
  normativeUpdatedAt: string;
  isEstimate: true;
}
