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
