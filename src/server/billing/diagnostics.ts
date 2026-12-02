import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type Stripe from "stripe";
import { PLANS, type PlanId } from "@/content/pricing";
import type { FounderOffer } from "./founder";
import { lookupKeyFor, planOfPrice, SELF_SERVE_PLANS, stripeInterval, type Interval } from "./plans";

/**
 * Diagnóstico de cobros para /admin/sistema/: comprueba contra Stripe y la base de datos todo lo que hace falta para que un pago
 * active el plan (Prices, IVA, webhook y sus eventos, migración y eventos recibidos). Solo lee. Nunca muestra claves ni datos de clientes.
 */
export type CheckStatus = "ok" | "warn" | "fail";
export interface BillingCheck {
  id: string;
  label: string;
  status: CheckStatus;
  detail: string;
}

/** Eventos sin los que un pago no activa el plan o un cambio no se refleja (los demás de scripts/stripe-setup.mjs son de apoyo). */
export const REQUIRED_EVENTS = [
  "checkout.session.completed",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "invoice.paid",
  "invoice.payment_failed",
] as const;

export interface DiagnosticsInput {
  stripe: Stripe | null;
  db: SupabaseClient | null;
  env: Record<string, string | undefined>;
  siteUrl: string;
  /** Precio mostrado (céntimos, sin IVA) por plan e intervalo. */
  shownCents: (plan: PlanId, interval: Interval) => Promise<number | null>;
  /** Ofertas de fundador: si tienen importe, su Price también ha de existir (la primera compra lo usa). */
  founderOffers?: readonly FounderOffer[];
  now?: Date;
}

const keyMode = (key: string | undefined): "live" | "test" | null => (!key ? null : /^(sk|rk)_live_/.test(key) ? "live" : /^(sk|rk)_test_/.test(key) ? "test" : null);
const msg = (e: unknown) => (e instanceof Error ? e.message.slice(0, 160) : "error");

export async function billingDiagnostics(input: DiagnosticsInput): Promise<BillingCheck[]> {
  const { stripe: s, db, env, siteUrl } = input;
  const now = input.now ?? new Date();
  const checks: BillingCheck[] = [];
  const add = (id: string, label: string, status: CheckStatus, detail: string) => checks.push({ id, label, status, detail });

  const mode = keyMode(env.STRIPE_SECRET_KEY);
  add("enabled", "Cobro abierto (BILLING_ENABLED)", env.BILLING_ENABLED === "true" ? "ok" : "warn", env.BILLING_ENABLED === "true" ? "Se muestran los botones de contratar." : "No es «true»: nadie puede contratar.");
  add("key", "Clave de Stripe", mode ? "ok" : "fail", mode ? `Definida, modo ${mode === "live" ? "REAL" : "PRUEBAS"}.` : "STRIPE_SECRET_KEY no definida o con formato desconocido.");
  add("whsecret", "Secreto del webhook (STRIPE_WEBHOOK_SECRET)", env.STRIPE_WEBHOOK_SECRET?.startsWith("whsec_") ? "ok" : "fail", env.STRIPE_WEBHOOK_SECRET?.startsWith("whsec_") ? "Definido. Debe ser el del endpoint del MISMO modo que la clave." : "Falta o no empieza por whsec_: ningún evento se acepta y el plan no se activa.");
  add("service", "Clave de servicio de Supabase", db ? "ok" : "fail", db ? "Definida." : "SUPABASE_SERVICE_ROLE_KEY no definida: el webhook no puede guardar la suscripción.");

  if (s) {
    // Todas las lecturas en paralelo, con tiempo límite corto y sin reintentos: la página del admin no se cuelga si Stripe va lento.
    const opts = { timeout: 5000, maxNetworkRetries: 0 };
    const results: BillingCheck[][] = await Promise.all([
      ...priceTargets(input.founderOffers ?? []).map((t) => checkPrice(s, t, input.shownCents, opts)),
      checkTax(s, env.STRIPE_TAX_RATE_IVA, opts),
      checkWebhook(s, siteUrl, opts),
    ]);
    for (const r of results) checks.push(...r);
  }

  if (db) {
    // Migración de cobros aplicada.
    const { error: tableErr } = await db.from("stripe_webhook_events").select("event_id", { head: true, count: "exact" }).limit(1);
    const { error: colErr } = await db.from("subscriptions").select("pending_plan,reconciled_at,billing_interval", { head: true }).limit(1);
    if (tableErr || colErr) add("migration", "Migraciones de cobros (core y 20261201001500)", "fail", "Falta en la base de datos: el webhook falla al registrar cada evento y el plan no se activa.");
    else {
      add("migration", "Migraciones de cobros (core y 20261201001500)", "ok", "Aplicada.");
      const since = new Date(now.getTime() - 7 * 86_400_000).toISOString();
      const { data: recent } = await db.from("stripe_webhook_events").select("type,status,last_error,received_at").gte("received_at", since).order("received_at", { ascending: false }).limit(200);
      const rows = (recent ?? []) as { type: string; status: string; last_error: string | null; received_at: string }[];
      const failed = rows.filter((r) => r.status === "failed");
      const stuckBefore = now.getTime() - 15 * 60_000;
      const stuck = rows.filter((r) => (r.status === "received" || r.status === "processing") && new Date(r.received_at).getTime() < stuckBefore);
      if (rows.length === 0) add("events", "Eventos recibidos (7 días)", "warn", "No ha llegado ningún evento de Stripe: si alguien ha pagado, el webhook no está llegando (URL, modo o secreto).");
      else if (failed.length) add("events", "Eventos recibidos (7 días)", "fail", `${failed.length} de ${rows.length} fallidos. Último: ${failed[0].type} — ${failed[0].last_error ?? "sin detalle"}. Reprocésalos en Suscripciones.`);
      else if (stuck.length) add("events", "Eventos recibidos (7 días)", "warn", `${stuck.length} de ${rows.length} siguen sin procesar tras 15 minutos (último: ${stuck[0].type}). Reprocésalos en Suscripciones.`);
      else if (rows.some((r) => r.status !== "processed")) add("events", "Eventos recibidos (7 días)", "ok", `${rows.length} recibidos; los más recientes aún se están procesando.`);
      else add("events", "Eventos recibidos (7 días)", "ok", `${rows.length} procesados sin errores.`);
    }
  }
  return checks;
}

type ReqOpts = { timeout: number; maxNetworkRetries: number };
interface PriceTarget {
  plan: PlanId;
  interval: Interval;
  key: string;
  name: string;
  /** Céntimos fijados para el fundador; null = Price normal (se compara con el precio mostrado). */
  founderCents: number | null;
}

/** Prices que deben existir: los normales de cada plan en línea y, si hay oferta de fundador con importe, también el de fundador. */
function priceTargets(offers: readonly FounderOffer[]): PriceTarget[] {
  const out: PriceTarget[] = [];
  for (const plan of SELF_SERVE_PLANS) {
    for (const interval of ["monthly", "yearly"] as const) {
      const base = `${PLANS.find((p) => p.id === plan)?.name ?? plan} ${interval === "monthly" ? "mensual" : "anual"}`;
      const key = lookupKeyFor(plan, interval);
      if (key) out.push({ plan, interval, key, name: base, founderCents: null });
      const offer = offers.find((o) => o.plan === plan);
      const cents = offer ? (interval === "monthly" ? offer.monthlyCents : offer.yearlyCents) : null;
      const founderKey = lookupKeyFor(plan, interval, { founder: true });
      if (cents !== null && founderKey) out.push({ plan, interval, key: founderKey, name: `${base} (fundador)`, founderCents: cents });
    }
  }
  return out;
}

async function checkPrice(s: Stripe, t: PriceTarget, shownCents: DiagnosticsInput["shownCents"], opts: ReqOpts): Promise<BillingCheck[]> {
  const id = `price-${t.key}`;
  const label = `Precio ${t.name}`;
  try {
    const [list, shown] = await Promise.all([s.prices.list({ lookup_keys: [t.key], active: true, limit: 1 }, opts), t.founderCents ?? shownCents(t.plan, t.interval)]);
    const price = list.data[0];
    if (!price) return [{ id, label, status: "fail", detail: `No hay ningún Price activo con lookup_key «${t.key}»: no se puede contratar. Ejecuta scripts/stripe-setup.mjs.` }];
    const problems: string[] = [];
    if (price.currency !== "eur") problems.push(`moneda ${price.currency}`);
    if (price.recurring?.interval !== stripeInterval(t.interval)) problems.push(`periodo ${price.recurring?.interval ?? "único"}`);
    if (shown !== null && price.unit_amount !== shown) problems.push(`importe ${(price.unit_amount ?? 0) / 100} € frente a ${shown / 100} € mostrados`);
    if (planOfPrice(price) !== t.plan) problems.push("no se reconoce como este plan");
    if (problems.length) return [{ id, label, status: "fail", detail: `${problems.join("; ")}: el checkout se niega a cobrar.` }];
    if (price.metadata?.app_plan !== t.plan) return [{ id, label, status: "warn", detail: "Correcto, pero sin metadata app_plan: si se cambia su lookup_key, las suscripciones no se reconocerían. Repite scripts/stripe-setup.mjs." }];
    return [{ id, label, status: "ok", detail: `${(price.unit_amount ?? 0) / 100} € + IVA, ${price.livemode ? "modo real" : "modo pruebas"}.` }];
  } catch (e) {
    return [{ id, label, status: "fail", detail: `No se pudo leer de Stripe: ${msg(e)}` }];
  }
}

async function checkTax(s: Stripe, rateId: string | undefined, opts: ReqOpts): Promise<BillingCheck[]> {
  const label = "IVA (STRIPE_TAX_RATE_IVA)";
  if (!rateId) return [{ id: "tax", label, status: "fail", detail: "No definido: no se puede cobrar (se cobraría sin el IVA que se muestra). Crea un tipo del 21 % no incluido en Stripe y pon su txr_ en la variable." }];
  try {
    const rate = await s.taxRates.retrieve(rateId, {}, opts);
    const good = rate.active && Number(rate.percentage) === 21 && !rate.inclusive;
    return [{ id: "tax", label, status: good ? "ok" : "fail", detail: good ? "21 % añadido al precio." : `Tipo ${rate.percentage} %, ${rate.inclusive ? "incluido" : "añadido"}, ${rate.active ? "activo" : "INACTIVO"}.` }];
  } catch (e) {
    return [{ id: "tax", label, status: "fail", detail: `No existe en esta cuenta o modo: ${msg(e)}` }];
  }
}

async function checkWebhook(s: Stripe, siteUrl: string, opts: ReqOpts): Promise<BillingCheck[]> {
  const label = "Webhook de Stripe";
  const target = `${siteUrl.replace(/\/$/, "")}/api/stripe/webhook`;
  try {
    const endpoints = (await s.webhookEndpoints.list({ limit: 100 }, opts)).data;
    const mine = endpoints.filter((w) => w.url.replace(/\/$/, "") === target);
    if (mine.length === 0) return [{ id: "webhook", label, status: "fail", detail: `No hay endpoint apuntando a ${target} en este modo (hay: ${endpoints.map((w) => w.url).join(", ") || "ninguno"}). Sin él el pago no activa el plan.` }];
    const w = mine[0];
    const missing = w.enabled_events.includes("*") ? [] : REQUIRED_EVENTS.filter((e) => !w.enabled_events.includes(e));
    if (w.status !== "enabled") return [{ id: "webhook", label, status: "fail", detail: `El endpoint está «${w.status}»: actívalo en el Dashboard.` }];
    if (missing.length) return [{ id: "webhook", label, status: "fail", detail: `Faltan eventos: ${missing.join(", ")}. Repite scripts/stripe-setup.mjs.` }];
    if (mine.length > 1) return [{ id: "webhook", label, status: "warn", detail: `Hay ${mine.length} endpoints con la misma URL: cada uno firma con su secreto y solo uno coincidirá. Deja uno.` }];
    return [{ id: "webhook", label, status: "ok", detail: `Activo, ${w.enabled_events.length} eventos.` }];
  } catch (e) {
    return [{ id: "webhook", label, status: "warn", detail: `La clave no puede leer los webhooks (${msg(e)}). Revísalo en el Dashboard: URL ${target}.` }];
  }
}
