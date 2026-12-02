/**
 * Rutas de Stripe: el webhook verifica la firma de verdad (SDK real, sin red), es idempotente ante entregas repetidas y deja el evento
 * reprocesable si falla; el cron de conciliación exige su secreto. Base de datos y llamadas a la API de Stripe simuladas.
 */
import Stripe from "stripe";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { claimStripeEventHandler, FakeDb } from "./helpers/fake-supabase";

const state = vi.hoisted(() => ({ db: null as unknown, stripe: null as unknown }));
vi.mock("@/lib/supabase/server", () => ({ createServiceClient: () => state.db }));
vi.mock("@/server/billing/stripe", () => ({ CHECKOUT_INTEGRATION_ID: "x", stripe: () => state.stripe }));

import { POST as webhook } from "@/app/api/stripe/webhook/route";
import { POST as reconcile } from "@/app/api/stripe/reconcile/route";

const SECRET = "whsec_test_secret_for_unit_tests";
const real = new Stripe("sk_test_unit_tests_only");
const retrieve = vi.fn();
let db: FakeDb;

function payload(id: string, over: Record<string, unknown> = {}): string {
  return JSON.stringify({ id, object: "event", api_version: "2026-11-18.endive", created: Math.floor(Date.now() / 1000), type: "customer.subscription.updated", data: { object: { id: "sub_1", customer: "cus_1" } }, ...over });
}
function signed(body: string, secret = SECRET, timestamp?: number): Request {
  const header = real.webhooks.generateTestHeaderString({ payload: body, secret, ...(timestamp ? { timestamp } : {}) });
  return new Request("http://localhost/api/stripe/webhook", { method: "POST", body, headers: { "stripe-signature": header } });
}
const sub = (lookup: string) => ({ id: "sub_1", customer: "cus_1", status: "active", cancel_at_period_end: false, cancel_at: null, schedule: null, items: { data: [{ id: "si_1", current_period_end: 1_900_000_000, price: { id: "p", lookup_key: lookup, unit_amount: 1990, currency: "eur", recurring: { interval: "month" } } }] } });

beforeEach(() => {
  vi.stubEnv("STRIPE_WEBHOOK_SECRET", SECRET);
  db = new FakeDb().on("claim_stripe_event", claimStripeEventHandler());
  db.seed("subscriptions", [{ user_id: "u1", plan: "free", status: "active", stripe_customer_id: "cus_1", stripe_subscription_id: null }]);
  state.db = db;
  retrieve.mockReset().mockResolvedValue(sub("pro_monthly"));
  state.stripe = Object.assign(Object.create(real), { subscriptions: { retrieve, list: vi.fn(async () => ({ data: [] })) }, webhooks: real.webhooks });
});
afterEach(() => vi.unstubAllEnvs());

describe("webhook de Stripe", () => {
  it("sin firma, o sin secreto configurado, no procesa nada", async () => {
    const res = await webhook(new Request("http://localhost/api/stripe/webhook", { method: "POST", body: payload("evt_1") }));
    expect(res.status).toBe(503);
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", "");
    expect((await webhook(signed(payload("evt_1")))).status).toBe(503);
    expect(db.table("stripe_webhook_events")).toHaveLength(0);
  });

  it("una firma inválida (otro secreto, cuerpo alterado o fecha vieja) se rechaza y no deja rastro", async () => {
    expect((await webhook(signed(payload("evt_2"), "whsec_otro_secreto_distinto"))).status).toBe(400);
    const good = signed(payload("evt_2"));
    const tampered = new Request(good.url, { method: "POST", headers: good.headers, body: payload("evt_2", { type: "invoice.paid" }) });
    expect((await webhook(tampered)).status).toBe(400);
    expect((await webhook(signed(payload("evt_2"), SECRET, Math.floor(Date.now() / 1000) - 3600))).status).toBe(400);
    expect(db.table("stripe_webhook_events")).toHaveLength(0);
    expect(retrieve).not.toHaveBeenCalled();
  });

  it("un evento firmado se aplica y la entrega repetida no se vuelve a aplicar", async () => {
    const body = payload("evt_3");
    const r1 = await webhook(signed(body));
    expect(r1.status).toBe(200);
    expect(await r1.json()).toEqual({ received: true });
    expect(db.table("subscriptions")[0]).toMatchObject({ plan: "pro", stripe_subscription_id: "sub_1" });
    const r2 = await webhook(signed(body));
    expect(r2.status).toBe(200);
    expect(await r2.json()).toEqual({ received: true, duplicate: true });
    expect(retrieve).toHaveBeenCalledTimes(1);
  });

  it("si falla devuelve 500 (Stripe reintenta), queda «failed» y el reintento lo procesa", async () => {
    retrieve.mockRejectedValueOnce(new Error("Stripe 503"));
    const body = payload("evt_4");
    expect((await webhook(signed(body))).status).toBe(500);
    expect(db.table("stripe_webhook_events")[0]).toMatchObject({ status: "failed", last_error: "Stripe 503" });
    expect((await webhook(signed(body))).status).toBe(200);
    expect(db.table("stripe_webhook_events")[0]).toMatchObject({ status: "processed", attempts: 2 });
    expect(db.table("subscriptions")[0].plan).toBe("pro");
  });

  it("un cuerpo enorme se rechaza antes de leerlo", async () => {
    const big = "x".repeat(600 * 1024);
    const res = await webhook(new Request("http://localhost/api/stripe/webhook", { method: "POST", body: big, headers: { "stripe-signature": "t=1,v1=x", "content-length": String(big.length) } }));
    expect(res.status).toBe(413);
  });
});

describe("cron de conciliación", () => {
  const call = (auth?: string) => reconcile(new Request("http://localhost/api/stripe/reconcile", { method: "POST", headers: auth ? { authorization: auth } : {} }));

  it("sin secreto configurado o con uno equivocado, 401", async () => {
    expect((await call()).status).toBe(401);
    expect((await call("Bearer cualquiera")).status).toBe(401);
    vi.stubEnv("BILLING_CRON_SECRET", "c".repeat(32));
    expect((await call("Bearer " + "d".repeat(32))).status).toBe(401);
    expect(db.table("billing_reconciliation_runs")).toHaveLength(0);
  });

  it("con el secreto concilia y repara", async () => {
    vi.stubEnv("BILLING_CRON_SECRET", "c".repeat(32));
    db.table("subscriptions")[0].stripe_subscription_id = "sub_1";
    const res = await call("Bearer " + "c".repeat(32));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, status: "ok", checked: 1, discrepancies: 1, repaired: 1 });
    expect(db.table("subscriptions")[0].plan).toBe("pro");
    expect(db.table("billing_reconciliation_runs")[0]).toMatchObject({ trigger: "cron", repair: true, status: "ok" });
  });

  it("con ?repair=0 solo informa", async () => {
    vi.stubEnv("BILLING_CRON_SECRET", "c".repeat(32));
    db.table("subscriptions")[0].stripe_subscription_id = "sub_1";
    const res = await reconcile(new Request("http://localhost/api/stripe/reconcile?repair=0", { method: "POST", headers: { authorization: "Bearer " + "c".repeat(32) } }));
    expect(await res.json()).toMatchObject({ status: "discrepancies", discrepancies: 1, repaired: 0 });
    expect(db.table("subscriptions")[0].plan).toBe("free");
  });
});
