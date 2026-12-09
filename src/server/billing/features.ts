import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getPlan, PRICING_APPROVED, type PlanId } from "@/content/pricing";
import { loadEntitlements, PLAN_ORDER } from "./entitlements";

/**
 * Funciones del área privada y plan mínimo que las incluye (src/content/pricing.ts y la matriz de
 * src/content/plan-matrix.ts son lo que se anuncia en cada plan; el plan efectivo del usuario sale de
 * ./entitlements.ts). Los límites SOLO se aplican cuando el cobro está activo (PRICING_APPROVED, es decir
 * BILLING_ENABLED=true): con los cobros cerrados todo el área privada está abierta para todos.
 */
export type FeatureId = "simulaciones" | "panel" | "explicaciones" | "importador" | "informes" | "alertas" | "renta" | "decisiones" | "asistente" | "libros" | "preparacion" | "amortizaciones" | "conciliacion" | "masiva" | "tesoreria";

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
  libros: "digital",
  preparacion: "digital",
  amortizaciones: "pro",
  conciliacion: "pro",
  masiva: "pro",
  tesoreria: "pro",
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
  libros: "Los libros fiscales",
  preparacion: "La hoja de presentación del 303 y del 130",
  amortizaciones: "El cuadro de amortizaciones",
  conciliacion: "La conciliación bancaria",
  masiva: "La importación documental masiva",
  tesoreria: "La predicción de tesorería",
};

const ORDER: PlanId[] = PLAN_ORDER;

/** ¿Este plan incluye la función? Con `enforced` falso (cobros cerrados) siempre sí. */
export function planAllows(plan: PlanId, feature: FeatureId, enforced: boolean = PRICING_APPROVED): boolean {
  if (!enforced) return true;
  return ORDER.indexOf(plan) >= ORDER.indexOf(FEATURE_MIN_PLAN[feature]);
}

/** Plan efectivo del usuario: suscripción al corriente o plan concedido por excepción (solo se consulta si los límites están activos). */
export async function loadPlan(supabase: SupabaseClient, userId: string, enforced: boolean = PRICING_APPROVED): Promise<PlanId> {
  return (await loadEntitlements(supabase, userId, enforced)).plan;
}

/** Acceso a una función del usuario: `allowed` y, si no, el plan que la incluye. */
export async function featureAccess(supabase: SupabaseClient, userId: string, feature: FeatureId, enforced: boolean = PRICING_APPROVED) {
  const ent = await loadEntitlements(supabase, userId, enforced);
  const allowed = planAllows(ent.plan, feature, enforced);
  return { allowed, plan: ent.plan, limits: ent.limits, requiredPlan: getPlan(FEATURE_MIN_PLAN[feature]).name, feature };
}

/** Todas las funciones de golpe (una sola consulta), para la pantalla principal. */
export async function allFeatureAccess(supabase: SupabaseClient, userId: string, enforced: boolean = PRICING_APPROVED) {
  const plan = await loadPlan(supabase, userId, enforced);
  return Object.fromEntries((Object.keys(FEATURE_MIN_PLAN) as FeatureId[]).map((f) => [f, planAllows(plan, f, enforced)])) as Record<FeatureId, boolean>;
}
