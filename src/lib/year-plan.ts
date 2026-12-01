import type { FiscalYear, ObligationsProfile, Region } from "@cuadra/tax-engine";
import { findEpigrafe } from "@/content/iae-epigrafes";

/** Campos del perfil que alimentan «Tu año fiscal» (subconjunto de `ProfileRow`; sin servidor ni Supabase). */
export interface YearPlanProfile {
  region: Region | null;
  entity_type: string;
  irpf_regime: string | null;
  has_employees: boolean;
  rents_premises: boolean;
  intra_eu: boolean;
  activity_start_date?: string | null;
  flat_rate_until?: string | null;
  iae_code?: string | null;
  vat_regime?: string | null;
  estimation_mode?: string | null;
  bills_companies?: boolean | null;
  expected_net_monthly?: number | string | null;
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const VAT = ["general", "recargo_equivalencia", "exento", "criterio_caja"] as const;
const EST = ["directa_simplificada", "directa_normal", "modulos"] as const;

/**
 * Perfil → entrada del motor. Única traducción entre las columnas de `profiles` y `obligationsForProfile`: lo que
 * falta o no es válido cae en el valor más habitual (régimen general, directa simplificada), nunca falla.
 */
export function profileToObligations(p: YearPlanProfile, year: FiscalYear, todayIso: string): ObligationsProfile {
  const estimation = (EST as readonly string[]).includes(p.estimation_mode ?? "") ? (p.estimation_mode as (typeof EST)[number]) : p.irpf_regime === "modulos" ? "modulos" : "directa_simplificada";
  const expected = p.expected_net_monthly == null || p.expected_net_monthly === "" ? undefined : Number(p.expected_net_monthly);
  return {
    fiscalYear: year,
    region: p.region ?? "otra",
    entity: p.entity_type === "sociedad" ? "sociedad" : "autonomo",
    activityKind: findEpigrafe(p.iae_code)?.kind,
    activityStartDate: p.activity_start_date && ISO.test(p.activity_start_date) ? p.activity_start_date : undefined,
    invoicesToCompanies: Boolean(p.bills_companies),
    withholdingOver70: p.irpf_regime === "exento_130",
    rentsPremises: p.rents_premises,
    hasEmployees: p.has_employees,
    intraEu: p.intra_eu,
    vatRegime: (VAT as readonly string[]).includes(p.vat_regime ?? "") ? (p.vat_regime as (typeof VAT)[number]) : "general",
    estimation,
    flatRate: Boolean(p.flat_rate_until) && (p.flat_rate_until as string) >= todayIso,
    expectedNetMonthly: expected !== undefined && Number.isFinite(expected) && expected >= 0 && expected <= 1_000_000 ? expected : undefined,
  };
}
