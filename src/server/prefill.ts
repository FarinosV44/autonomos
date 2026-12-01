import "server-only";
import { getParams } from "@cuadra/tax-engine";
import { defaultDecisionValues } from "@/content/decisiones-2027";
import { type ProfileRow, summarize } from "./account";

type Summary = ReturnType<typeof summarize>;

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Edad a final del ejercicio a partir del año de nacimiento (40 si no consta), acotada a lo que admite el motor. */
export function ageFor(profile: Pick<ProfileRow, "birth_year">, year: number): number {
  return profile.birth_year ? Math.min(120, Math.max(16, year - profile.birth_year)) : 40;
}

/** ¿Hay facturas confirmadas del ejercicio? Sin ellas los formularios muestran valores de ejemplo, no cifras del usuario. */
export const hasLedgerData = (s: Summary): boolean => s.incomeYtd > 0 || s.expensesYtd > 0;

/**
 * Valores iniciales de «Tu renta de autónomo» a partir del libro de facturas confirmadas. Solo cifras que el libro
 * conoce: las cuotas de autónomos, la nómina y las deducciones las introduce la persona (se avisa en pantalla).
 * Los pagos del 130 son los que salen de las mismas facturas, trimestre a trimestre, hasta el trimestre en curso.
 */
export function rentaInitialValues(profile: ProfileRow, s: Summary): Record<string, unknown> {
  const paid130 = [...s.m130ByQuarter.values()].reduce((a, r) => a + r.result.amountToPay, 0);
  return {
    annualRevenue: round2(s.incomeYtd),
    annualExpenses: round2(s.expensesYtd),
    activityWithholdings: round2(s.quarterly.reduce((a, q) => a + q.withholdingCents, 0) / 100),
    modelo130Paid: round2(paid130),
    simplifiedDirectEstimation: profile.estimation_mode ? profile.estimation_mode === "directa_simplificada" : profile.irpf_regime !== "modulos",
    age: ageFor(profile, s.year),
    descendantsAges: profile.descendants_ages ?? [],
  };
}

/** Valores iniciales del asistente de decisiones 2027 a partir del ejercicio 2026 del libro de facturas. */
export function decisionsInitialValues(profile: ProfileRow, s: Summary): Record<string, unknown> {
  const vatOut = s.quarterly.reduce((a, q) => a + q.vatOutCents, 0) / 100;
  const vatIn = s.quarterly.reduce((a, q) => a + q.vatInCents, 0) / 100;
  const withheld = s.quarterly.reduce((a, q) => a + q.withholdingCents, 0) / 100;
  const hasInvoices = hasLedgerData(s);
  const start = profile.activity_start_date ?? null;
  const startYear = start && /^\d{4}-\d{2}-\d{2}$/.test(start) ? Number(start.slice(0, 4)) : null;
  const vatRegime = (profile as unknown as { vat_regime?: string | null }).vat_regime;
  const year = s.year;
  // Profesional nuevo: año de alta y dos siguientes (art. 95.1 RIRPF), con el tipo que fija el motor.
  const newProfessional = startYear !== null && startYear >= year - 2 && startYear <= year;
  const irpf = getParams(year).irpf;
  const whRate = newProfessional ? irpf.professionalWithholdingNewRate : irpf.professionalWithholdingRate;
  // Parte de la facturación con retención: retenciones reales ÷ (ingresos × tipo de retención), entre 0 y 100.
  const share = s.incomeYtd > 0 ? Math.min(100, Math.round((withheld / (s.incomeYtd * (whRate / 100))) * 100)) : 0;
  const base = defaultDecisionValues();
  return {
    ...base,
    ...(hasInvoices ? { annualRevenue: round2(s.incomeYtd), annualExpenses: round2(s.expensesYtd) } : {}),
    region: profile.region ?? "otra",
    age: ageFor(profile, year),
    descendantsAges: profile.descendants_ages ?? [],
    irpfRegime: profile.irpf_regime === "modulos" ? "modulos" : "directa_simplificada",
    vatRegime: vatRegime === "recargo_equivalencia" ? "recargo_equivalencia" : vatRegime === "criterio_caja" ? "caja" : vatRegime === "exento" ? "exento" : "general",
    startsIn2027: startYear !== null && startYear >= 2027,
    activityMonthsInReferenceYear: startYear === 2026 && start ? Math.max(1, 13 - Number(start.slice(5, 7))) : 12,
    withholdingShare: share,
    newProfessional,
    professional: share > 0 ? true : base.professional,
    ...(hasInvoices ? { vatKnown: true, vatCollected: round2(vatOut), vatDeductible: round2(vatIn) } : {}),
  };
}
