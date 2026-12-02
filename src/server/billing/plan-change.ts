import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type Stripe from "stripe";
import { IVA_PERCENT, type PlanId, type PlanLimits } from "@/content/pricing";
import { assertPriceMatches, PriceMismatchError } from "./checkout";
import { loadLimitsForPlan } from "./entitlements";
import { retrieveSubscription, type BillingDeps } from "./events";
import { resolveSelfServePrice } from "./founder";
import { storageUsedBytes } from "./limits";
import { ourInterval, PLAN_RANK, planFromLookupKey, SELF_SERVE_PLANS, stripeInterval, type Interval } from "./plans";
import { auditBillingEvent, syncSubscription } from "./sync";

/**
 * Cambio de plan o de periodo de una suscripción viva, con el importe CON IVA delante antes de confirmar.
 *
 *  - Subida (plan superior, o el mismo plan de mensual a anual): se cobra AL INSTANTE el prorrateo que calcula Stripe
 *    (`invoices.createPreview` con `proration_date`; al confirmar se aplica con esa MISMA fecha, así el importe cobrado es el que se vio).
 *  - Bajada (plan inferior, o el mismo plan de anual a mensual): NO se cobra ni se devuelve nada ahora; se programa para el final del
 *    periodo ya pagado con un calendario de suscripción (`subscription_schedule`). Hasta entonces conserva el plan que pagó. Solo se
 *    permite si lo que ya tiene guardado cabe en el plan nuevo (almacenamiento y simulaciones guardadas).
 *  - El importe que el cliente dice haber visto (`expectedCents`) NUNCA se cobra: solo confirma que aceptó lo que el servidor
 *    vuelve a calcular. Si difiere, no se hace nada y se le enseña el nuevo.
 *  - Mostrado = cobrado: el Price de Stripe del plan nuevo ha de tener exactamente el importe mostrado (checkout.ts, `assertPriceMatches`).
 */
export type PlanChangeErrorCode = "not_subscribed" | "cancelling" | "unavailable" | "same" | "price" | "preview" | "amount_changed" | "expired" | "blocked" | "payment_failed";

export class PlanChangeError extends Error {
  constructor(
    readonly code: PlanChangeErrorCode,
    message?: string,
  ) {
    super(message ?? code);
  }
}

export interface Money {
  /** Céntimos sin IVA. */
  baseCents: number;
  taxCents: number;
  totalCents: number;
  /** IVA efectivo en %, si se conoce. */
  taxPercent: number | null;
}

export interface PreviewLine {
  description: string;
  amountCents: number;
}

export interface DowngradeBlocker {
  meter: "storage" | "simulations";
  label: string;
  used: number;
  limit: number;
  unit: string;
}

export interface PlanChangePreview {
  kind: "upgrade" | "downgrade";
  current: { plan: PlanId; interval: Interval };
  target: { plan: PlanId; interval: Interval; founder: boolean };
  /** Segundos Unix: la fecha de prorrateo que se vuelve a usar al confirmar. */
  prorationDate: number;
  /** Subida: lo que se cobra al confirmar. Bajada: null (no se cobra nada ahora). */
  dueNow: Money | null;
  lines: PreviewLine[];
  /** ISO: cuándo entra el plan nuevo. */
  effectiveAt: string;
  /** Lo que se cobrará en cada renovación con el plan nuevo. */
  then: Money & { at: string; estimated: boolean };
  /** El total que el cliente acepta: lo que se cobra ahora (subida) o en la próxima renovación (bajada). */
  confirmCents: number;
  blockers: DowngradeBlocker[];
}

export type ChangeKind = "upgrade" | "downgrade" | "same";

/** ¿Subida, bajada o nada? Mismo plan: el anual es la subida (se cobra ahora), el mensual la bajada (a fin de periodo). Función pura. */
export function classifyChange(current: { plan: PlanId; interval: Interval }, target: { plan: PlanId; interval: Interval }): ChangeKind {
  const d = PLAN_RANK[target.plan] - PLAN_RANK[current.plan];
  if (d > 0) return "upgrade";
  if (d < 0) return "downgrade";
  if (current.interval === target.interval) return "same";
  return target.interval === "yearly" ? "upgrade" : "downgrade";
}

/** Importe de una factura de Stripe (o de su vista previa) en céntimos: base, IVA y total. Función pura. */
export function moneyOf(inv: Pick<Stripe.Invoice, "total" | "total_excluding_tax">): Money {
  const total = inv.total;
  const base = inv.total_excluding_tax ?? inv.total;
  const tax = total - base;
  return { baseCents: base, taxCents: tax, totalCents: total, taxPercent: base > 0 && tax > 0 ? Math.round((tax / base) * 1000) / 10 : null };
}

/** Importe estimado con un IVA dado (para lo que Stripe todavía no ha calculado). Función pura. */
export function moneyWithVat(baseCents: number, percent: number): Money {
  const tax = Math.round((baseCents * percent) / 100);
  return { baseCents, taxCents: tax, totalCents: baseCents + tax, taxPercent: percent };
}

/** Qué impide bajar al plan con estos límites. Función pura. */
export function downgradeBlockers(used: { storageMb: number | null; simulations: number | null }, limits: PlanLimits): DowngradeBlocker[] {
  const out: DowngradeBlocker[] = [];
  if (used.storageMb !== null && used.storageMb > limits.storageMb) out.push({ meter: "storage", label: "Almacenamiento", used: Math.ceil(used.storageMb), limit: limits.storageMb, unit: "MB" });
  if (used.simulations !== null && limits.savedSimulations !== null && used.simulations > limits.savedSimulations) out.push({ meter: "simulations", label: "Simulaciones guardadas", used: used.simulations, limit: limits.savedSimulations, unit: "simulaciones" });
  return out;
}

/** Suma un periodo de cobro a una fecha (para estimar la próxima renovación tras un cambio de periodo). */
export function addInterval(from: Date, interval: Interval): Date {
  const d = new Date(from.getTime());
  if (interval === "monthly") d.setUTCMonth(d.getUTCMonth() + 1);
  else d.setUTCFullYear(d.getUTCFullYear() + 1);
  return d;
}

const MAX_PRORATION_AGE_S = 15 * 60;

function nowOf(deps: BillingDeps): Date {
  return (deps.now ?? (() => new Date()))();
}

interface Loaded {
  sub: Stripe.Subscription;
  item: Stripe.SubscriptionItem;
  customerId: string;
  current: { plan: PlanId; interval: Interval };
  periodEnd: number;
}

/** Suscripción viva del usuario en Stripe (la lee de Stripe, no de la fila local). */
async function loadCurrent(deps: BillingDeps, userId: string): Promise<Loaded> {
  const { data: row } = await deps.db.from("subscriptions").select("stripe_customer_id,stripe_subscription_id").eq("user_id", userId).maybeSingle();
  if (!row?.stripe_subscription_id || !row.stripe_customer_id) throw new PlanChangeError("not_subscribed");
  const sub = await retrieveSubscription(deps.stripe, row.stripe_subscription_id as string);
  if (sub.status !== "active" && sub.status !== "trialing") throw new PlanChangeError("not_subscribed");
  if (sub.cancel_at_period_end || sub.cancel_at) throw new PlanChangeError("cancelling");
  const item = sub.items.data[0];
  const plan = planFromLookupKey(item?.price.lookup_key);
  const raw = item?.price.recurring?.interval;
  const interval = raw === "month" ? "month" : raw === "year" ? "year" : null;
  if (!item || !plan || !SELF_SERVE_PLANS.includes(plan) || !interval || sub.items.data.length !== 1) throw new PlanChangeError("unavailable");
  return { sub, item, customerId: row.stripe_customer_id as string, current: { plan, interval: ourInterval(interval) }, periodEnd: item.current_period_end };
}

interface Target {
  price: Stripe.Price;
  plan: PlanId;
  interval: Interval;
  founder: boolean;
}

async function loadTarget(deps: BillingDeps, supabase: SupabaseClient, userId: string, plan: PlanId, interval: Interval): Promise<Target> {
  if (!SELF_SERVE_PLANS.includes(plan)) throw new PlanChangeError("unavailable");
  const resolved = await resolveSelfServePrice(supabase, userId, plan, interval, nowOf(deps));
  const price = (await deps.stripe.prices.list({ lookup_keys: [resolved.lookupKey], active: true, limit: 1 })).data[0];
  if (!price) throw new PlanChangeError("price", `Precio no encontrado en Stripe: ${resolved.lookupKey}`);
  try {
    assertPriceMatches(price, resolved.shownCents, interval);
  } catch (e) {
    if (e instanceof PriceMismatchError) throw new PlanChangeError("price", e.message);
    throw e;
  }
  return { price, plan, interval, founder: resolved.founder };
}

function taxRates(): { tax_rates: string[] } | Record<string, never> {
  const rate = process.env.STRIPE_TAX_RATE_IVA;
  return rate ? { tax_rates: [rate] } : {};
}

async function usedForDowngrade(supabase: SupabaseClient, userId: string): Promise<{ storageMb: number | null; simulations: number | null }> {
  const [bytes, sims] = await Promise.all([storageUsedBytes(supabase, userId), supabase.from("simulations").select("id", { count: "exact", head: true }).eq("owner_id", userId)]);
  return { storageMb: bytes === null ? null : bytes / (1024 * 1024), simulations: sims.error ? null : sims.count };
}

function checkProrationDate(deps: BillingDeps, prorationDate: number): void {
  const nowS = Math.floor(nowOf(deps).getTime() / 1000);
  if (!Number.isInteger(prorationDate) || prorationDate > nowS + 60 || nowS - prorationDate > MAX_PRORATION_AGE_S) throw new PlanChangeError("expired");
}

export interface PreviewInput {
  /** Cliente con la sesión del usuario (lecturas de uso y derechos con RLS). */
  supabase: SupabaseClient;
  userId: string;
  plan: PlanId;
  interval: Interval;
  /** Solo al confirmar: la fecha de prorrateo que se mostró. Sin ella se usa «ahora». */
  prorationDate?: number;
}

/** Calcula lo que pasaría con el cambio, sin tocar nada. Lanza `PlanChangeError` con un código que la pantalla traduce. */
export async function previewPlanChange(deps: BillingDeps, input: PreviewInput): Promise<PlanChangePreview> {
  const cur = await loadCurrent(deps, input.userId);
  const target = await loadTarget(deps, input.supabase, input.userId, input.plan, input.interval);
  const kind = classifyChange(cur.current, { plan: input.plan, interval: input.interval });
  if (kind === "same") throw new PlanChangeError("same");

  const now = nowOf(deps);
  const prorationDate = input.prorationDate ?? Math.floor(now.getTime() / 1000);
  if (input.prorationDate !== undefined) checkProrationDate(deps, prorationDate);
  const itemParam = { id: cur.item.id, price: target.price.id, quantity: 1, ...taxRates() };
  const unitAmount = target.price.unit_amount;
  if (typeof unitAmount !== "number") throw new PlanChangeError("price");

  if (kind === "downgrade") {
    const [limits, used] = await Promise.all([loadLimitsForPlan(input.supabase, input.userId, input.plan), usedForDowngrade(input.supabase, input.userId)]);
    let next: Stripe.Invoice;
    try {
      // Renovación con el plan nuevo (sin prorrateo): lo que se cobrará el día del cambio, con su IVA.
      next = await deps.stripe.invoices.createPreview({ customer: cur.customerId, subscription: cur.sub.id, subscription_details: { items: [itemParam], proration_behavior: "none" } });
    } catch (e) {
      console.error("[plan-change:preview]", e instanceof Error ? e.message : e);
      throw new PlanChangeError("preview");
    }
    const then = moneyOf(next);
    return {
      kind,
      current: cur.current,
      target: { plan: input.plan, interval: input.interval, founder: target.founder },
      prorationDate,
      dueNow: null,
      lines: [],
      effectiveAt: new Date(cur.periodEnd * 1000).toISOString(),
      then: { ...then, at: new Date(cur.periodEnd * 1000).toISOString(), estimated: false },
      confirmCents: then.totalCents,
      blockers: downgradeBlockers(used, limits),
    };
  }

  let inv: Stripe.Invoice;
  try {
    inv = await deps.stripe.invoices.createPreview({
      customer: cur.customerId,
      subscription: cur.sub.id,
      subscription_details: { items: [itemParam], proration_behavior: "always_invoice", proration_date: prorationDate },
    });
  } catch (e) {
    console.error("[plan-change:preview]", e instanceof Error ? e.message : e);
    throw new PlanChangeError("preview");
  }
  const dueNow = moneyOf(inv);
  const sameInterval = cur.current.interval === input.interval;
  const nextAt = sameInterval ? new Date(cur.periodEnd * 1000) : addInterval(now, input.interval);
  return {
    kind,
    current: cur.current,
    target: { plan: input.plan, interval: input.interval, founder: target.founder },
    prorationDate,
    dueNow,
    lines: inv.lines.data.slice(0, 8).map((l) => ({ description: (l.description ?? "").slice(0, 140), amountCents: l.amount })),
    effectiveAt: now.toISOString(),
    then: { ...moneyWithVat(unitAmount, dueNow.taxPercent ?? IVA_PERCENT), at: nextAt.toISOString(), estimated: true },
    confirmCents: dueNow.totalCents,
    blockers: [],
  };
}

export interface ApplyInput extends PreviewInput {
  prorationDate: number;
  /** Lo que el cliente vio y acepta (céntimos con IVA). Solo se compara: nunca se cobra. */
  expectedCents: number;
}

export interface ApplyResult {
  kind: "upgrade" | "downgrade";
  effectiveAt: string;
}

/** Aplica el cambio que el cliente confirmó, si el servidor sigue calculando lo mismo que le enseñó. */
export async function applyPlanChange(deps: BillingDeps, input: ApplyInput): Promise<ApplyResult> {
  const { stripe: s, db } = deps;
  const now = nowOf(deps);
  const preview = await previewPlanChange(deps, input);
  if (preview.blockers.length > 0) throw new PlanChangeError("blocked");
  if (preview.confirmCents !== input.expectedCents) throw new PlanChangeError("amount_changed");

  const cur = await loadCurrent(deps, input.userId);
  const target = await loadTarget(deps, input.supabase, input.userId, input.plan, input.interval);
  const scheduleRef = cur.sub.schedule;
  const scheduleId = typeof scheduleRef === "string" ? scheduleRef : (scheduleRef?.id ?? null);

  try {
    if (preview.kind === "upgrade") {
      // Una suscripción gobernada por un calendario (bajada programada) no se puede modificar: se libera antes.
      if (scheduleId) await s.subscriptionSchedules.release(scheduleId);
      await s.subscriptions.update(
        cur.sub.id,
        {
          items: [{ id: cur.item.id, price: target.price.id, quantity: 1, ...taxRates() }],
          proration_behavior: "always_invoice",
          proration_date: input.prorationDate,
          // Si el cobro falla, la suscripción NO cambia.
          payment_behavior: "error_if_incomplete",
        },
        { idempotencyKey: `plan-change:${cur.sub.id}:${target.price.id}:${input.prorationDate}` },
      );
    } else {
      await scheduleDowngrade(s, cur, target, scheduleId);
    }
  } catch (e) {
    if (e instanceof PlanChangeError) throw e;
    const type = (e as { type?: string }).type;
    console.error("[plan-change:apply]", e instanceof Error ? e.message : e);
    throw new PlanChangeError(type === "StripeCardError" || (e as { code?: string }).code === "payment_intent_authentication_failure" || /payment/i.test(String((e as { code?: string }).code ?? "")) ? "payment_failed" : "unavailable");
  }

  await syncSubscription(db, await retrieveSubscription(s, cur.sub.id), now);
  await auditBillingEvent(db, "subscription.plan_change", input.userId, {
    kind: preview.kind,
    from: `${cur.current.plan}/${cur.current.interval}`,
    to: `${input.plan}/${input.interval}`,
    founder_price: target.founder,
  });
  return { kind: preview.kind, effectiveAt: preview.effectiveAt };
}

/** Bajada a fin de periodo: tramo actual hasta su fecha de fin y, a continuación, un tramo con el plan nuevo que luego se libera. */
async function scheduleDowngrade(s: Stripe, cur: Loaded, target: Target, scheduleId: string | null): Promise<void> {
  const schedule = scheduleId
    ? await s.subscriptionSchedules.retrieve(scheduleId)
    : await s.subscriptionSchedules.create({ from_subscription: cur.sub.id }, { idempotencyKey: `schedule:${cur.sub.id}:${cur.periodEnd}` });
  const phase = schedule.current_phase;
  if (!phase) throw new PlanChangeError("unavailable");
  const currentItems = cur.sub.items.data.map((i) => ({
    price: i.price.id,
    quantity: i.quantity ?? 1,
    ...(i.tax_rates && i.tax_rates.length > 0 ? { tax_rates: i.tax_rates.map((t) => t.id) } : {}),
  }));
  const fallbackRates = currentItems[0]?.tax_rates;
  await s.subscriptionSchedules.update(schedule.id, {
    end_behavior: "release",
    proration_behavior: "none",
    phases: [
      { items: currentItems, start_date: phase.start_date, end_date: phase.end_date, proration_behavior: "none" },
      {
        items: [{ price: target.price.id, quantity: 1, ...(process.env.STRIPE_TAX_RATE_IVA ? { tax_rates: [process.env.STRIPE_TAX_RATE_IVA] } : fallbackRates ? { tax_rates: fallbackRates } : {}) }],
        duration: { interval: stripeInterval(target.interval), interval_count: 1 },
        proration_behavior: "none",
        // Lo escribimos solo nosotros: de aquí sale el «cambio programado» que ve el cliente (sync.ts).
        metadata: { app_plan: target.plan, app_interval: stripeInterval(target.interval) },
      },
    ],
  });
}

/** Retira un cambio programado (el cliente se queda como está). */
export async function cancelPendingChange(deps: BillingDeps, userId: string): Promise<void> {
  const cur = await loadCurrent(deps, userId);
  const ref = cur.sub.schedule;
  const id = typeof ref === "string" ? ref : (ref?.id ?? null);
  if (!id) return;
  await deps.stripe.subscriptionSchedules.release(id);
  await syncSubscription(deps.db, await retrieveSubscription(deps.stripe, cur.sub.id), nowOf(deps));
  await auditBillingEvent(deps.db, "subscription.plan_change_cancelled", userId, {});
}
