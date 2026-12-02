import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type Stripe from "stripe";
import type { PlanId } from "@/content/pricing";
import { createServiceClient } from "@/lib/supabase/server";
import { loadEntitlements, loadPlans } from "./entitlements";
import { lookupKeyFor, type Interval } from "./plans";

/**
 * Clientes fundadores: precio de lanzamiento por plan (céntimos, sin IVA) y fecha límite de la oferta, en `plan_config`
 * (editable en /admin/planes/). Reglas:
 *  - Mientras la fecha límite no ha pasado, quien contrata por primera vez (no quien ya tiene suscripción y cambia de plan o de periodo) paga el Price de fundador y queda marcado como fundador
 *    al confirmarse el pago (sync.ts).
 *  - Quien ya es fundador (marca en user_plan_overrides, vigente) lo es siempre: sus cambios de plan usan el Price de fundador del
 *    plan destino si existe. Su suscripción actual conserva el suyo porque un Price de Stripe nunca cambia.
 *  - El importe MOSTRADO es el de plan_config; el cobrado, el del Price `<plan>_<periodo>_founder` de Stripe. Si no coinciden, no se cobra.
 */
export interface FounderOffer {
  plan: PlanId;
  monthlyCents: number | null;
  yearlyCents: number | null;
  /** ISO. null = sin fecha límite (solo la usa quien ya es fundador). */
  until: string | null;
}

interface FounderRow {
  plan_id: string;
  founder_monthly_cents: number | null;
  founder_yearly_cents: number | null;
  founder_until: string | null;
}

export function toOffers(rows: readonly FounderRow[] | null | undefined): FounderOffer[] {
  const out: FounderOffer[] = [];
  for (const r of rows ?? []) {
    if (r.plan_id !== "digital" && r.plan_id !== "pro") continue;
    if (r.founder_monthly_cents === null && r.founder_yearly_cents === null) continue;
    out.push({ plan: r.plan_id, monthlyCents: r.founder_monthly_cents, yearlyCents: r.founder_yearly_cents, until: r.founder_until });
  }
  return out;
}

let cache: { at: number; offers: FounderOffer[] } | null = null;
const CACHE_MS = 30_000;

export function clearFounderCache(): void {
  cache = null;
}

/** Ofertas de fundador configuradas. Ante un fallo (o sin la migración aplicada) no hay ofertas: se cobra el precio normal. */
export async function loadFounderOffers(): Promise<FounderOffer[]> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.offers;
  let offers: FounderOffer[] = [];
  const db = createServiceClient();
  if (db) {
    try {
      const { data, error } = await db.from("plan_config").select("plan_id, founder_monthly_cents, founder_yearly_cents, founder_until");
      if (!error) offers = toOffers(data as FounderRow[] | null);
    } catch {
      /* sin ofertas */
    }
  }
  cache = { at: Date.now(), offers };
  return offers;
}

/** Precio de fundador (céntimos) que corresponde a este usuario para plan y periodo, o null si le toca el normal. Función pura. */
export function founderPriceCents(offers: readonly FounderOffer[], plan: PlanId, interval: Interval, isFounder: boolean, now: Date, firstPurchase = true): number | null {
  const o = offers.find((x) => x.plan === plan);
  if (!o) return null;
  const cents = interval === "monthly" ? o.monthlyCents : o.yearlyCents;
  if (cents === null) return null;
  const windowOpen = o.until !== null && new Date(o.until).getTime() > now.getTime();
  // La ventana de la oferta es solo para quien contrata por primera vez: un suscriptor que cambia de plan o de periodo no se hace fundador.
  return isFounder || (firstPurchase && windowOpen) ? cents : null;
}

/** ¿Consta en nuestra fila que el usuario tuvo alguna suscripción? Con la fila de un checkout abandonado (solo cliente, plan free) no. Función pura. */
export function hadSubscriptionRow(row: { plan?: string | null; status?: string | null; stripe_subscription_id?: string | null } | null | undefined): boolean {
  if (!row) return false;
  return Boolean(row.stripe_subscription_id) || row.status === "canceled" || (row.plan !== undefined && row.plan !== null && row.plan !== "free");
}

/**
 * ¿Es su primera contratación real? Solo entonces cuenta la ventana de la oferta de fundador. No lo es si nuestra fila ya registra una
 * suscripción (también una cancelada) o si Stripe tiene alguna para su cliente. Ante un fallo se asume que NO (no se regala el precio).
 */
export async function isFirstPurchase(db: SupabaseClient | null, s: Stripe | null, userId: string): Promise<boolean> {
  if (!db) return false;
  try {
    const { data: row, error } = await db.from("subscriptions").select("plan,status,stripe_subscription_id,stripe_customer_id").eq("user_id", userId).maybeSingle();
    if (error || hadSubscriptionRow(row)) return false;
    const customer = (row as { stripe_customer_id?: string | null } | null)?.stripe_customer_id;
    if (customer) {
      if (!s) return false;
      const list = await s.subscriptions.list({ customer, status: "all", limit: 1 });
      if (list.data.length > 0) return false;
    }
    return true;
  } catch {
    return false;
  }
}

/** ¿Es cliente fundador (marca vigente)? Sin cliente de base de datos o ante un fallo, no. */
export async function isFounderUser(supabase: SupabaseClient | null, userId: string): Promise<boolean> {
  if (!supabase) return false;
  try {
    return (await loadEntitlements(supabase, userId, true)).founder !== null;
  } catch {
    return false;
  }
}

export interface ResolvedPrice {
  plan: PlanId;
  interval: Interval;
  lookupKey: string;
  /** Importe mostrado en céntimos, sin IVA: es el que el Price de Stripe debe tener. */
  shownCents: number;
  founder: boolean;
}

/** Price que se le muestra y se le cobra a este usuario por un plan y periodo (fundador si procede). */
export async function resolveSelfServePrice(supabase: SupabaseClient | null, userId: string, plan: PlanId, interval: Interval, now: Date = new Date(), opts: { firstPurchase?: boolean } = {}): Promise<ResolvedPrice> {
  const [plans, offers, founder] = await Promise.all([loadPlans(), loadFounderOffers(), isFounderUser(supabase, userId)]);
  const p = plans.find((x) => x.id === plan);
  const normal = lookupKeyFor(plan, interval);
  if (!p || !normal) throw new Error("Plan no disponible");
  const founderCents = founderPriceCents(offers, plan, interval, founder, now, opts.firstPurchase ?? true);
  if (founderCents !== null) return { plan, interval, lookupKey: lookupKeyFor(plan, interval, { founder: true })!, shownCents: founderCents, founder: true };
  return { plan, interval, lookupKey: normal, shownCents: Math.round((interval === "monthly" ? p.monthly : p.yearly) * 100), founder: false };
}
