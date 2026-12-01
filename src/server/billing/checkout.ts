import "server-only";
import type Stripe from "stripe";
import { SITE } from "@/content/site";
import { createServiceClient } from "@/lib/supabase/server";
import type { PlanId } from "@/content/pricing";
import { CHECKOUT_INTEGRATION_ID, stripe } from "./stripe";
import { lookupKeyFor, type Interval } from "./plans";
import { loadPlans } from "./entitlements";

/** El precio de Stripe no es el que se muestra: no se cobra nada hasta que coincidan (scripts/stripe-setup.mjs). */
export class PriceMismatchError extends Error {}

/** Precio MOSTRADO (código + /admin/planes/) en céntimos para un plan e intervalo. */
export async function shownCents(plan: PlanId, interval: Interval): Promise<number | null> {
  const p = (await loadPlans()).find((x) => x.id === plan);
  return p ? Math.round((interval === "monthly" ? p.monthly : p.yearly) * 100) : null;
}

async function assertShownPrice(price: Stripe.Price, plan: PlanId, interval: Interval): Promise<void> {
  const shown = await shownCents(plan, interval);
  if (shown === null || price.unit_amount !== shown) throw new PriceMismatchError(`El precio de Stripe (${price.lookup_key}) no coincide con el mostrado`);
}

/** Cliente de Stripe del usuario: se crea una vez y se vincula antes de cobrar. */
export async function ensureCustomer(userId: string, email: string | undefined): Promise<string> {
  const s = stripe();
  const db = createServiceClient();
  if (!s || !db) throw new Error("Pagos no configurados");
  const { data: row } = await db.from("subscriptions").select("stripe_customer_id").eq("user_id", userId).maybeSingle();
  if (row?.stripe_customer_id) return row.stripe_customer_id;

  // Clave de idempotencia por usuario: dos clics simultáneos no crean dos clientes.
  const customer = await s.customers.create(
    { email, preferred_locales: ["es"], metadata: { app_user_id: userId } },
    { idempotencyKey: `customer-${userId}` },
  );
  const { error } = await db
    .from("subscriptions")
    .upsert({ user_id: userId, stripe_customer_id: customer.id }, { onConflict: "user_id" });
  if (error) throw new Error("No se ha podido vincular el cliente");
  return customer.id;
}

export async function createCheckout(userId: string, email: string | undefined, plan: PlanId, interval: Interval): Promise<string> {
  const s = stripe();
  if (!s) throw new Error("Pagos no configurados");
  const lookupKey = lookupKeyFor(plan, interval);
  if (!lookupKey) throw new Error("Plan no disponible");
  const prices = await s.prices.list({ lookup_keys: [lookupKey], active: true, limit: 1 });
  const price = prices.data[0];
  if (!price) throw new Error(`Precio no encontrado en Stripe: ${lookupKey}`);
  await assertShownPrice(price, plan, interval);

  const customer = await ensureCustomer(userId, email);
  const taxRate = process.env.STRIPE_TAX_RATE_IVA;
  const session = await s.checkout.sessions.create({
    mode: "subscription",
    customer,
    client_reference_id: userId,
    // Sin payment_method_types: métodos de pago dinámicos desde el Dashboard.
    line_items: [{ price: price.id, quantity: 1, ...(taxRate ? { tax_rates: [taxRate] } : {}) }],
    billing_address_collection: "required",
    tax_id_collection: { enabled: true },
    customer_update: { name: "auto", address: "auto" },
    allow_promotion_codes: true,
    locale: "es",
    integration_identifier: CHECKOUT_INTEGRATION_ID,
    custom_text: {
      submit: {
        message: "Al suscribirte aceptas las condiciones de contratación. Puedes cancelar cuando quieras desde tu cuenta; el plan sigue activo hasta el final del periodo pagado.",
      },
    },
    success_url: `${SITE.url}/app/plan/?pago=ok`,
    cancel_url: `${SITE.url}/app/plan/?pago=cancelado`,
  } as Parameters<typeof s.checkout.sessions.create>[0]);
  if (!session.url) throw new Error("Stripe no devolvió la URL de pago");
  return session.url;
}

/**
 * Portal del cliente de Stripe. Con `change`, abre directamente la confirmación del cambio a ese plan (flujo
 * subscription_update_confirm); si Stripe no lo admite con la configuración del portal, cae al portal normal.
 */
export async function createPortal(userId: string, change?: { plan: PlanId; interval: Interval }): Promise<string> {
  const s = stripe();
  const db = createServiceClient();
  if (!s || !db) throw new Error("Pagos no configurados");
  const { data: row } = await db.from("subscriptions").select("stripe_customer_id,stripe_subscription_id").eq("user_id", userId).maybeSingle();
  if (!row?.stripe_customer_id) throw new Error("Sin suscripción");
  const configuration = process.env.STRIPE_PORTAL_CONFIGURATION;
  const base = {
    customer: row.stripe_customer_id as string,
    return_url: `${SITE.url}/app/plan/`,
    locale: "es" as const,
    ...(configuration ? { configuration } : {}),
  };
  if (change && row.stripe_subscription_id) {
    try {
      const lookupKey = lookupKeyFor(change.plan, change.interval);
      const price = lookupKey ? (await s.prices.list({ lookup_keys: [lookupKey], active: true, limit: 1 })).data[0] : undefined;
      const sub = await s.subscriptions.retrieve(row.stripe_subscription_id as string);
      const item = sub.items.data[0];
      if (price && item) {
        await assertShownPrice(price, change.plan, change.interval);
        const portal = await s.billingPortal.sessions.create({
          ...base,
          flow_data: {
            type: "subscription_update_confirm",
            subscription_update_confirm: { subscription: sub.id, items: [{ id: item.id, price: price.id, quantity: 1 }] },
            after_completion: { type: "redirect", redirect: { return_url: `${SITE.url}/app/plan/?cambio=ok` } },
          },
        });
        return portal.url;
      }
    } catch (e) {
      if (e instanceof PriceMismatchError) throw e;
      console.error("[portal-change]", e instanceof Error ? e.message : e);
    }
  }
  const portal = await s.billingPortal.sessions.create(base);
  return portal.url;
}
