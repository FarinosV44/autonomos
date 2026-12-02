import { PLANS, type PlanId } from "@/content/pricing";

export type Interval = "monthly" | "yearly";

/** Sufijo del Price de fundador en Stripe: `digital_monthly` → `digital_monthly_founder` (scripts/stripe-setup.mjs). */
export const FOUNDER_SUFFIX = "_founder";

export function isFounderLookupKey(lookupKey: string | null | undefined): boolean {
  return Boolean(lookupKey && lookupKey.endsWith(FOUNDER_SUFFIX));
}

const baseKey = (lookupKey: string) => (isFounderLookupKey(lookupKey) ? lookupKey.slice(0, -FOUNDER_SUFFIX.length) : lookupKey);

/** lookup_key de Stripe → plan (el Price de fundador cuenta como el de su plan). Fuente única: src/content/pricing.ts. */
export function planFromLookupKey(lookupKey: string | null | undefined): PlanId | null {
  if (!lookupKey) return null;
  const key = baseKey(lookupKey);
  for (const p of PLANS) {
    if (p.stripeLookupKey && (p.stripeLookupKey.monthly === key || p.stripeLookupKey.yearly === key)) return p.id;
  }
  return null;
}

/** Lo mínimo de un Price de Stripe que hace falta para identificar el plan. */
export interface PriceLike {
  lookup_key?: string | null;
  metadata?: Record<string, string> | null;
}

const PAID_PLAN_IDS: readonly PlanId[] = ["digital", "pro", "profesional"];

/**
 * Plan de un Price de Stripe. Manda `metadata.app_plan` (la escribe scripts/stripe-setup.mjs en TODOS los Prices y no se pierde nunca);
 * la `lookup_key` es solo el respaldo para Prices antiguos sin metadatos. Motivo: al crear un Price nuevo con `transfer_lookup_key` el
 * antiguo pierde su lookup_key, y las suscripciones que siguen en él no pueden pasar a «free» por eso. null = Price no reconocido.
 */
export function planOfPrice(price: PriceLike | null | undefined): PlanId | null {
  if (!price) return null;
  const meta = price.metadata?.app_plan;
  const fromMeta = PAID_PLAN_IDS.find((id) => id === meta);
  if (fromMeta) return fromMeta;
  return planFromLookupKey(price.lookup_key);
}

/** ¿Es un Price de fundador? Por su marca (`app_founder`) o, en su defecto, por el sufijo de la lookup_key. */
export function isFounderPrice(price: PriceLike | null | undefined): boolean {
  if (!price) return false;
  return price.metadata?.app_founder === "1" || isFounderLookupKey(price.lookup_key);
}

export function lookupKeyFor(plan: PlanId, interval: Interval, opts: { founder?: boolean } = {}): string | null {
  const key = PLANS.find((p) => p.id === plan)?.stripeLookupKey?.[interval] ?? null;
  return key && opts.founder ? key + FOUNDER_SUFFIX : key;
}

/** Periodo de Stripe (`month`/`year`) ↔ el nuestro. */
export const stripeInterval = (i: Interval): "month" | "year" => (i === "monthly" ? "month" : "year");
export const ourInterval = (i: "month" | "year"): Interval => (i === "month" ? "monthly" : "yearly");

/** Rango del plan (para decidir si un cambio es subida o bajada). */
export const PLAN_RANK: Record<PlanId, number> = { free: 0, digital: 1, pro: 2, profesional: 3 };

/** Planes que se pueden contratar en línea (el de asesor se contrata tras hablar con nosotros). */
export const SELF_SERVE_PLANS: PlanId[] = ["digital", "pro"];

/** Estados de Stripe que conservamos tal cual; el resto se reduce a uno de estos. */
export function normalizeStatus(s: string): "active" | "trialing" | "past_due" | "canceled" | "incomplete" | "unpaid" {
  switch (s) {
    case "active":
    case "trialing":
    case "past_due":
    case "canceled":
    case "incomplete":
    case "unpaid":
      return s;
    case "incomplete_expired":
      return "canceled";
    case "paused":
      return "unpaid";
    default:
      return "incomplete";
  }
}

/** Plan efectivo: solo da acceso de pago si la suscripción está al corriente. */
export function effectivePlan(plan: PlanId, status: string): PlanId {
  return status === "active" || status === "trialing" ? plan : "free";
}
