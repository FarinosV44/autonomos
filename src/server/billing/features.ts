import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getPlan, PRICING_APPROVED, type PlanId } from "@/content/pricing";
import { effectivePlan } from "./plans";

/**
 * Funciones del área privada y plan mínimo que las incluye (src/content/pricing.ts es la fuente de lo que se
 * anuncia en cada plan). Los límites SOLO se aplican cuando el cobro está activo (PRICING_APPROVED, es decir
 * BILLING_ENABLED=true): con los cobros cerrados todo el área privada está abierta para todos.
 */
export type FeatureId = "simulaciones" | "panel" | "explicaciones" | "importador" | "informes" | "alertas" | "renta" | "decisiones" | "asistente";

export const FEATURE_MIN_PLAN: Record<FeatureId, PlanId> = {
  simulaciones: "free",
  panel: "digital",
  explicaciones: "digital",
  importador: "digital",
  informes: "pro",
  alertas: "pro",
  renta: "digital",
  decisiones: "pro",
  asistente: "free",
};

export const FEATURE_NAME: Record<FeatureId, string> = {
  simulaciones: "Guardar simulaciones",
  panel: "El panel «Tu dinero frente a Hacienda»",
  explicaciones: "«¿Por qué esta cifra?»",
  importador: "El importador de facturas",
  informes: "Los informes",
  alertas: "Los avisos de plazos",
  renta: "«Tu renta de autónomo»",
  decisiones: "El asistente de decisiones 2027 con tus datos",
  asistente: "El asistente fiscal",
};

const ORDER: PlanId[] = ["free", "digital", "pro", "profesional"];

/** ¿Este plan incluye la función? Con `enforced` falso (cobros cerrados) siempre sí. */
export function planAllows(plan: PlanId, feature: FeatureId, enforced: boolean = PRICING_APPROVED): boolean {
  if (!enforced) return true;
  return ORDER.indexOf(plan) >= ORDER.indexOf(FEATURE_MIN_PLAN[feature]);
}

/** Plan efectivo del usuario (solo se consulta si los límites están activos). */
export async function loadPlan(supabase: SupabaseClient, userId: string, enforced: boolean = PRICING_APPROVED): Promise<PlanId> {
  if (!enforced) return "profesional";
  const { data, error } = await supabase.from("subscriptions").select("plan,status").eq("user_id", userId).maybeSingle<{ plan: PlanId; status: string }>();
  // Ante un fallo se aplica el plan gratuito (falla cerrado respecto a lo de pago).
  if (error || !data) return "free";
  return effectivePlan(data.plan, data.status);
}

/** Acceso a una función del usuario: `allowed` y, si no, el plan que la incluye. */
export async function featureAccess(supabase: SupabaseClient, userId: string, feature: FeatureId, enforced: boolean = PRICING_APPROVED) {
  const plan = await loadPlan(supabase, userId, enforced);
  const allowed = planAllows(plan, feature, enforced);
  return { allowed, plan, requiredPlan: getPlan(FEATURE_MIN_PLAN[feature]).name, feature };
}

/** Todas las funciones de golpe (una sola consulta), para la pantalla principal. */
export async function allFeatureAccess(supabase: SupabaseClient, userId: string, enforced: boolean = PRICING_APPROVED) {
  const plan = await loadPlan(supabase, userId, enforced);
  return Object.fromEntries((Object.keys(FEATURE_MIN_PLAN) as FeatureId[]).map((f) => [f, planAllows(plan, f, enforced)])) as Record<FeatureId, boolean>;
}
