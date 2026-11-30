import type Stripe from "stripe";
import { createServiceClient } from "@/lib/supabase/server";
import { stripe } from "@/server/billing/stripe";
import { auditBillingEvent, subscriptionIdOfInvoice, syncSubscription } from "@/server/billing/sync";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Único punto de entrada de Stripe (adaptado de patrimonIA). La firma es la única
 * autenticación; el cuerpo se lee como texto crudo para verificarla. Cada evento se reclama
 * en stripe_webhook_events (idempotente) antes de aplicar efectos.
 */
const MAX_BODY = 512 * 1024;

export async function POST(req: Request) {
  const sig = req.headers.get("stripe-signature");
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  const s = stripe();
  const db = createServiceClient();
  if (!sig || !secret || !s || !db) return Response.json({ error: "Webhook no configurado" }, { status: 503 });

  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > MAX_BODY) return Response.json({ error: "Cuerpo demasiado grande" }, { status: 413 });
  const raw = await req.text();
  if (raw.length > MAX_BODY) return Response.json({ error: "Cuerpo demasiado grande" }, { status: 413 });

  let event: Stripe.Event;
  try {
    event = s.webhooks.constructEvent(raw, sig, secret);
  } catch {
    return Response.json({ error: "Firma inválida" }, { status: 400 });
  }

  const obj = event.data.object as { customer?: string | { id: string } | null; id?: string };
  const customerId = typeof obj.customer === "string" ? obj.customer : (obj.customer?.id ?? null);
  const { data: decision, error: claimErr } = await db.rpc("claim_stripe_event", {
    p_event_id: event.id,
    p_type: event.type,
    p_stripe_created_at: new Date(event.created * 1000).toISOString(),
    p_customer_id: customerId,
    p_subscription_id: event.type.startsWith("customer.subscription.") ? (obj.id ?? null) : null,
  });
  if (claimErr) return Response.json({ error: "No se pudo registrar el evento" }, { status: 500 });
  if (decision === "already_processed") return Response.json({ received: true, duplicate: true });
  if (decision === "in_progress") return Response.json({ error: "Evento en curso" }, { status: 409 });

  try {
    await handle(s, db, event);
    await db.from("stripe_webhook_events").update({ status: "processed", processed_at: new Date().toISOString(), last_error: null }).eq("event_id", event.id);
    return Response.json({ received: true });
  } catch (e) {
    const message = e instanceof Error ? e.message.slice(0, 500) : "error";
    await db.from("stripe_webhook_events").update({ status: "failed", last_error: message }).eq("event_id", event.id);
    console.error("[stripe-webhook]", event.type, event.id, message);
    return Response.json({ error: "Error procesando el evento" }, { status: 500 });
  }
}

async function handle(s: Stripe, db: NonNullable<ReturnType<typeof createServiceClient>>, event: Stripe.Event) {
  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded": {
      const session = event.data.object as Stripe.Checkout.Session;
      if (session.mode !== "subscription" || !session.subscription) return;
      if (session.payment_status !== "paid" && session.payment_status !== "no_payment_required") return;
      const subId = typeof session.subscription === "string" ? session.subscription : session.subscription.id;
      await syncSubscription(db, await s.subscriptions.retrieve(subId));
      return;
    }
    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted":
    case "customer.subscription.paused":
    case "customer.subscription.resumed": {
      // Se relee de Stripe: el evento puede llegar desordenado y el estado actual es el que vale.
      const sub = event.data.object as Stripe.Subscription;
      const fresh = event.type === "customer.subscription.deleted" ? sub : await s.subscriptions.retrieve(sub.id);
      await syncSubscription(db, fresh);
      return;
    }
    case "invoice.paid":
    case "invoice.payment_failed": {
      const subId = subscriptionIdOfInvoice(event.data.object as Stripe.Invoice);
      if (subId) await syncSubscription(db, await s.subscriptions.retrieve(subId));
      if (event.type === "invoice.payment_failed") await auditBillingEvent(db, "billing.payment_failed", (event.data.object as Stripe.Invoice).id ?? event.id, { subscription: subId });
      return;
    }
    case "charge.refunded":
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
