import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type Stripe from "stripe";
import type { PlanId } from "@/content/pricing";
import { isFounderPrice, normalizeStatus, planOfPrice } from "./plans";

/**
 * Sincroniza la suscripción de Stripe con public.subscriptions (solo service_role).
 * El usuario se resuelve por stripe_customer_id, que se guarda ANTES de abrir el Checkout
 * (src/server/billing/checkout.ts), así que el orden de llegada de los eventos no importa.
 * Nunca se usa metadata como fuente principal (salvo la del tramo programado, que solo escribimos nosotros).
 */
type Interval = "month" | "year";

/** Lo que la fila local debe decir de una suscripción de Stripe. Función pura: la usan la sincronización y la conciliación. */
export interface ExpectedState {
  /** null = suscripción viva con un Price que no reconocemos: el plan local NO se toca (se informa como desajuste). */
  plan: PlanId | null;
  status: string;
  stripe_subscription_id: string | null;
  current_period_end: string | null;
  cancel_at_period_end: boolean;
  billing_interval: Interval | null;
}

export function isEnded(sub: Stripe.Subscription): boolean {
  return normalizeStatus(sub.status) === "canceled";
}

export function expectedState(sub: Stripe.Subscription): ExpectedState {
  const item = sub.items.data[0];
  const plan = planOfPrice(item?.price);
  const status = normalizeStatus(sub.status);
  const ended = status === "canceled";
  const periodEnd = item?.current_period_end ? new Date(item.current_period_end * 1000).toISOString() : null;
  const raw = item?.price.recurring?.interval;
  const interval: Interval | null = raw === "month" ? "month" : raw === "year" ? "year" : null;
  return {
    plan: ended ? "free" : plan,
    status: ended ? "canceled" : status,
    stripe_subscription_id: ended ? null : sub.id,
    current_period_end: ended ? null : periodEnd,
    cancel_at_period_end: ended ? false : Boolean(sub.cancel_at_period_end || sub.cancel_at),
    billing_interval: ended ? null : interval,
  };
}

export interface PendingChange {
  plan: PlanId;
  interval: Interval;
  /** ISO: cuándo entra el nuevo plan. */
  at: string;
}

/** Cambio programado de un calendario de Stripe: el tramo futuro que lleva nuestra marca (`app_plan`, `app_interval`). */
export function pendingFromSchedule(schedule: Stripe.SubscriptionSchedule, nowSec: number): PendingChange | null {
  const next = (schedule.phases ?? []).find((p) => p.start_date > nowSec);
  const plan = next?.metadata?.app_plan;
  const interval = next?.metadata?.app_interval;
  if (!next || (plan !== "digital" && plan !== "pro" && plan !== "profesional") || (interval !== "month" && interval !== "year")) return null;
  return { plan, interval, at: new Date(next.start_date * 1000).toISOString() };
}

/** Columnas del cambio programado según lo que sepamos de `sub.schedule` (sin expandir no se toca el cambio pendiente). */
export function scheduleColumns(sub: Stripe.Subscription, ended: boolean, nowSec: number): Record<string, unknown> {
  const sched = sub.schedule;
  if (ended || !sched) return { stripe_schedule_id: null, pending_plan: null, pending_interval: null, pending_change_at: null };
  if (typeof sched === "string") return { stripe_schedule_id: sched };
  const pending = pendingFromSchedule(sched, nowSec);
  return {
    stripe_schedule_id: sched.id,
    pending_plan: pending?.plan ?? null,
    pending_interval: pending?.interval ?? null,
    pending_change_at: pending?.at ?? null,
  };
}

export async function syncSubscription(db: SupabaseClient, sub: Stripe.Subscription, now: Date = new Date()): Promise<void> {
  const customerId = typeof sub.customer === "string" ? sub.customer : sub.customer.id;
  const item = sub.items.data[0];
  const state = expectedState(sub);
  const ended = state.status === "canceled";

  const { data: row, error: findErr } = await db.from("subscriptions").select("user_id,stripe_subscription_id").eq("stripe_customer_id", customerId).maybeSingle();
  if (findErr) throw new Error(`subscriptions lookup: ${findErr.message}`);
  if (!row) throw new Error(`Cliente de Stripe sin usuario vinculado: ${customerId}`);
  // Un evento antiguo de una suscripción ya sustituida (cancelada hace tiempo, llegado tarde o reprocesado) no debe borrar la vigente.
  if (ended && row.stripe_subscription_id && row.stripe_subscription_id !== sub.id) return;

  // El fundador conserva su precio: contratar con un Price de fundador lo marca (solo se escribe lo que esa suscripción fija). Va ANTES
  // de actualizar la fila para que un reintento tras un fallo siga viendo la suscripción como nueva.
  if (!ended && item && isFounderPrice(item.price) && typeof item.price.unit_amount === "number") {
    await markFounder(db, row.user_id as string, row.stripe_subscription_id !== sub.id, item.price);
  }

  // Un Price que no reconocemos nunca degrada una suscripción viva: se deja el plan como estaba y queda para revisión.
  const { plan, ...rest } = state;
  const { error } = await db
    .from("subscriptions")
    .update({ ...(plan === null ? rest : state), ...scheduleColumns(sub, ended, Math.floor(now.getTime() / 1000)), reconciled_at: now.toISOString() })
    .eq("user_id", row.user_id);
  if (error) throw new Error(`subscriptions update: ${error.message}`);
  if (plan === null) await auditBillingEvent(db, "billing.price_unrecognized", sub.id, { price: item?.price.id ?? null, lookup_key: item?.price.lookup_key ?? null });
}

/**
 * Marca (o refresca el precio fijado de) un fundador. Solo se marca al CONTRATAR (suscripción nueva para este usuario) o si ya lo es:
 * si el admin le quitó la marca (fila con `founder = false`) y la suscripción es la de siempre, una sincronización posterior no la repone.
 */
async function markFounder(db: SupabaseClient, userId: string, isNewSubscription: boolean, price: Stripe.Price): Promise<void> {
  const { data: current, error: readErr } = await db.from("user_plan_overrides").select("founder").eq("user_id", userId).maybeSingle();
  if (readErr) throw new Error(`founder lookup: ${readErr.message}`);
  const alreadyFounder = current?.founder === true;
  if (!alreadyFounder && !isNewSubscription) return;
  const column = price.recurring?.interval === "year" ? "locked_yearly_cents" : "locked_monthly_cents";
  const { error } = await db.from("user_plan_overrides").upsert({ user_id: userId, founder: true, [column]: price.unit_amount }, { onConflict: "user_id" });
  if (error) throw new Error(`founder mark: ${error.message}`);
}

/** Id de suscripción de una factura (API basil y posteriores: invoice.parent.subscription_details). */
export function subscriptionIdOfInvoice(inv: Stripe.Invoice): string | null {
  const s = inv.parent?.subscription_details?.subscription;
  if (!s) return null;
  return typeof s === "string" ? s : s.id;
}

/** Registro de auditoría sin importes ni datos fiscales (solo metadatos). */
export async function auditBillingEvent(db: SupabaseClient, action: string, subjectId: string, meta: Record<string, unknown>) {
  await db.from("audit_log").insert({ actor_kind: "system", action, subject_table: "stripe", subject_id: subjectId, meta });
}
