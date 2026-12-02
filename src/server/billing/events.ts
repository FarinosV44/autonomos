import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type Stripe from "stripe";
import { grantAddonFromSession, revokeAddonForCharge } from "./addons";
import { releaseExhaustedSchedule } from "./schedule";
import { auditBillingEvent, erasedCustomerInfo, recordErasedCustomerDiscrepancy, subscriptionIdOfInvoice, syncSubscription } from "./sync";

/**
 * Proceso de un evento de Stripe, común al webhook y al reproceso (reintentos automáticos y botón del admin).
 *
 *  1. `claim_stripe_event` lo reclama de forma atómica (idempotente: un evento repetido no se aplica dos veces y dos entregas
 *     simultáneas no lo procesan a la vez).
 *  2. Se aplica. Todo lo que se aplica es IDEMPOTENTE y se relee del estado actual de Stripe, así que ni los duplicados ni los eventos
 *     desordenados dejan la base en un estado viejo (p. ej. un `customer.subscription.deleted` tardío de una suscripción ya
 *     sustituida lo ignora `syncSubscription`).
 *  3. Se marca `processed`, o `failed` con el motivo (sin datos personales) para reprocesarlo.
 */
export interface BillingDeps {
  stripe: Stripe;
  db: SupabaseClient;
  now?: () => Date;
}

export type EventOutcome = "processed" | "duplicate" | "in_progress" | "failed" | "claim_error";

export async function processStripeEvent(deps: BillingDeps, event: Stripe.Event): Promise<{ outcome: EventOutcome; error?: string }> {
  const { db } = deps;
  const obj = event.data.object as { customer?: string | { id: string } | null; id?: string };
  const customerId = typeof obj.customer === "string" ? obj.customer : (obj.customer?.id ?? null);
  const { data: decision, error: claimErr } = await db.rpc("claim_stripe_event", {
    p_event_id: event.id,
    p_type: event.type,
    p_stripe_created_at: new Date(event.created * 1000).toISOString(),
    p_customer_id: customerId,
    p_subscription_id: event.type.startsWith("customer.subscription.") ? (obj.id ?? null) : null,
  });
  if (claimErr) return { outcome: "claim_error" };
  if (decision === "already_processed") return { outcome: "duplicate" };
  if (decision === "in_progress") return { outcome: "in_progress" };

  const now = (deps.now ?? (() => new Date()))();
  try {
    await handleEvent(deps, event);
    await db.from("stripe_webhook_events").update({ status: "processed", processed_at: now.toISOString(), last_error: null }).eq("event_id", event.id);
    return { outcome: "processed" };
  } catch (e) {
    const message = e instanceof Error ? e.message.slice(0, 500) : "error";
    await db.from("stripe_webhook_events").update({ status: "failed", last_error: message }).eq("event_id", event.id);
    console.error("[stripe-webhook]", event.type, event.id, message);
    return { outcome: "failed", error: message };
  }
}

/** Suscripción actual de Stripe con su calendario expandido (para el cambio programado). */
export function retrieveSubscription(s: Stripe, id: string): Promise<Stripe.Subscription> {
  return s.subscriptions.retrieve(id, { expand: ["schedule"] });
}

/** Si la bajada programada ya se aplicó y el calendario sigue atando la suscripción, se libera (si no, no se podría cancelar ni cambiar). */
async function releaseIfExhausted(deps: BillingDeps, sub: Stripe.Subscription, now: Date): Promise<void> {
  if (await releaseExhaustedSchedule(deps.stripe, sub, Math.floor(now.getTime() / 1000))) await syncSubscription(deps.db, await retrieveSubscription(deps.stripe, sub.id), now, deps.stripe);
}

export async function handleEvent(deps: BillingDeps, event: Stripe.Event): Promise<void> {
  const { stripe: s, db } = deps;
  const now = (deps.now ?? (() => new Date()))();
  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded": {
      const session = event.data.object as Stripe.Checkout.Session;
      if (session.payment_status !== "paid" && session.payment_status !== "no_payment_required") return;
      if (session.mode === "payment") {
        await grantAddonFromSession(deps, session);
        return;
      }
      if (session.mode !== "subscription" || !session.subscription) return;
      const subId = typeof session.subscription === "string" ? session.subscription : session.subscription.id;
      await syncSubscription(db, await retrieveSubscription(s, subId), now, s);
      return;
    }
    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted":
    case "customer.subscription.paused":
    case "customer.subscription.resumed": {
      // Se relee de Stripe: el evento puede llegar desordenado y el estado actual es el que vale.
      const sub = event.data.object as Stripe.Subscription;
      const fresh = event.type === "customer.subscription.deleted" ? sub : await retrieveSubscription(s, sub.id);
      await syncSubscription(db, fresh, now, s);
      await releaseIfExhausted(deps, fresh, now);
      return;
    }
    case "subscription_schedule.created":
    case "subscription_schedule.updated":
    case "subscription_schedule.released":
    case "subscription_schedule.canceled":
    case "subscription_schedule.completed":
    case "subscription_schedule.aborted": {
      // Un cambio programado (bajada de plan a fin de periodo) se aplica o se retira: se vuelve a leer la suscripción.
      const sch = event.data.object as Stripe.SubscriptionSchedule;
      const ref = sch.subscription ?? sch.released_subscription;
      const subId = typeof ref === "string" ? ref : ref?.id;
      if (subId) {
        const fresh = await retrieveSubscription(s, subId);
        await syncSubscription(db, fresh, now, s);
        await releaseIfExhausted(deps, fresh, now);
      }
      return;
    }
    case "invoice.paid":
    case "invoice.payment_failed": {
      const invoice = event.data.object as Stripe.Invoice;
      const subId = subscriptionIdOfInvoice(invoice);
      // Un cobro a un cliente ya borrado no se pierde en silencio: queda como discrepancia para revisión (y devolución) humana.
      if (event.type === "invoice.paid" && invoice.amount_paid > 0) {
        const customer = typeof invoice.customer === "string" ? invoice.customer : (invoice.customer?.id ?? null);
        const erased = customer ? await erasedCustomerInfo(db, customer) : null;
        const paidAt = invoice.status_transitions?.paid_at;
        // Solo los cobros POSTERIORES al borrado: un evento antiguo reprocesado tarde es un pago legítimo ya registrado.
        if (customer && erased && (!erased.at || !paidAt || paidAt * 1000 >= erased.at.getTime())) {
          await recordErasedCustomerDiscrepancy(db, { customerId: customer, subscriptionId: subId, ref: invoice.id ?? event.id, detail: { event: "invoice_paid_after_erasure" } });
        }
      }
      if (subId) {
        const fresh = await retrieveSubscription(s, subId);
        await syncSubscription(db, fresh, now, s);
        await releaseIfExhausted(deps, fresh, now);
      }
      if (event.type === "invoice.payment_failed") await auditBillingEvent(db, "billing.payment_failed", (event.data.object as Stripe.Invoice).id ?? event.id, { subscription: subId });
      return;
    }
    case "charge.refunded": {
      const charge = event.data.object as Stripe.Charge;
      await revokeAddonForCharge(db, charge);
      await auditBillingEvent(db, "billing.charge.refunded", charge.id, { charge: charge.id });
      return;
    }
    case "charge.dispute.created":
    case "radar.early_fraud_warning.created": {
      // Riesgo: se registra para revisión humana (el equipo decide cancelar o responder).
      const o = event.data.object as { id: string; charge?: string | { id: string } };
      const charge = typeof o.charge === "string" ? o.charge : (o.charge?.id ?? o.id);
      await auditBillingEvent(db, `billing.${event.type}`, o.id, { charge });
      return;
    }
    case "customer.updated":
      // No guardamos copia local de los datos del cliente: nada que sincronizar.
      return;
    default:
      return;
  }
}

/** Intentos automáticos antes de dejar el evento para revisión humana. */
export const MAX_AUTO_ATTEMPTS = 8;
const STUCK_MS = 15 * 60_000;

/** Espera antes del siguiente intento: 2^intentos minutos, con tope de 6 horas. */
export function retryDelayMs(attempts: number): number {
  return Math.min(2 ** Math.max(attempts, 0) * 60_000, 6 * 3_600_000);
}

export interface PendingEventRow {
  event_id: string;
  type: string;
  status: string;
  attempts: number;
  updated_at: string;
}

/** ¿Toca reintentar este evento ahora? Función pura (reloj inyectado). */
export function isRetryDue(e: PendingEventRow, now: Date, force: boolean): boolean {
  if (e.status === "processed") return false;
  if (force) return true;
  const age = now.getTime() - new Date(e.updated_at).getTime();
  if (e.status === "failed") return e.attempts < MAX_AUTO_ATTEMPTS && age >= retryDelayMs(e.attempts);
  // Recibido o «en proceso» sin terminar: el servidor se cayó a medias.
  return age >= STUCK_MS;
}

export interface RetryReport {
  considered: number;
  retried: number;
  succeeded: number;
  failed: number;
  /** Eventos que Stripe ya no conserva (30 días): los cubre la conciliación de suscripciones. */
  expired: number;
}

/** Eventos cuyo efecto repone la conciliación de suscripciones (releyendo Stripe): suscripciones, calendarios y facturas de suscripción. */
const RECONCILED_EVENT_PREFIXES = ["customer.subscription.", "subscription_schedule.", "invoice."];

/** Reprocesa los eventos pendientes (en orden de creación en Stripe). `force` ignora la espera y el tope de intentos (botón del admin). */
export async function retryPendingEvents(deps: BillingDeps, opts: { limit?: number; force?: boolean; eventId?: string } = {}): Promise<RetryReport> {
  const { stripe: s, db } = deps;
  const now = (deps.now ?? (() => new Date()))();
  const report: RetryReport = { considered: 0, retried: 0, succeeded: 0, failed: 0, expired: 0 };
  let q = db.from("stripe_webhook_events").select("event_id,type,status,attempts,updated_at").neq("status", "processed").order("stripe_created_at", { ascending: true, nullsFirst: true }).limit(Math.min(opts.limit ?? 50, 200));
  if (opts.eventId) q = q.eq("event_id", opts.eventId);
  const { data, error } = await q;
  if (error) throw new Error("No se pudieron leer los eventos pendientes");
  const due = ((data ?? []) as PendingEventRow[]).filter((e) => isRetryDue(e, now, Boolean(opts.force)));
  report.considered = due.length;
  for (const e of due) {
    report.retried++;
    let event: Stripe.Event;
    try {
      event = await s.events.retrieve(e.event_id);
    } catch (err) {
      const code = (err as { code?: string }).code;
      if (code === "resource_missing" && RECONCILED_EVENT_PREFIXES.some((p) => e.type.startsWith(p))) {
        await db.from("stripe_webhook_events").update({ status: "processed", processed_at: now.toISOString(), last_error: "expirado en Stripe: cubierto por la conciliación" }).eq("event_id", e.event_id);
        report.expired++;
      } else if (code === "resource_missing") {
        // Paquetes (checkout.session.*, charge.refunded) y avisos de riesgo: la conciliación de suscripciones NO los repone. Se deja
        // fallido y visible para revisarlo a mano, y sin más reintentos automáticos (Stripe ya no tiene el evento).
        await db.from("stripe_webhook_events").update({ status: "failed", attempts: Math.max(e.attempts, MAX_AUTO_ATTEMPTS), last_error: "expirado en Stripe y no cubierto por la conciliación: revisar a mano" }).eq("event_id", e.event_id);
        report.failed++;
      } else {
        await db.from("stripe_webhook_events").update({ status: "failed", last_error: "no se pudo recuperar de Stripe" }).eq("event_id", e.event_id);
        report.failed++;
      }
      continue;
    }
    const r = await processStripeEvent(deps, event);
    if (r.outcome === "processed" || r.outcome === "duplicate") report.succeeded++;
    else report.failed++;
  }
  return report;
}
