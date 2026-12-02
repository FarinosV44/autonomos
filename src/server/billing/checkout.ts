import "server-only";
import type Stripe from "stripe";
import { SITE } from "@/content/site";
import { createServiceClient } from "@/lib/supabase/server";
import type { PlanId } from "@/content/pricing";
import { CHECKOUT_INTEGRATION_ID, stripe } from "./stripe";
import type { Interval } from "./plans";
import { loadPlans } from "./entitlements";
import { isFirstPurchase, resolveSelfServePrice } from "./founder";

/** El precio de Stripe no es el que se muestra: no se cobra nada hasta que coincidan (scripts/stripe-setup.mjs). */
export class PriceMismatchError extends Error {}

/** Precio MOSTRADO (código + /admin/planes/) en céntimos para un plan e intervalo. */
export async function shownCents(plan: PlanId, interval: Interval): Promise<number | null> {
  const p = (await loadPlans()).find((x) => x.id === plan);
  return p ? Math.round((interval === "monthly" ? p.monthly : p.yearly) * 100) : null;
}

/** Sin tipo de IVA configurado se cobraría sin IVA lo que se muestra «+ IVA»: no se cobra (precio mostrado = cobrado). */
export function requireTaxRate(): string {
  const rate = process.env.STRIPE_TAX_RATE_IVA;
  if (!rate) throw new PriceMismatchError("IVA no configurado: falta STRIPE_TAX_RATE_IVA");
  return rate;
}

/** El Price de Stripe ha de ser exactamente el importe mostrado (céntimos, sin IVA), en euros y recurrente del periodo pedido. */
export function assertPriceMatches(price: Pick<Stripe.Price, "unit_amount" | "lookup_key" | "currency" | "recurring">, shownCents: number, interval: Interval): void {
  const wanted = interval === "monthly" ? "month" : "year";
  if (price.unit_amount !== shownCents || price.currency !== "eur" || price.recurring?.interval !== wanted) throw new PriceMismatchError(`El precio de Stripe (${price.lookup_key}) no coincide con el mostrado`);
}

/** Cliente de Stripe del usuario: se crea una vez y se vincula antes de cobrar. */
export async function ensureCustomer(userId: string, email: string | undefined): Promise<string> {
  const s = stripe();
  const db = createServiceClient();
  if (!s || !db) throw new Error("Pagos no configurados");
  const { data: row } = await db.from("subscriptions").select("stripe_customer_id").eq("user_id", userId).maybeSingle();
  if (row?.stripe_customer_id) return row.stripe_customer_id;

  // Un usuario creado antes de la migración base puede no tener perfil (20261202000300_backfill_profiles.sql): sin él falla la clave
  // foránea de subscriptions. Se crea vacío (sin presumir aceptación de la política) y no se toca si ya existe.
  const { error: profileErr } = await db.from("profiles").upsert({ id: userId }, { onConflict: "id", ignoreDuplicates: true });
  if (profileErr) console.error("[checkout] perfil:", profileErr.code ?? "", profileErr.message?.slice(0, 200) ?? "");

  // Clave de idempotencia por usuario: dos clics simultáneos no crean dos clientes.
  const customer = await s.customers.create(
    { email, preferred_locales: ["es"], metadata: { app_user_id: userId } },
    { idempotencyKey: `customer-${userId}` },
  );
  const { error } = await db
    .from("subscriptions")
    .upsert({ user_id: userId, stripe_customer_id: customer.id }, { onConflict: "user_id" });
  if (error) {
    // Código y mensaje de Postgres/PostgREST (sin valores): p. ej. 23503 si falta el perfil del usuario.
    console.error("[checkout] vincular cliente:", error.code ?? "", error.message?.slice(0, 200) ?? "");
    throw new Error("No se ha podido vincular el cliente");
  }
  return customer.id;
}

export async function createCheckout(userId: string, email: string | undefined, plan: PlanId, interval: Interval): Promise<string> {
  const s = stripe();
  if (!s) throw new Error("Pagos no configurados");
  // Precio de fundador si le corresponde (founder.ts); el mostrado y el de Stripe han de coincidir.
  const db = createServiceClient();
  // La ventana de la oferta de fundador es solo para quien nunca ha tenido una suscripción (quien cancela y vuelve paga el precio normal).
  const resolved = await resolveSelfServePrice(db, userId, plan, interval, new Date(), { firstPurchase: await isFirstPurchase(db, s, userId) });
  const prices = await s.prices.list({ lookup_keys: [resolved.lookupKey], active: true, limit: 1 });
  const price = prices.data[0];
  if (!price) throw new Error(`Precio no encontrado en Stripe: ${resolved.lookupKey}`);
  assertPriceMatches(price, resolved.shownCents, interval);

  const taxRate = requireTaxRate();
  const customer = await ensureCustomer(userId, email);
  const session = await s.checkout.sessions.create({
    mode: "subscription",
    customer,
    client_reference_id: userId,
    // Sin payment_method_types: métodos de pago dinámicos desde el Dashboard.
    line_items: [{ price: price.id, quantity: 1, tax_rates: [taxRate] }],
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
    success_url: `${SITE.url}/app/plan/?pago=ok&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${SITE.url}/app/plan/?pago=cancelado`,
  } as Parameters<typeof s.checkout.sessions.create>[0]);
  if (!session.url) throw new Error("Stripe no devolvió la URL de pago");
  return session.url;
}

/**
 * Portal del cliente de Stripe: método de pago, facturas, datos de facturación y baja al final del periodo. El cambio de plan NO pasa
 * por aquí (la configuración del portal lo tiene apagado): se hace en nuestra pantalla con el importe y el IVA delante (plan-change.ts).
 */
export async function createPortal(userId: string): Promise<string> {
  const s = stripe();
  const db = createServiceClient();
  if (!s || !db) throw new Error("Pagos no configurados");
  const { data: row } = await db.from("subscriptions").select("stripe_customer_id").eq("user_id", userId).maybeSingle();
  if (!row?.stripe_customer_id) throw new Error("Sin suscripción");
  const configuration = process.env.STRIPE_PORTAL_CONFIGURATION;
  const portal = await s.billingPortal.sessions.create({
    customer: row.stripe_customer_id as string,
    return_url: `${SITE.url}/app/plan/`,
    locale: "es",
    ...(configuration ? { configuration } : {}),
  });
  return portal.url;
}
