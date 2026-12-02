import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { PRICING_APPROVED, type PlanId } from "@/content/pricing";
import { madridIso } from "@/lib/madrid-date";
import { DEFAULT_MONTHLY_DOCS } from "@/server/documents/config";
import { loadAddonCredits } from "./addons";
import { loadEntitlements } from "./entitlements";

/**
 * ÚNICO punto que decide cuántos documentos puede leer con IA un usuario. El límite sale de los derechos centralizados
 * (`loadEntitlements`: código ← /admin/planes/ ← excepción del usuario), clave `aiDocumentsPerMonth`.
 *
 * - Plan Gratis: ese número es una PRUEBA EN TOTAL (periodo «trial»), no por mes.
 * - Planes de pago: `aiDocumentsPerMonth` cada mes natural (hora de Madrid).
 * - Con los cobros cerrados (BILLING_ENABLED distinto de true): cupo prudente por mes (DOCUMENT_AI_DEFAULT_MONTHLY_DOCS, 20).
 */
export interface OcrAllowance {
  limit: number;
  /** "AAAA-MM" (mes natural) o "trial" (prueba gratuita, sin caducidad). */
  period: string;
  kind: "month" | "trial";
  plan: PlanId;
  /** Lecturas extra de paquetes comprados (vigentes). Se gastan cuando se agota `limit`. Ausente = no se han consultado. */
  credits?: number;
}

export function ocrAllowance(plan: PlanId, aiDocumentsPerMonth: number, now: Date = new Date(), enforced: boolean = PRICING_APPROVED): OcrAllowance {
  const month = madridIso(now).slice(0, 7);
  if (!enforced) return { limit: clamp(DEFAULT_MONTHLY_DOCS), period: month, kind: "month", plan };
  if (plan === "free") return { limit: clamp(aiDocumentsPerMonth), period: "trial", kind: "trial", plan };
  return { limit: clamp(aiDocumentsPerMonth), period: month, kind: "month", plan };
}

/** Cupo del usuario según sus derechos efectivos (ante un fallo de lectura, plan gratuito: falla cerrado). */
export async function ocrAllowanceFor(supabase: SupabaseClient, userId: string, now: Date = new Date(), enforced: boolean = PRICING_APPROVED): Promise<OcrAllowance> {
  const ent = await loadEntitlements(supabase, userId, enforced);
  const allowance = ocrAllowance(ent.plan, ent.limits.aiDocumentsPerMonth, now, enforced);
  // Con el cobro cerrado no se venden paquetes: el cupo prudente es el único.
  if (!enforced) return allowance;
  return { ...allowance, credits: (await loadAddonCredits(supabase, userId, now)).remaining };
}

/** Texto para el usuario cuando no le quedan lecturas. */
export function ocrLimitMessage(a: Pick<OcrAllowance, "kind" | "limit">): string {
  return a.kind === "trial"
    ? "Has usado los " + a.limit + " documentos de prueba del plan Gratis. Pasa a un plan de pago para seguir leyendo tickets y facturas."
    : "Has usado las " + a.limit + " lecturas de documentos de tu plan este mes. Se renuevan el mes que viene o al cambiar de plan.";
}

function clamp(n: number): number {
  return Number.isFinite(n) ? Math.max(0, Math.min(100_000, Math.floor(n))) : 0;
}
