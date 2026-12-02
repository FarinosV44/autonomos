import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type Stripe from "stripe";
import { SITE } from "@/content/site";
import { createServiceClient } from "@/lib/supabase/server";
import { ensureCustomer, PriceMismatchError, requireTaxRate } from "./checkout";
import type { BillingDeps } from "./events";
import { CHECKOUT_INTEGRATION_ID, stripe } from "./stripe";
import { auditBillingEvent, isErasedCustomer, isForeignCustomer, recordErasedCustomerDiscrepancy } from "./sync";

/**
 * Paquetes adicionales (compra suelta, p. ej. lecturas de documentos con IA extra). El catálogo está en `addon_packs` (editable en
 * /admin/planes/) y cada paquete se cobra con el Price de Stripe `addon_<id>`: el importe mostrado ha de ser el del Price o no se vende.
 * El pago concede créditos en `addon_purchases` (una vez por sesión de Checkout, idempotente); la cuota del plan se gasta primero y
 * los créditos después, los que antes caducan primero (document_consume_ocr). Caducan `validity_days` días después de la compra.
 */
export interface AddonPack {
  id: string;
  label: string;
  metric: "ai_documents";
  quantity: number;
  priceCents: number;
  validityDays: number | null;
  active: boolean;
}

interface PackRow {
  id: string;
  label: string;
  metric: string;
  quantity: number;
  price_cents: number;
  validity_days: number | null;
  active: boolean;
}

export const addonLookupKey = (packId: string) => `addon_${packId}`;
export const packIdFromLookupKey = (lookupKey: string | null | undefined): string | null => (lookupKey && lookupKey.startsWith("addon_") ? lookupKey.slice("addon_".length) : null);

export function toPack(r: PackRow): AddonPack {
  return { id: r.id, label: r.label, metric: "ai_documents", quantity: r.quantity, priceCents: r.price_cents, validityDays: r.validity_days, active: r.active };
}

/** Catálogo (solo servidor, service_role). Ante un fallo (p. ej. migración sin aplicar), vacío. */
export async function loadAddonPacks(db: SupabaseClient | null = createServiceClient(), opts: { onlyActive?: boolean } = {}): Promise<AddonPack[]> {
  if (!db) return [];
  let q = db.from("addon_packs").select("id,label,metric,quantity,price_cents,validity_days,active").order("id");
  if (opts.onlyActive) q = q.eq("active", true);
  const { data, error } = await q;
  if (error) return [];
  return (data as PackRow[]).map(toPack);
}

/** Texto de la regla de caducidad, el mismo en la web, en el Checkout y en el admin. */
export function validityText(days: number | null): string {
  if (days === null) return "no caducan";
  if (days % 365 === 0) return `caducan a los ${days / 365} ${days === 365 ? "año" : "años"} de la compra`;
  return `caducan a los ${days} días de la compra`;
}

/** Abre el Checkout de pago único de un paquete. El importe se comprueba contra el Price real de Stripe antes de cobrar nada. */
export async function createAddonCheckout(userId: string, email: string | undefined, packId: string): Promise<string> {
  const s = stripe();
  const db = createServiceClient();
  if (!s || !db) throw new Error("Pagos no configurados");
  const pack = (await loadAddonPacks(db, { onlyActive: true })).find((p) => p.id === packId);
  if (!pack) throw new Error("Paquete no disponible");
  const price = (await s.prices.list({ lookup_keys: [addonLookupKey(pack.id)], active: true, limit: 1 })).data[0];
  if (!price) throw new Error(`Precio no encontrado en Stripe: ${addonLookupKey(pack.id)}`);
  if (price.unit_amount !== pack.priceCents || price.recurring || price.currency !== "eur") throw new PriceMismatchError(`El precio de Stripe (${price.lookup_key}) no coincide con el mostrado`);

  const taxRate = requireTaxRate();
  const customer = await ensureCustomer(userId, email);
  const session = await s.checkout.sessions.create({
    mode: "payment",
    customer,
    client_reference_id: userId,
    // Sin payment_method_types: métodos de pago dinámicos desde el Dashboard.
    line_items: [{ price: price.id, quantity: 1, tax_rates: [taxRate] }],
    billing_address_collection: "required",
    tax_id_collection: { enabled: true },
    customer_update: { name: "auto", address: "auto" },
    invoice_creation: { enabled: true },
    locale: "es",
    integration_identifier: CHECKOUT_INTEGRATION_ID,
    custom_text: { submit: { message: `${pack.label}: ${validityText(pack.validityDays)}. Se suman a la cuota de tu plan y se gastan cuando esta se agota.` } },
    success_url: `${SITE.url}/app/plan/?pack=ok`,
    cancel_url: `${SITE.url}/app/plan/?pack=cancelado`,
  } as Parameters<typeof s.checkout.sessions.create>[0]);
  if (!session.url) throw new Error("Stripe no devolvió la URL de pago");
  return session.url;
}

/**
 * Concede los créditos de un pago de paquete. El paquete sale del Price que se pagó (lookup_key), nunca de metadatos; el usuario, del
 * cliente de Stripe vinculado antes de cobrar. Idempotente por sesión de Checkout. Un pago único que no es de un paquete se ignora.
 */
export async function grantAddonFromSession(deps: BillingDeps, session: Stripe.Checkout.Session): Promise<void> {
  const { stripe: s, db } = deps;
  const items = await s.checkout.sessions.listLineItems(session.id, { limit: 5, expand: ["data.price"] });
  const first = items.data[0];
  const packId = packIdFromLookupKey(first?.price?.lookup_key);
  if (!packId) return;
  if (items.data.length !== 1 || first.quantity !== 1) throw new Error("Cantidad inesperada en el pago de un paquete");
  const customerId = typeof session.customer === "string" ? session.customer : session.customer?.id;
  if (!customerId) throw new Error("Pago de paquete sin cliente");
  const { data: sub, error: subErr } = await db.from("subscriptions").select("user_id").eq("stripe_customer_id", customerId).maybeSingle();
  if (subErr) throw new Error(`subscriptions lookup: ${subErr.message}`);
  if (!sub) {
    if (await isErasedCustomer(db, customerId)) {
      // Cuenta borrada: no hay a quién conceder créditos, pero el pago está cobrado. No se ignora: queda para revisión (y devolución) humana.
      await recordErasedCustomerDiscrepancy(db, { customerId, ref: session.id, detail: { event: "addon_paid_after_erasure", pack: packId } });
      return;
    }
    if (await isForeignCustomer(s, customerId)) return;
    throw new Error(`Cliente de Stripe sin usuario vinculado: ${customerId}`);
  }
  const intent = typeof session.payment_intent === "string" ? session.payment_intent : (session.payment_intent?.id ?? null);
  // Reprocesar este evento después de un reembolso total (charge.refunded, que no tenía nada que retirar) no debe conceder créditos de
  // un pago devuelto: se comprueba en Stripe. Un fallo de Stripe aquí hace fallar el evento y se reintenta.
  if (intent) {
    const pi = await s.paymentIntents.retrieve(intent, { expand: ["latest_charge"] });
    const charge = pi.latest_charge;
    if (charge && typeof charge !== "string" && charge.refunded) {
      await auditBillingEvent(db, "addon.skipped_refunded", intent, { pack: packId, session: session.id });
      return;
    }
  }

  const packs = await loadAddonPacks(db);
  const pack = packs.find((p) => p.id === packId);
  const { data: granted, error } = await db.rpc("grant_addon_purchase", { p_user: sub.user_id, p_pack: packId, p_session: session.id, p_payment_intent: intent });
  if (error) throw new Error(`grant_addon_purchase: ${error.message}`);
  if (granted === null) return; // ya concedido
  await auditBillingEvent(db, "addon.granted", String(granted), { pack: packId, charged_matches_pack: pack ? session.amount_subtotal === pack.priceCents : null });
}

/** Reembolso total de un pago de paquete: los créditos sin gastar dejan de valer. Un reembolso parcial solo se audita. */
export async function revokeAddonForCharge(db: SupabaseClient, charge: Stripe.Charge): Promise<void> {
  const intent = typeof charge.payment_intent === "string" ? charge.payment_intent : (charge.payment_intent?.id ?? null);
  if (!intent) return;
  if (!charge.refunded) {
    await auditBillingEvent(db, "addon.partial_refund", charge.id, { payment_intent: intent });
    return;
  }
  const { data, error } = await db.rpc("revoke_addon_purchase", { p_payment_intent: intent });
  if (error) throw new Error(`revoke_addon_purchase: ${error.message}`);
  if (data === true) await auditBillingEvent(db, "addon.revoked", charge.id, { payment_intent: intent });
}

export interface AddonCredits {
  /** Créditos vigentes (sin caducar). */
  remaining: number;
  /** Primera caducidad entre los paquetes con créditos; null si ninguno caduca o no hay. */
  nextExpiry: string | null;
}

/** Créditos vigentes del usuario (el titular lee los suyos por RLS). Ante un fallo, cero: el cupo del plan sigue funcionando. */
export async function loadAddonCredits(supabase: SupabaseClient, userId: string, now: Date = new Date()): Promise<AddonCredits> {
  const { data, error } = await supabase.from("addon_purchases").select("remaining,expires_at").eq("user_id", userId).eq("status", "active").gt("remaining", 0);
  if (error || !data) return { remaining: 0, nextExpiry: null };
  let remaining = 0;
  let nextExpiry: string | null = null;
  for (const r of data as { remaining: number; expires_at: string | null }[]) {
    if (r.expires_at && new Date(r.expires_at).getTime() <= now.getTime()) continue;
    remaining += r.remaining;
    if (r.expires_at && (nextExpiry === null || r.expires_at < nextExpiry)) nextExpiry = r.expires_at;
  }
  return { remaining, nextExpiry };
}
