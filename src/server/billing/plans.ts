import { PLANS, type PlanId } from "@/content/pricing";

export type Interval = "monthly" | "yearly";

/** lookup_key de Stripe → plan. Fuente única: src/content/pricing.ts. */
export function planFromLookupKey(lookupKey: string | null | undefined): PlanId | null {
  if (!lookupKey) return null;
  for (const p of PLANS) {
    if (p.stripeLookupKey && (p.stripeLookupKey.monthly === lookupKey || p.stripeLookupKey.yearly === lookupKey)) return p.id;
  }
  return null;
}

export function lookupKeyFor(plan: PlanId, interval: Interval): string | null {
  return PLANS.find((p) => p.id === plan)?.stripeLookupKey?.[interval] ?? null;
}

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
