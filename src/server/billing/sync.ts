import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type Stripe from "stripe";
import type { PlanId } from "@/content/pricing";
import { isFounderPrice, normalizeStatus, planOfPrice } from "./plans";
import { releaseScheduleOf } from "./schedule";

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

/** ¿El cliente de Stripe es de una cuenta ya borrada? (retained_billing, migración 20261202000100: sin acceso para ningún cliente) */
/**
 * ¿Es un cliente de OTRA app? La cuenta de Stripe se comparte con otra marca: sus eventos llegan a este webhook y no deben fallar
 * (Stripe reintentaría y acabaría desactivando el endpoint). Los clientes de esta app llevan siempre `metadata.app_user_id`
 * (ensureCustomer). Uno nuestro sin vincular NO es ajeno: sigue fallando para que se reintente.
 */
export async function isForeignCustomer(stripe: Stripe | null, customerId: string): Promise<boolean> {
  if (!stripe) return false;
  const c = await stripe.customers.retrieve(customerId);
  if ("deleted" in c && c.deleted) return true;
  return !(c as Stripe.Customer).metadata?.app_user_id;
}

export async function isErasedCustomer(db: SupabaseClient, customerId: string): Promise<boolean> {
  return (await erasedCustomerInfo(db, customerId)) !== null;
}

/** Null si el cliente no es de una cuenta borrada; si lo es, cuándo se borró (null si no consta). */
export async function erasedCustomerInfo(db: SupabaseClient, customerId: string): Promise<{ at: Date | null } | null> {
  const { data, error } = await db.from("retained_billing").select("erased_at").eq("stripe_customer_id", customerId).maybeSingle();
  if (error) throw new Error(`retained_billing lookup: ${error.message}`);
  if (!data) return null;
  const at = typeof data.erased_at === "string" ? new Date(data.erased_at) : null;
  return { at: at && Number.isFinite(at.getTime()) ? at : null };
}

/** Estados de Stripe en los que una suscripción ya no cobra ni puede volver a hacerlo. */
const STRIPE_TERMINATED = new Set<string>(["canceled", "incomplete_expired"]);

/**
 * Anota una discrepancia ABIERTA por un evento de Stripe de un cliente ya borrado (suscripción viva o pago cobrado sin cuenta a la que
 * aplicarlo): queda para revisión humana en /admin/suscripciones/. Solo metadatos de facturación (ids de Stripe y un motivo), nunca
 * datos personales ni importes. Idempotente por (cliente, referencia): un reintento del evento no duplica la fila.
 */
export async function recordErasedCustomerDiscrepancy(
  db: SupabaseClient,
  d: { customerId: string; subscriptionId?: string | null; ref: string; detail: Record<string, string | number | boolean | null> },
): Promise<void> {
  const { data: open, error } = await db.from("billing_discrepancies").select("id,detail").eq("stripe_customer_id", d.customerId).eq("kind", "erased_customer").eq("status", "open");
  if (error) throw new Error(`billing_discrepancies lookup: ${error.message}`);
  if (((open ?? []) as { detail: { ref?: string } | null }[]).some((r) => r.detail?.ref === d.ref)) return;
  const { error: insErr } = await db.from("billing_discrepancies").insert({
    user_id: null,
    stripe_customer_id: d.customerId,
    stripe_subscription_id: d.subscriptionId ?? null,
    kind: "erased_customer",
    status: "open",
    detail: { ...d.detail, ref: d.ref },
  });
  if (insErr) throw new Error(`billing_discrepancies insert: ${insErr.message}`);
}

/**
 * Evento de una suscripción de un cliente ya borrado. Una suscripción terminada es lo esperado (la cancelación que pedimos al borrar):
 * no hay nada que aplicar. Una VIVA no debería existir: se anota la discrepancia y se cancela de inmediato, sin prorrateo ni factura. Si
 * no se puede cancelar (sin cliente de Stripe) el evento falla y se reintenta, en lugar de perderse.
 */
export async function handleErasedCustomerSubscription(db: SupabaseClient, stripe: Stripe | null, sub: Stripe.Subscription, customerId: string): Promise<void> {
  if (STRIPE_TERMINATED.has(sub.status)) return;
  await recordErasedCustomerDiscrepancy(db, { customerId, subscriptionId: sub.id, ref: sub.id, detail: { event: "subscription_alive", status: sub.status } });
  if (!stripe) throw new Error(`Suscripción viva de un cliente borrado y sin cliente de Stripe: ${sub.id}`);
  if (sub.schedule) await releaseScheduleOf(stripe, sub.id, Math.floor(Date.now() / 1000));
  try {
    await stripe.subscriptions.cancel(sub.id, { prorate: false, invoice_now: false, cancellation_details: { comment: "account_erasure_late_event" } });
  } catch (e) {
    const x = e as { code?: string; statusCode?: number } | null;
    if (x?.code !== "resource_missing" && x?.statusCode !== 404) throw e;
  }
  await auditBillingEvent(db, "billing.erased_customer_subscription_canceled", sub.id, { status: sub.status });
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

export async function syncSubscription(db: SupabaseClient, sub: Stripe.Subscription, now: Date = new Date(), stripe: Stripe | null = null): Promise<void> {
  const customerId = typeof sub.customer === "string" ? sub.customer : sub.customer.id;
  const item = sub.items.data[0];
  const state = expectedState(sub);
  const ended = state.status === "canceled";

  const { data: row, error: findErr } = await db.from("subscriptions").select("user_id,stripe_subscription_id").eq("stripe_customer_id", customerId).maybeSingle();
  if (findErr) throw new Error(`subscriptions lookup: ${findErr.message}`);
  if (!row) {
    // Cuenta ya borrada (derecho de supresión): sus datos de facturación se conservan desvinculados y el evento no tiene a quién
    // aplicarse. Si la suscripción sigue viva no se ignora: se anota y se cancela.
    if (await isErasedCustomer(db, customerId)) {
      await handleErasedCustomerSubscription(db, stripe, sub, customerId);
      return;
    }
    if (await isForeignCustomer(stripe, customerId)) return;
    throw new Error(`Cliente de Stripe sin usuario vinculado: ${customerId}`);
  }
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
