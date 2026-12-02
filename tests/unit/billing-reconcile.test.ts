/**
 * Conciliación periódica con Stripe (src/server/billing/reconcile.ts): informe de discrepancias, reparación, sin duplicar el informe,
 * una sola ejecución a la vez y autenticación del cron. Stripe simulado.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type Stripe from "stripe";
import { describe, expect, it, vi } from "vitest";
import { cronAuthorised, diffState, ReconcileBusyError, reconcileSubscriptions, type LocalRow } from "@/server/billing/reconcile";
import { claimStripeEventHandler, FakeDb } from "./helpers/fake-supabase";

const NOW = new Date("2026-12-02T10:00:00Z");
const PERIOD_END = Math.floor(new Date("2026-12-31T00:00:00Z").getTime() / 1000);
const PERIOD_ISO = new Date(PERIOD_END * 1000).toISOString();

const price = (lookup: string, amount: number, interval: "month" | "year" = "month") => ({ id: `price_${lookup}`, lookup_key: lookup, unit_amount: amount, currency: "eur", recurring: { interval } });
function sub(id: string, lookup: string, over: Record<string, unknown> = {}): Stripe.Subscription {
  return { id, customer: "cus_1", status: "active", cancel_at_period_end: false, cancel_at: null, schedule: null, items: { data: [{ id: "si_1", quantity: 1, current_period_end: PERIOD_END, price: price(lookup, lookup.startsWith("pro") ? 1990 : 990), tax_rates: [] }] }, ...over } as unknown as Stripe.Subscription;
}

const localRow = (over: Record<string, unknown> = {}) => ({
  user_id: "u1",
  plan: "digital",
  status: "active",
  stripe_customer_id: "cus_1",
  stripe_subscription_id: "sub_1",
  current_period_end: PERIOD_ISO,
  cancel_at_period_end: false,
  billing_interval: "month",
  reconciled_at: null,
  ...over,
});

function setup(rows: Record<string, unknown>[], remote: Record<string, Stripe.Subscription | Error>, listed: Stripe.Subscription[] = []) {
  const db = new FakeDb().on("claim_stripe_event", claimStripeEventHandler(() => NOW));
  db.seed("subscriptions", rows);
  const stripe = {
    subscriptions: {
      retrieve: vi.fn(async (id: string) => {
        const r = remote[id];
        if (!r) throw Object.assign(new Error("No such subscription"), { code: "resource_missing" });
        if (r instanceof Error) throw r;
        return r;
      }),
      list: vi.fn(async () => ({ data: listed })),
    },
    events: { retrieve: vi.fn() },
  } as unknown as Stripe;
  const deps = { stripe, db: db as unknown as SupabaseClient, now: () => NOW };
  return { db, deps, stripe };
}

describe("diffState", () => {
  const base: LocalRow = { user_id: "u", plan: "digital", status: "active", stripe_customer_id: "c", stripe_subscription_id: "sub_1", current_period_end: PERIOD_ISO, cancel_at_period_end: false, billing_interval: "month" };
  const same = { plan: "digital" as const, status: "active", stripe_subscription_id: "sub_1", current_period_end: PERIOD_ISO, cancel_at_period_end: false, billing_interval: "month" as const };
  it("sin diferencias no hay nada que informar", () => expect(diffState(base, same)).toEqual([]));
  it("lista cada campo que difiere con su valor local y el de Stripe", () => {
    const d = diffState(base, { ...same, plan: "pro", cancel_at_period_end: true, current_period_end: "2027-01-31T00:00:00.000Z" });
    expect(d.map((x) => x.field)).toEqual(["plan", "current_period_end", "cancel_at_period_end"]);
    expect(d[0]).toEqual({ field: "plan", local: "digital", stripe: "pro" });
  });
  it("una fila antigua sin periodo de cobro no cuenta como desajuste", () => expect(diffState({ ...base, billing_interval: null }, same)).toEqual([]));
});

describe("conciliación", () => {
  it("sin diferencias: informe limpio y marca de comprobación", async () => {
    const { db, deps } = setup([localRow()], { sub_1: sub("sub_1", "digital_monthly") });
    const r = await reconcileSubscriptions(deps, { trigger: "cron", repair: true });
    expect(r).toMatchObject({ status: "ok", checked: 1, discrepancies: 0, repaired: 0, errors: 0 });
    expect(db.table("subscriptions")[0].reconciled_at).toBe(NOW.toISOString());
    expect(db.table("billing_reconciliation_runs")[0]).toMatchObject({ status: "ok", checked: 1, finished_at: NOW.toISOString() });
    expect(db.table("billing_discrepancies")).toHaveLength(0);
  });

  it("un desajuste de plan se informa y, con reparación, se corrige con lo que dice Stripe", async () => {
    const { db, deps } = setup([localRow({ plan: "digital" })], { sub_1: sub("sub_1", "pro_monthly") });
    const r = await reconcileSubscriptions(deps, { trigger: "admin", repair: true, adminId: "admin-1" });
    expect(r).toMatchObject({ status: "ok", discrepancies: 1, repaired: 1 });
    expect(db.table("subscriptions")[0]).toMatchObject({ plan: "pro", status: "active" });
    expect(db.table("billing_discrepancies")[0]).toMatchObject({ kind: "state_mismatch", status: "repaired", stripe_customer_id: "cus_1", user_id: "u1" });
    expect(db.table("billing_reconciliation_runs")[0]).toMatchObject({ trigger: "admin", admin_id: "admin-1", repair: true });
  });

  it("solo informar no cambia nada, no duplica el informe en la siguiente pasada y se cierra al reparar", async () => {
    const { db, deps } = setup([localRow({ cancel_at_period_end: false })], { sub_1: sub("sub_1", "digital_monthly", { cancel_at_period_end: true }) });
    const r1 = await reconcileSubscriptions(deps, { trigger: "cron", repair: false });
    expect(r1).toMatchObject({ status: "discrepancies", discrepancies: 1, repaired: 0 });
    expect(db.table("subscriptions")[0].cancel_at_period_end).toBe(false);
    await reconcileSubscriptions(deps, { trigger: "cron", repair: false });
    expect(db.table("billing_discrepancies")).toHaveLength(1);
    expect(db.table("billing_discrepancies")[0].status).toBe("open");

    const r3 = await reconcileSubscriptions(deps, { trigger: "cron", repair: true });
    expect(r3.repaired).toBe(1);
    expect(db.table("subscriptions")[0].cancel_at_period_end).toBe(true);
    expect(db.table("billing_discrepancies")).toHaveLength(1);
    expect(db.table("billing_discrepancies")[0]).toMatchObject({ status: "repaired", resolved_at: NOW.toISOString() });
  });

  it("un desajuste abierto que Stripe y la base ya no tienen se da por resuelto solo", async () => {
    const { db, deps } = setup([localRow()], { sub_1: sub("sub_1", "digital_monthly") });
    db.seed("billing_discrepancies", [{ id: "d1", run_id: "old", stripe_customer_id: "cus_1", kind: "state_mismatch", status: "open", detail: {} }]);
    await reconcileSubscriptions(deps, { trigger: "cron", repair: true });
    expect(db.table("billing_discrepancies")[0]).toMatchObject({ status: "repaired", resolved_at: NOW.toISOString() });
  });

  it("Stripe tiene una suscripción viva que aquí no consta: se informa y se recupera", async () => {
    const { db, deps } = setup([localRow({ plan: "free", stripe_subscription_id: null, current_period_end: null, billing_interval: null })], { sub_9: sub("sub_9", "pro_monthly") }, [sub("sub_9", "pro_monthly")]);
    const r = await reconcileSubscriptions(deps, { trigger: "cron", repair: true });
    expect(r).toMatchObject({ discrepancies: 1, repaired: 1 });
    expect(db.table("billing_discrepancies")[0]).toMatchObject({ kind: "missing_local", stripe_subscription_id: "sub_9" });
    expect(db.table("subscriptions")[0]).toMatchObject({ plan: "pro", stripe_subscription_id: "sub_9" });
  });

  it("un cliente sin suscripción en ningún lado no genera nada", async () => {
    const { deps, db } = setup([localRow({ plan: "free", stripe_subscription_id: null, current_period_end: null, billing_interval: null })], {}, [sub("sub_x", "pro_monthly", { status: "canceled" })]);
    expect((await reconcileSubscriptions(deps, { trigger: "cron", repair: true })).discrepancies).toBe(0);
    expect(db.table("subscriptions")[0].plan).toBe("free");
  });

  it("una suscripción local que Stripe no conoce vuelve al plan gratuito", async () => {
    const { db, deps } = setup([localRow()], {});
    const r = await reconcileSubscriptions(deps, { trigger: "cron", repair: true });
    expect(r).toMatchObject({ discrepancies: 1, repaired: 1 });
    expect(db.table("billing_discrepancies")[0].kind).toBe("orphan_local");
    expect(db.table("subscriptions")[0]).toMatchObject({ plan: "free", status: "canceled", stripe_subscription_id: null });
  });

  it("un fallo de Stripe con una suscripción no frena las demás", async () => {
    const { db, deps } = setup(
      [localRow({ user_id: "u1", stripe_customer_id: "cus_1", stripe_subscription_id: "sub_1" }), localRow({ user_id: "u2", stripe_customer_id: "cus_2", stripe_subscription_id: "sub_2", plan: "free" })],
      { sub_1: new Error("Stripe 500"), sub_2: sub("sub_2", "pro_monthly", { customer: "cus_2" }) },
    );
    const r = await reconcileSubscriptions(deps, { trigger: "cron", repair: true });
    expect(r).toMatchObject({ checked: 1, errors: 1, repaired: 1 });
    expect(db.table("subscriptions")[1].plan).toBe("pro");
    expect(db.table("billing_reconciliation_runs")[0].error).toMatch(/1 suscripciones no se pudieron comprobar/);
  });

  it("también reprocesa los eventos fallidos", async () => {
    const { db, deps, stripe } = setup([localRow()], { sub_1: sub("sub_1", "digital_monthly") });
    db.seed("stripe_webhook_events", [{ event_id: "evt_1", type: "customer.updated", status: "failed", attempts: 1, updated_at: new Date(NOW.getTime() - 3_600_000).toISOString(), stripe_created_at: "2026-12-01T00:00:00Z" }]);
    (stripe.events.retrieve as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ id: "evt_1", type: "customer.updated", created: 1_700_000_000, data: { object: { customer: "cus_1" } } });
    const r = await reconcileSubscriptions(deps, { trigger: "cron", repair: true });
    expect(r.events).toMatchObject({ retried: 1, succeeded: 1 });
    expect(db.table("stripe_webhook_events")[0].status).toBe("processed");
    expect(db.table("billing_reconciliation_runs")[0].events_retried).toBe(1);
  });

  it("no se solapan dos conciliaciones; una abandonada hace más de 10 minutos no bloquea", async () => {
    const { db, deps } = setup([localRow()], { sub_1: sub("sub_1", "digital_monthly") });
    db.seed("billing_reconciliation_runs", [{ id: "r0", status: "running", started_at: new Date(NOW.getTime() - 60_000).toISOString() }]);
    await expect(reconcileSubscriptions(deps, { trigger: "cron", repair: true })).rejects.toBeInstanceOf(ReconcileBusyError);
    db.table("billing_reconciliation_runs")[0].started_at = new Date(NOW.getTime() - 30 * 60_000).toISOString();
    expect((await reconcileSubscriptions(deps, { trigger: "cron", repair: true })).status).toBe("ok");
    expect(db.table("billing_reconciliation_runs")[0]).toMatchObject({ status: "error", error: "abandonada" });
  });
});

describe("autenticación del cron", () => {
  const secret = "s".repeat(32);
  it("solo pasa con el secreto exacto", () => {
    expect(cronAuthorised(`Bearer ${secret}`, secret)).toBe(true);
    expect(cronAuthorised(`bearer ${secret}`, secret)).toBe(true);
    expect(cronAuthorised(`Bearer ${secret}x`, secret)).toBe(false);
    expect(cronAuthorised("Bearer otro", secret)).toBe(false);
    expect(cronAuthorised(null, secret)).toBe(false);
  });
  it("sin secreto configurado (o corto) nadie pasa, ni con la cabecera vacía", () => {
    expect(cronAuthorised("Bearer ", undefined)).toBe(false);
    expect(cronAuthorised("", "")).toBe(false);
    expect(cronAuthorised("Bearer corto", "corto")).toBe(false);
  });
});
