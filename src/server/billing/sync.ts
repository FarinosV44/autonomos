import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type Stripe from "stripe";
import { normalizeStatus, planFromLookupKey } from "./plans";

/**
 * Sincroniza la suscripción de Stripe con public.subscriptions (solo service_role).
 * El usuario se resuelve por stripe_customer_id, que se guarda ANTES de abrir el Checkout
 * (src/server/billing/checkout.ts), así que el orden de llegada de los eventos no importa.
 * Nunca se usa metadata como fuente principal.
 */
export async function syncSubscription(db: SupabaseClient, sub: Stripe.Subscription): Promise<void> {
  const customerId = typeof sub.customer === "string" ? sub.customer : sub.customer.id;
  const item = sub.items.data[0];
  const plan = planFromLookupKey(item?.price.lookup_key);
  const status = normalizeStatus(sub.status);
  const ended = status === "canceled";
  const periodEnd = item?.current_period_end ? new Date(item.current_period_end * 1000).toISOString() : null;

  const { data: row, error: findErr } = await db.from("subscriptions").select("user_id").eq("stripe_customer_id", customerId).maybeSingle();
  if (findErr) throw new Error(`subscriptions lookup: ${findErr.message}`);
  if (!row) throw new Error(`Cliente de Stripe sin usuario vinculado: ${customerId}`);

  const { error } = await db
    .from("subscriptions")
    .update({
      plan: ended || !plan ? "free" : plan,
      status: ended ? "canceled" : status,
      stripe_subscription_id: ended ? null : sub.id,
      current_period_end: ended ? null : periodEnd,
      cancel_at_period_end: ended ? false : Boolean(sub.cancel_at_period_end || sub.cancel_at),
    })
    .eq("user_id", row.user_id);
  if (error) throw new Error(`subscriptions update: ${error.message}`);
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
