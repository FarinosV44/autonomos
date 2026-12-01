import { EXPENSE_CATEGORY_KEYS, suggestDeductibility, type DeductibilitySuggestion } from "@cuadra/tax-engine";

/** Datos de una sugerencia del motor listos para enviarlos a un componente de cliente (solo valores simples). */
export interface SuggestionView {
  status: DeductibilitySuggestion["status"];
  /** % del IRPF (igual que irpfPercentage). */
  percentage: number | null;
  irpfPercentage: number | null;
  ivaPercentage: number | null;
  requiresIndividualConfirmation: boolean;
  amortization: boolean;
  investmentGood: boolean;
  basis: DeductibilitySuggestion["basis"];
  reason: string;
  caution: string | null;
  /** «Art. 30.2.5.ª b)…» por precepto: título corto de la norma y el artículo concreto. */
  citations: { id: string; title: string; reference: string; url: string }[];
}

export function toSuggestionView(s: DeductibilitySuggestion): SuggestionView {
  return {
    status: s.status,
    percentage: s.percentage,
    irpfPercentage: s.irpfPercentage,
    ivaPercentage: s.ivaPercentage,
    requiresIndividualConfirmation: s.requiresIndividualConfirmation,
    amortization: s.amortization,
    investmentGood: s.investmentGood,
    basis: s.basis,
    reason: s.reason,
    caution: s.caution,
    citations: s.citations.map((c) => ({ id: c.id, title: c.title, reference: c.reference ?? "", url: c.url })),
  };
}

/** Sugerencia del motor para cada categoría conocida, con la vivienda afecta del perfil. Solo en servidor. */
export function suggestionsByCategory(homeOfficePercent: number | null | undefined): Record<string, SuggestionView> {
  return Object.fromEntries(
    EXPENSE_CATEGORY_KEYS.map((c) => [c, toSuggestionView(suggestDeductibility({ category: c, ...(homeOfficePercent != null && Number(homeOfficePercent) > 0 ? { homeOfficePercent: Number(homeOfficePercent) } : {}) }))]),
  );
}

export const BASIS_LABEL: Record<NonNullable<DeductibilitySuggestion["basis"]>, string> = {
  norma: "Lo fija la norma",
  presuncion: "Presunción legal",
  criterio: "Criterio prudente, no es regla legal",
};
