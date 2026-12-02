/**
 * Webhook de Stripe y reproceso (src/server/billing/events.ts): idempotencia con eventos duplicados y desordenados, eventos fallidos
 * reprocesables con espera creciente, eventos que Stripe ya no guarda y reflejo del fundador. Sin Stripe real: cliente simulado.
 */
import type Stripe from "stripe";
import { describe, expect, it, vi } from "vitest";
import { isRetryDue, MAX_AUTO_ATTEMPTS, processStripeEvent, retryDelayMs, retryPendingEvents } from "@/server/billing/events";
import { expectedState, pendingFromSchedule } from "@/server/billing/sync";
import { claimStripeEventHandler, FakeDb } from "./helpers/fake-supabase";
import type { SupabaseClient } from "@supabase/supabase-js";

const NOW = new Date("2026-12-02T10:00:00Z");
const PERIOD_END = Math.floor(new Date("2026-12-31T00:00:00Z").getTime() / 1000);

function price(lookup: string, amount: number, interval: "month" | "year" = "month") {
  return { id: `price_${lookup}`, lookup_key: lookup, unit_amount: amount, currency: "eur", recurring: { interval } };
}

function sub(over: Record<string, unknown> = {}, p = price("digital_monthly", 990)): Stripe.Subscription {
  return {
    id: "sub_1",
    customer: "cus_1",
    status: "active",
    cancel_at_period_end: false,
    cancel_at: null,
    schedule: null,
    items: { data: [{ id: "si_1", quantity: 1, current_period_end: PERIOD_END, price: p, tax_rates: [] }] },
    ...over,
  } as unknown as Stripe.Subscription;
}

function event(id: string, type: string, object: unknown, created = 1_700_000_000): Stripe.Event {
  return { id, type, created, data: { object } } as unknown as Stripe.Event;
}

function setup(current: Stripe.Subscription | (() => Stripe.Subscription)) {
  const db = new FakeDb().on("claim_stripe_event", claimStripeEventHandler(() => NOW));
  db.seed("subscriptions", [{ user_id: "u1", plan: "free", status: "active", stripe_customer_id: "cus_1", stripe_subscription_id: null, current_period_end: null, cancel_at_period_end: false }]);
  const retrieve = vi.fn(async () => (typeof current === "function" ? current() : current));
  const eventsRetrieve = vi.fn(async (id: string) => db.table("__events").find((e) => (e as unknown as Stripe.Event).id === id) as unknown as Stripe.Event);
  const stripe = { subscriptions: { retrieve }, events: { retrieve: eventsRetrieve }, checkout: { sessions: { listLineItems: vi.fn() } } } as unknown as Stripe;
  const deps = { stripe, db: db as unknown as SupabaseClient, now: () => NOW };
  return { db, deps, retrieve, eventsRetrieve, row: () => db.table("subscriptions")[0] };
}

describe("webhook idempotente", () => {
  it("un evento duplicado no se aplica dos veces", async () => {
    const { deps, retrieve, row } = setup(sub({}, price("pro_monthly", 1990)));
    const e = event("evt_1", "customer.subscription.updated", { id: "sub_1", customer: "cus_1" });
    expect((await processStripeEvent(deps, e)).outcome).toBe("processed");
    expect(row().plan).toBe("pro");
    expect((await processStripeEvent(deps, e)).outcome).toBe("duplicate");
    expect(retrieve).toHaveBeenCalledTimes(1);
  });

  it("una entrega simultánea del mismo evento queda «en curso» (no se procesa a la vez)", async () => {
    const { deps, db } = setup(sub());
    db.seed("stripe_webhook_events", [{ event_id: "evt_busy", type: "x", status: "processing", attempts: 1, updated_at: NOW.toISOString() }]);
    expect((await processStripeEvent(deps, event("evt_busy", "customer.subscription.updated", { id: "sub_1", customer: "cus_1" }))).outcome).toBe("in_progress");
  });

  it("eventos desordenados: manda el estado actual de Stripe, no el del evento viejo", async () => {
    // Stripe ya está en Pro; llega primero el evento nuevo y después uno viejo cuyo objeto decía Digital.
    const { deps, row } = setup(sub({}, price("pro_monthly", 1990)));
    const nuevo = event("evt_new", "customer.subscription.updated", sub({}, price("pro_monthly", 1990)), 1_700_000_200);
    const viejo = event("evt_old", "customer.subscription.updated", sub({}, price("digital_monthly", 990)), 1_700_000_100);
    await processStripeEvent(deps, nuevo);
    await processStripeEvent(deps, viejo);
    expect(row().plan).toBe("pro");
    expect(row().stripe_subscription_id).toBe("sub_1");
  });

  it("la baja tardía de una suscripción ya sustituida no borra la vigente", async () => {
    const { deps, row } = setup(sub({ id: "sub_new" }, price("pro_monthly", 1990)));
    await processStripeEvent(deps, event("evt_a", "customer.subscription.created", { id: "sub_new", customer: "cus_1" }));
    expect(row().stripe_subscription_id).toBe("sub_new");
    const old = sub({ id: "sub_old", status: "canceled" });
    await processStripeEvent(deps, event("evt_b", "customer.subscription.deleted", old, 1_600_000_000));
    expect(row().plan).toBe("pro");
    expect(row().stripe_subscription_id).toBe("sub_new");
    expect(row().status).toBe("active");
  });

  it("la baja de la suscripción vigente vuelve al plan gratuito", async () => {
    const { deps, row } = setup(sub({ status: "canceled" }));
    row().stripe_subscription_id = "sub_1";
    row().plan = "digital";
    await processStripeEvent(deps, event("evt_del", "customer.subscription.deleted", sub({ status: "canceled" })));
    expect(row()).toMatchObject({ plan: "free", status: "canceled", stripe_subscription_id: null, current_period_end: null, billing_interval: null });
  });

  it("un fallo deja el evento «failed» con el motivo, sin datos personales", async () => {
    const { deps, db } = setup(() => {
      throw new Error("Stripe caído");
    });
    const r = await processStripeEvent(deps, event("evt_f", "customer.subscription.updated", { id: "sub_1", customer: "cus_1" }));
    expect(r.outcome).toBe("failed");
    const stored = db.table("stripe_webhook_events")[0];
    expect(stored).toMatchObject({ status: "failed", last_error: "Stripe caído", attempts: 1 });
  });
});

describe("reproceso de eventos fallidos", () => {
  it("espera creciente y tope de intentos automáticos", () => {
    expect(retryDelayMs(0)).toBe(60_000);
    expect(retryDelayMs(3)).toBe(8 * 60_000);
    expect(retryDelayMs(30)).toBe(6 * 3_600_000);
    const failed = (attempts: number, minutesAgo: number) => ({ event_id: "e", type: "t", status: "failed", attempts, updated_at: new Date(NOW.getTime() - minutesAgo * 60_000).toISOString() });
    expect(isRetryDue(failed(1, 1), NOW, false)).toBe(false); // espera de 2 min
    expect(isRetryDue(failed(1, 3), NOW, false)).toBe(true);
    expect(isRetryDue(failed(MAX_AUTO_ATTEMPTS, 10_000), NOW, false)).toBe(false);
    expect(isRetryDue(failed(MAX_AUTO_ATTEMPTS, 1), NOW, true)).toBe(true); // el botón del admin lo fuerza
    expect(isRetryDue({ ...failed(0, 20), status: "processing" }, NOW, false)).toBe(true); // atascado
    expect(isRetryDue({ ...failed(0, 5), status: "processing" }, NOW, false)).toBe(false);
    expect(isRetryDue({ ...failed(0, 99), status: "processed" }, NOW, true)).toBe(false);
  });

  it("un evento fallido se relee de Stripe por su id y se aplica", async () => {
    let healthy = false;
    const { deps, db, row, eventsRetrieve } = setup(() => {
      if (!healthy) throw new Error("Stripe caído");
      return sub({}, price("pro_monthly", 1990));
    });
    const e = event("evt_retry", "customer.subscription.updated", { id: "sub_1", customer: "cus_1" });
    db.seed("__events", [e as unknown as Record<string, unknown>]);
    expect((await processStripeEvent(deps, e)).outcome).toBe("failed");
    db.table("stripe_webhook_events")[0].updated_at = new Date(NOW.getTime() - 5 * 60_000).toISOString();

    healthy = true;
    const report = await retryPendingEvents(deps);
    expect(report).toMatchObject({ retried: 1, succeeded: 1, failed: 0 });
    expect(eventsRetrieve).toHaveBeenCalledWith("evt_retry");
    expect(db.table("stripe_webhook_events")[0]).toMatchObject({ status: "processed", last_error: null });
    expect(row().plan).toBe("pro");
    // Ya procesado: otra pasada no hace nada.
    expect(await retryPendingEvents(deps)).toMatchObject({ considered: 0, retried: 0 });
  });

  it("antes de que toque, el reproceso automático lo deja; el admin lo fuerza", async () => {
    const { deps, db } = setup(() => {
      throw new Error("sigue caído");
    });
    const e = event("evt_wait", "customer.subscription.updated", { id: "sub_1", customer: "cus_1" });
    db.seed("__events", [e as unknown as Record<string, unknown>]);
    await processStripeEvent(deps, e);
    db.table("stripe_webhook_events")[0].updated_at = NOW.toISOString();
    expect((await retryPendingEvents(deps)).retried).toBe(0);
    expect((await retryPendingEvents(deps, { force: true })).retried).toBe(1);
  });

  it("un evento que Stripe ya no conserva se da por cubierto por la conciliación", async () => {
    const { deps, db } = setup(sub());
    db.seed("stripe_webhook_events", [{ event_id: "evt_old", type: "invoice.paid", status: "failed", attempts: 2, updated_at: new Date(NOW.getTime() - 3_600_000).toISOString(), stripe_created_at: "2026-01-01T00:00:00Z" }]);
    (deps.stripe.events.retrieve as unknown as ReturnType<typeof vi.fn>).mockRejectedValueOnce(Object.assign(new Error("No such event"), { code: "resource_missing" }));
    const r = await retryPendingEvents(deps);
    expect(r.expired).toBe(1);
    expect(db.table("stripe_webhook_events")[0].status).toBe("processed");
    expect(String(db.table("stripe_webhook_events")[0].last_error)).toMatch(/conciliación/);
  });
});

describe("estado esperado de una suscripción", () => {
  it("plan, periodo y cancelación salen del Price y de Stripe (también con Price de fundador)", () => {
    expect(expectedState(sub({}, price("digital_yearly_founder", 6900, "year")))).toMatchObject({ plan: "digital", status: "active", billing_interval: "year", stripe_subscription_id: "sub_1", cancel_at_period_end: false });
    expect(expectedState(sub({ cancel_at_period_end: true }))).toMatchObject({ cancel_at_period_end: true });
    expect(expectedState(sub({ status: "incomplete_expired" }))).toMatchObject({ plan: "free", status: "canceled", stripe_subscription_id: null });
  });

  it("el cambio programado sale del tramo futuro con nuestra marca; sin ella, ninguno", () => {
    const schedule = (meta: Record<string, string> | null) =>
      ({ id: "sub_sched_1", phases: [{ start_date: 100, end_date: 200, metadata: null }, { start_date: 200, end_date: 300, metadata: meta }] }) as unknown as Stripe.SubscriptionSchedule;
    expect(pendingFromSchedule(schedule({ app_plan: "digital", app_interval: "month" }), 150)).toEqual({ plan: "digital", interval: "month", at: new Date(200_000).toISOString() });
    expect(pendingFromSchedule(schedule({ app_plan: "otro", app_interval: "month" }), 150)).toBeNull();
    expect(pendingFromSchedule(schedule(null), 150)).toBeNull();
    expect(pendingFromSchedule(schedule({ app_plan: "digital", app_interval: "month" }), 250)).toBeNull(); // ya entró
  });
});

describe("cliente fundador", () => {
  it("contratar con un Price de fundador lo marca y fija su precio sin pisar otros datos", async () => {
    const { deps, db } = setup(sub({}, price("digital_monthly_founder", 690)));
    db.seed("user_plan_overrides", [{ user_id: "u1", founder: false, locked_yearly_cents: 6900, note: "x" }]);
    await processStripeEvent(deps, event("evt_f1", "customer.subscription.created", { id: "sub_1", customer: "cus_1" }));
    expect(db.table("user_plan_overrides")[0]).toMatchObject({ founder: true, locked_monthly_cents: 690, locked_yearly_cents: 6900, note: "x" });
  });

  it("con un Price normal no se marca a nadie", async () => {
    const { deps, db } = setup(sub());
    await processStripeEvent(deps, event("evt_f2", "customer.subscription.created", { id: "sub_1", customer: "cus_1" }));
    expect(db.table("user_plan_overrides")).toHaveLength(0);
  });
});
