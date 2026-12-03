import { cache as requestCache } from "react";
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { getPlan, LIMIT_KEYS, PLANS, PRICING_APPROVED, type Plan, type PlanId, type PlanLimits } from "@/content/pricing";
import { createServiceClient } from "@/lib/supabase/server";

/**
 * DERECHOS (entitlements) de cada usuario: UNA sola cuenta de qué plan tiene y qué límites le tocan, que usan la página de
 * precios, la matriz, el checkout, «Plan y suscripción» y la autorización del servidor (features.ts, limits.ts).
 *
 *   valores del código (src/content/pricing.ts)
 *     ← plan_config  (precio mostrado y límites del plan, editables en /admin/planes/)
 *     ← user_plan_overrides  (excepciones de un usuario: plan concedido, límites propios, fundador)
 *
 * Nada de esto cambia un cobro: Stripe cobra lo que dice su Price (scripts/stripe-setup.mjs). Los límites solo se
 * aplican con los cobros abiertos (PRICING_APPROVED); con ellos cerrados todo el área privada está abierta.
 */
export const PLAN_ORDER: PlanId[] = ["free", "digital", "pro", "profesional"];
const PlanIdSchema = z.enum(["free", "digital", "pro", "profesional"]);

const cap = (max: number) => z.number().int().min(0).max(max);
/** Límites parciales tal como se guardan en JSON (null = sin límite, solo donde el tipo lo admite). */
export const PartialLimitsSchema = z
  .object({
    aiDocumentsPerMonth: cap(10_000_000),
    assistantMessagesPerMonth: cap(10_000_000),
    mcpCallsPerDay: cap(10_000_000),
    storageMb: cap(10_000_000),
    savedSimulations: cap(10_000_000).nullable(),
    manualOperationsPerMonth: cap(10_000_000).nullable(),
    mcpPrivate: z.boolean(),
  })
  .partial()
  .strict();
export type PartialLimits = z.infer<typeof PartialLimitsSchema>;

/** Lee un JSON de límites de la base de datos; si no es válido devuelve {} (cae a los valores del código). */
export function parseLimits(raw: unknown): PartialLimits {
  const r = PartialLimitsSchema.safeParse(raw ?? {});
  return r.success ? r.data : {};
}

export function mergeLimits(base: PlanLimits, over: PartialLimits | null | undefined): PlanLimits {
  if (!over) return base;
  const out = { ...base } as Record<string, unknown>;
  for (const [k, v] of Object.entries(over)) if (v !== undefined) out[k] = v;
  return out as unknown as PlanLimits;
}

export interface PlanConfigRow {
  plan_id: string;
  monthly_cents: number | null;
  yearly_cents: number | null;
  limits: unknown;
}

/** Planes con la configuración del backoffice aplicada encima de los valores del código (función pura). */
export function applyPlanConfig(rows: readonly PlanConfigRow[] | null | undefined): Plan[] {
  const byId = new Map<string, PlanConfigRow>();
  for (const r of rows ?? []) if (PlanIdSchema.safeParse(r.plan_id).success) byId.set(r.plan_id, r);
  return PLANS.map((p) => {
    const c = byId.get(p.id);
    if (!c) return p;
    return {
      ...p,
      monthly: typeof c.monthly_cents === "number" ? c.monthly_cents / 100 : p.monthly,
      yearly: typeof c.yearly_cents === "number" ? c.yearly_cents / 100 : p.yearly,
      limits: mergeLimits(p.limits, parseLimits(c.limits)),
    };
  });
}

let cache: { at: number; plans: Plan[] } | null = null;
const CACHE_MS = 30_000;

/** Vacía la caché de la configuración (se llama tras guardar en /admin/planes/). */
export function clearPlanConfigCache(): void {
  cache = null;
}

/**
 * Planes efectivos: código + plan_config. Lectura con service_role (la tabla no tiene acceso de cliente). Sin Supabase o ante
 * un fallo devuelve los valores del código: la página de precios nunca se rompe por esto.
 */
export async function loadPlans(): Promise<Plan[]> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.plans;
  let plans: Plan[] = PLANS;
  const db = createServiceClient();
  if (db) {
    try {
      const { data, error } = await db.from("plan_config").select("plan_id, monthly_cents, yearly_cents, limits");
      if (!error) plans = applyPlanConfig(data as PlanConfigRow[] | null);
    } catch {
      /* valores del código */
    }
  }
  cache = { at: Date.now(), plans };
  return plans;
}

export interface UserOverrideRow {
  plan_override: string | null;
  limits: unknown;
  founder: boolean | null;
  locked_monthly_cents: number | null;
  locked_yearly_cents: number | null;
  expires_at: string | null;
}

export interface FounderInfo {
  lockedMonthly: number | null;
  lockedYearly: number | null;
}

export interface UserEntitlements {
  /** Plan efectivo (el más alto entre la suscripción al corriente y el concedido por excepción). */
  plan: PlanId;
  /** Plan que resulta solo de la suscripción. */
  subscriptionPlan: PlanId;
  /** ¿El acceso viene de una excepción del titular (no de una suscripción)? */
  granted: boolean;
  limits: PlanLimits;
  founder: FounderInfo | null;
  /** Hasta cuándo vale la excepción, si caduca. */
  overrideExpiresAt: string | null;
}

const max = (a: PlanId, b: PlanId): PlanId => (PLAN_ORDER.indexOf(a) >= PLAN_ORDER.indexOf(b) ? a : b);

/** Resolución pura: suscripción + excepción + planes configurados → derechos. */
export function resolveEntitlements(input: { subscription: { plan: PlanId; status: string } | null; override: UserOverrideRow | null; plans?: readonly Plan[]; now?: Date }): UserEntitlements {
  const now = input.now ?? new Date();
  const plans = input.plans ?? PLANS;
  const sub = input.subscription;
  const subscriptionPlan: PlanId = sub && (sub.status === "active" || sub.status === "trialing") ? sub.plan : "free";
  const o = input.override;
  const live = o && !(o.expires_at && new Date(o.expires_at).getTime() <= now.getTime()) ? o : null;
  const granted = PlanIdSchema.safeParse(live?.plan_override).success ? (live!.plan_override as PlanId) : null;
  const plan = granted ? max(subscriptionPlan, granted) : subscriptionPlan;
  const base = (plans.find((p) => p.id === plan) ?? getPlan(plan)).limits;
  return {
    plan,
    subscriptionPlan,
    granted: Boolean(granted) && plan === granted && granted !== subscriptionPlan,
    limits: mergeLimits(base, live ? parseLimits(live.limits) : null),
    // `expires_at` es la caducidad de lo CONCEDIDO (plan y límites de una cortesía). La condición de fundador la marca un pago
    // (sync.markFounder) y no caduca con una cortesía que comparta la fila.
    founder: o?.founder ? { lockedMonthly: o.locked_monthly_cents, lockedYearly: o.locked_yearly_cents } : null,
    overrideExpiresAt: live?.expires_at ?? null,
  };
}

/**
 * Derechos del usuario. Con `enforced` falso (cobros cerrados) no se consulta nada: todo abierto, con los límites del plan
 * más alto. Ante un fallo de lectura se aplica el plan gratuito (falla cerrado respecto a lo de pago).
 */
/** Por petición (React cache): el layout y la página comparten el resultado en lugar de repetir las consultas. */
const loadEntitlementsCached = requestCache(loadEntitlementsUncached);
/** Normaliza `enforced` para que todas las llamadas de la petición usen la misma clave de caché (React distingue por argumentos). */
export function loadEntitlements(supabase: SupabaseClient, userId: string, enforced: boolean = PRICING_APPROVED): Promise<UserEntitlements> {
  return loadEntitlementsCached(supabase, userId, enforced);
}

async function loadEntitlementsUncached(supabase: SupabaseClient, userId: string, enforced: boolean = PRICING_APPROVED): Promise<UserEntitlements> {
  if (!enforced) return resolveEntitlements({ subscription: { plan: "profesional", status: "active" }, override: null });
  const [subRes, ovRes, plans] = await Promise.all([
    supabase.from("subscriptions").select("plan,status").eq("user_id", userId).maybeSingle<{ plan: PlanId; status: string }>(),
    supabase
      .from("user_plan_overrides")
      .select("plan_override,limits,founder,locked_monthly_cents,locked_yearly_cents,expires_at")
      .eq("user_id", userId)
      .maybeSingle<UserOverrideRow>(),
    loadPlans(),
  ]);
  const subscription = subRes.error || !subRes.data ? null : subRes.data;
  // Una excepción que no se puede leer no concede nada.
  const override = ovRes.error ? null : ovRes.data;
  return resolveEntitlements({ subscription, override, plans });
}

/**
 * Límites que tendría este usuario con `plan` (suscripción al corriente), con sus excepciones propias aplicadas. Sirve para decidir
 * si un cambio a un plan inferior es posible con lo que ya tiene guardado. Ante un fallo de lectura, sin excepciones.
 */
export async function loadLimitsForPlan(supabase: SupabaseClient, userId: string, plan: PlanId): Promise<PlanLimits> {
  const [ovRes, plans] = await Promise.all([
    supabase.from("user_plan_overrides").select("plan_override,limits,founder,locked_monthly_cents,locked_yearly_cents,expires_at").eq("user_id", userId).maybeSingle<UserOverrideRow>(),
    loadPlans(),
  ]);
  return resolveEntitlements({ subscription: { plan, status: "active" }, override: ovRes.error ? null : ovRes.data, plans }).limits;
}

/** ¿Este límite numérico se ha alcanzado? `null` = sin límite. */
export function limitReached(limit: number | null, used: number): boolean {
  return limit !== null && used >= limit;
}

export { LIMIT_KEYS };
