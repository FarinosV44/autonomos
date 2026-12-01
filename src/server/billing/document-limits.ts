import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getPlan, PRICING_APPROVED, type PlanId } from "@/content/pricing";
import { madridIso } from "@/lib/madrid-date";
import { DEFAULT_MONTHLY_DOCS } from "@/server/documents/config";
import { loadPlan } from "./features";

/**
 * ÚNICO punto que decide cuántos documentos puede leer con IA un usuario. Otra unidad centraliza los derechos de cada
 * plan: cuando exista, basta con cambiar esta función. Fuente actual: `limits.ocrDocsPerMonth` de src/content/pricing.ts.
 *
 * - Plan Gratis: 3 documentos de prueba EN TOTAL (no por mes; `ocrDocsPerMonth` es 0 en el plan).
 * - Planes de pago: `ocrDocsPerMonth` cada mes natural (hora de Madrid).
 * - Con los cobros cerrados (BILLING_ENABLED distinto de true): cupo prudente por mes (DOCUMENT_AI_DEFAULT_MONTHLY_DOCS, 20).
 * Solo cuentan las lecturas que terminan bien (el cupo se reserva antes de llamar al modelo y se devuelve si falla).
 */
export const FREE_TRIAL_DOCS = 3;

export interface OcrAllowance {
  limit: number;
  /** "AAAA-MM" (mes natural) o "trial" (prueba gratuita, sin caducidad). */
  period: string;
  kind: "month" | "trial";
}

export function ocrAllowance(plan: PlanId, now: Date = new Date(), enforced: boolean = PRICING_APPROVED): OcrAllowance {
  const month = madridIso(now).slice(0, 7);
  if (!enforced) return { limit: clamp(DEFAULT_MONTHLY_DOCS), period: month, kind: "month" };
  if (plan === "free") return { limit: FREE_TRIAL_DOCS, period: "trial", kind: "trial" };
  return { limit: clamp(getPlan(plan).limits.ocrDocsPerMonth), period: month, kind: "month" };
}

/** Cupo del usuario según su plan efectivo (consulta la suscripción; ante un fallo, plan gratuito). */
export async function ocrAllowanceFor(supabase: SupabaseClient, userId: string, now: Date = new Date(), enforced: boolean = PRICING_APPROVED): Promise<OcrAllowance> {
  return ocrAllowance(await loadPlan(supabase, userId, enforced), now, enforced);
}

function clamp(n: number): number {
  return Number.isFinite(n) ? Math.max(0, Math.min(100_000, Math.floor(n))) : 0;
}
