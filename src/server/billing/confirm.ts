import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type Stripe from "stripe";
import { retrieveSubscription } from "./events";
import { planOfPrice } from "./plans";
import { syncSubscription } from "./sync";

/**
 * Confirmación al VOLVER del Checkout (`/app/plan/?pago=ok&session_id=…`): no depende de que el webhook llegue. Se lee la sesión en
 * Stripe por su id y solo se aplica si es del usuario de la sesión (client_reference_id y cliente vinculado), de suscripción y pagada.
 * Es idempotente y usa la misma sincronización que el webhook (Stripe manda), así que repetirlo o que llegue también el webhook no
 * cambia nada. Nunca lanza: si algo falla, queda el webhook y la conciliación.
 */
export type ConfirmOutcome = "activated" | "pending" | "not_found" | "forbidden" | "error";

const SESSION_ID = /^cs_(test|live)_[A-Za-z0-9]{10,200}$/;

export async function confirmCheckoutReturn(deps: { stripe: Stripe; db: SupabaseClient }, userId: string, sessionId: string | undefined): Promise<ConfirmOutcome> {
  if (!sessionId || !SESSION_ID.test(sessionId)) return "not_found";
  try {
    const session = await deps.stripe.checkout.sessions.retrieve(sessionId);
    if (session.client_reference_id !== userId) return "forbidden";
    const customerId = typeof session.customer === "string" ? session.customer : (session.customer?.id ?? null);
    const { data: row } = await deps.db.from("subscriptions").select("stripe_customer_id").eq("user_id", userId).maybeSingle();
    if (!customerId || row?.stripe_customer_id !== customerId) return "forbidden";
    if (session.mode !== "subscription" || !session.subscription) return "not_found";
    if (session.status !== "complete" || (session.payment_status !== "paid" && session.payment_status !== "no_payment_required")) return "pending";
    const subId = typeof session.subscription === "string" ? session.subscription : session.subscription.id;
    const sub = await retrieveSubscription(deps.stripe, subId);
    await syncSubscription(deps.db, sub);
    // «Activado» solo si el Price se reconoce como un plan nuestro: si no, sync.ts deja el plan como estaba.
    const live = sub.status === "active" || sub.status === "trialing";
    return live && planOfPrice(sub.items.data[0]?.price) !== null ? "activated" : "pending";
  } catch (e) {
    console.error("[checkout-return]", e instanceof Error ? e.message.slice(0, 200) : "error");
    return "error";
  }
}
