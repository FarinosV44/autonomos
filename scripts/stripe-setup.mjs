#!/usr/bin/env node
/**
 * Crea (o reutiliza) en Stripe todo lo que necesita la app. Idempotente: se puede repetir.
 *   STRIPE_SECRET_KEY=sk_live_... node scripts/stripe-setup.mjs
 *
 * - Un producto por plan (Digital, Pro, Con asesor) con precios mensual y anual en EUR (importes = los de src/content/pricing.ts: cámbialos aquí a la vez),
 *   IVA aparte (tax_behavior: exclusive) y lookup_key = la de src/content/pricing.ts.
 * - Precios de FUNDADOR (opcionales): FOUNDER_PRICES='{"digital":{"monthly":690,"yearly":6900},"pro":{"monthly":1490}}' (céntimos, sin IVA; los
 *   mismos que en /admin/planes/ → Clientes fundadores). Se crean con lookup_key `<plan>_<periodo>_founder`. Un Price no cambia nunca: si
 *   cambia el importe se crea otro (la lookup_key pasa al nuevo) y el antiguo se archiva a mano (los fundadores actuales conservan el suyo: la app
 *   los reconoce por la metadata del Price, no por la lookup_key).
 * - Precios de PAQUETES ADICIONALES (pago único): ADDON_PACKS='{"scans_25":490}' (id → céntimos sin IVA, los de /admin/planes/ → Paquetes).
 *   lookup_key `addon_<id>`. Sin la variable, usa los valores propuestos de abajo.
 * - Tipo impositivo IVA 21 % (España) para las suscripciones.
 * - Configuración del portal del cliente (cancelar al final del periodo, cambiar de plan,
 *   método de pago, facturas).
 * - Endpoint de webhook con solo los eventos que la app procesa.
 *
 * El secreto de firma del webhook solo lo da Stripe al crearlo: se escribe en
 * .env.stripe.local (ignorado por git) y NO se imprime.
 */
import { writeFileSync, existsSync, readFileSync } from "node:fs";
import Stripe from "stripe";

const key = process.env.STRIPE_SECRET_KEY;
if (!key) {
  console.error("Falta STRIPE_SECRET_KEY");
  process.exit(1);
}
const SITE = process.env.SITE_URL ?? "https://asesoriafiscaldigital.es";
const s = new Stripe(key);
const live = key.startsWith("sk_live_") || key.startsWith("rk_live_");
console.log(`Modo: ${live ? "PRODUCCIÓN" : "prueba"} · sitio ${SITE}`);

const PLANS = [
  { id: "digital", name: "Asesoría Fiscal Digital · Plan Digital", desc: "Gestión fiscal para autónomos: ingresos y gastos, cifras del 303 y del 130 y reserva fiscal.", monthly: 990, yearly: 9900 },
  { id: "pro", name: "Asesoría Fiscal Digital · Plan Pro", desc: "Todo lo del plan Digital con más volumen y prioridad en las nuevas funciones.", monthly: 1990, yearly: 19900 },
  { id: "profesional", name: "Asesoría Fiscal Digital · Plan Con asesor", desc: "Revisión y presentación profesional de tus trimestrales con tu autorización.", monthly: 3990, yearly: 43900 },
];

/**
 * La app identifica el plan de un Price por su metadata (`app_plan`, `app_interval`, `app_founder`; `app_addon` en los paquetes), NO por la
 * lookup_key: al crear un Price nuevo con `transfer_lookup_key` el antiguo la pierde y las suscripciones que siguen en él
 * dejarían de reconocerse. Por eso TODOS los Prices llevan su metadata, y los existentes a los que falte se completan.
 */
async function withMetadata(price, meta) {
  const missing = Object.entries(meta).some(([k, v]) => price.metadata?.[k] !== v);
  return missing ? s.prices.update(price.id, { metadata: { ...price.metadata, ...meta } }) : price;
}

async function product(p) {
  const found = await s.products.search({ query: `metadata['app_plan']:'${p.id}'` });
  if (found.data[0]) return found.data[0];
  return s.products.create(
    { name: p.name, description: p.desc, metadata: { app_plan: p.id, app: "asesoria-fiscal-digital" } },
    { idempotencyKey: `afd-product-${p.id}` },
  );
}

async function price(prod, p, interval) {
  const lookup = `${p.id}_${interval === "month" ? "monthly" : "yearly"}`;
  const amount = interval === "month" ? p.monthly : p.yearly;
  const existing = (await s.prices.list({ lookup_keys: [lookup], active: true, limit: 1 })).data[0];
  const meta = { app_plan: p.id, app_interval: interval };
  if (existing && existing.unit_amount === amount && existing.product === prod.id && existing.tax_behavior === "exclusive") return withMetadata(existing, meta);
  return s.prices.create(
    {
      product: prod.id,
      currency: "eur",
      unit_amount: amount,
      recurring: { interval },
      tax_behavior: "exclusive",
      lookup_key: lookup,
      transfer_lookup_key: true,
      metadata: meta,
    },
    { idempotencyKey: `afd-price-${lookup}-${amount}` },
  );
}

/** Precios de fundador pedidos en FOUNDER_PRICES (opcional): { plan: { monthly?: céntimos, yearly?: céntimos } }. */
const FOUNDER = JSON.parse(process.env.FOUNDER_PRICES ?? "{}");

async function founderPrice(prod, p, interval) {
  const amount = FOUNDER?.[p.id]?.[interval === "month" ? "monthly" : "yearly"];
  if (!Number.isInteger(amount) || amount < 1) return null;
  const lookup = `${p.id}_${interval === "month" ? "monthly" : "yearly"}_founder`;
  const existing = (await s.prices.list({ lookup_keys: [lookup], active: true, limit: 1 })).data[0];
  const meta = { app_plan: p.id, app_interval: interval, app_founder: "1" };
  if (existing && existing.unit_amount === amount && existing.product === prod.id && existing.tax_behavior === "exclusive") return withMetadata(existing, meta);
  return s.prices.create(
    { product: prod.id, currency: "eur", unit_amount: amount, recurring: { interval }, tax_behavior: "exclusive", lookup_key: lookup, transfer_lookup_key: true, nickname: "Fundador", metadata: meta },
    { idempotencyKey: `afd-price-${lookup}-${amount}` },
  );
}

/** Paquetes adicionales: id → céntimos sin IVA (los de /admin/planes/). */
const PACKS = { scans_25: 490, ...JSON.parse(process.env.ADDON_PACKS ?? "{}") };

async function addonPrice(id, amount) {
  const lookup = `addon_${id}`;
  const prod = (await s.products.search({ query: `metadata['app_addon']:'${id}'` })).data[0] ??
    (await s.products.create({ name: `Asesoría Fiscal Digital · Paquete ${id}`, metadata: { app_addon: id, app: "asesoria-fiscal-digital" } }, { idempotencyKey: `afd-addon-product-${id}` }));
  const existing = (await s.prices.list({ lookup_keys: [lookup], active: true, limit: 1 })).data[0];
  if (existing && existing.unit_amount === amount && existing.product === prod.id && existing.tax_behavior === "exclusive") return withMetadata(existing, { app_addon: id });
  return s.prices.create(
    { product: prod.id, currency: "eur", unit_amount: amount, tax_behavior: "exclusive", lookup_key: lookup, transfer_lookup_key: true, metadata: { app_addon: id } },
    { idempotencyKey: `afd-addon-price-${lookup}-${amount}` },
  );
}

async function taxRate() {
  const rates = await s.taxRates.list({ active: true, limit: 100 });
  const r = rates.data.find((t) => t.metadata?.app === "asesoria-fiscal-digital" && t.percentage === 21 && !t.inclusive);
  if (r) return r;
  return s.taxRates.create(
    { display_name: "IVA", description: "IVA general España", jurisdiction: "ES", country: "ES", percentage: 21, inclusive: false, tax_type: "vat", metadata: { app: "asesoria-fiscal-digital" } },
    { idempotencyKey: "afd-taxrate-iva21" },
  );
}

async function portal() {
  const list = await s.billingPortal.configurations.list({ limit: 100 });
  const existing = list.data.find((c) => c.metadata?.app === "asesoria-fiscal-digital");
  const params = {
    business_profile: { headline: "Asesoría Fiscal Digital", privacy_policy_url: `${SITE}/legal/privacidad/`, terms_of_service_url: `${SITE}/legal/condiciones/` },
    default_return_url: `${SITE}/app/ajustes/`,
    features: {
      customer_update: { enabled: true, allowed_updates: ["email", "address", "tax_id", "name"] },
      invoice_history: { enabled: true },
      payment_method_update: { enabled: true },
      subscription_cancel: { enabled: true, mode: "at_period_end", cancellation_reason: { enabled: true, options: ["too_expensive", "missing_features", "switched_service", "unused", "other"] } },
      // El cambio de plan se hace en la app (importe con IVA delante, bajadas a fin de periodo, límites): el portal no lo ofrece.
      subscription_update: { enabled: false },
    },
    metadata: { app: "asesoria-fiscal-digital" },
  };
  return existing ? s.billingPortal.configurations.update(existing.id, params) : s.billingPortal.configurations.create(params);
}

const EVENTS = [
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "customer.subscription.paused",
  "customer.subscription.resumed",
  "subscription_schedule.created",
  "subscription_schedule.updated",
  "subscription_schedule.released",
  "subscription_schedule.canceled",
  "subscription_schedule.completed",
  "subscription_schedule.aborted",
  "invoice.paid",
  "invoice.payment_failed",
  "charge.refunded",
  "charge.dispute.created",
  "radar.early_fraud_warning.created",
];

async function webhook() {
  const url = `${SITE}/api/stripe/webhook`;
  const list = await s.webhookEndpoints.list({ limit: 100 });
  const existing = list.data.find((w) => w.url === url);
  if (existing) {
    await s.webhookEndpoints.update(existing.id, { enabled_events: EVENTS, description: "Asesoría Fiscal Digital" });
    return { endpoint: existing, secret: null };
  }
  const endpoint = await s.webhookEndpoints.create({ url, enabled_events: EVENTS, description: "Asesoría Fiscal Digital", metadata: { app: "asesoria-fiscal-digital" } });
  return { endpoint, secret: endpoint.secret };
}

const out = {};
const founder = {};
for (const p of PLANS) {
  const prod = await product(p);
  const m = await price(prod, p, "month");
  const y = await price(prod, p, "year");
  out[p.id] = { product: prod.id, monthly: m.id, yearly: y.id };
  const fm = await founderPrice(prod, p, "month");
  const fy = await founderPrice(prod, p, "year");
  if (fm || fy) founder[p.id] = { monthly: fm?.id ?? null, yearly: fy?.id ?? null };
}
const rate = await taxRate();
const addons = {};
for (const [id, amount] of Object.entries(PACKS)) addons[id] = (await addonPrice(id, amount)).id;
const conf = await portal();
const wh = await webhook();
console.log(JSON.stringify({ plans: out, founder, addons, taxRate: rate.id, portalConfiguration: conf.id, webhookEndpoint: wh.endpoint.id, webhookUrl: wh.endpoint.url }, null, 2));

const envFile = ".env.stripe.local";
const prev = existsSync(envFile) ? readFileSync(envFile, "utf8") : "";
const lines = [`STRIPE_TAX_RATE_IVA=${rate.id}`, `STRIPE_PORTAL_CONFIGURATION=${conf.id}`];
if (wh.secret) lines.push(`STRIPE_WEBHOOK_SECRET=${wh.secret}`);
else if (!/STRIPE_WEBHOOK_SECRET=/.test(prev)) console.warn("El webhook ya existía: su secreto no se puede volver a leer. Cópialo del Dashboard o bórralo y repite.");
const merged = Object.fromEntries([...prev.split("\n"), ...lines].filter(Boolean).map((l) => [l.split("=")[0], l]));
writeFileSync(envFile, Object.values(merged).join("\n") + "\n", { mode: 0o600 });
console.log(`Variables escritas en ${envFile} (no se suben a git).`);
