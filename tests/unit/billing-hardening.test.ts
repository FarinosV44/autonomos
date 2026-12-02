/**
 * Endurecimiento de la facturación tras la revisión de seguridad: Price de fundador antiguo sin lookup_key, bajada programada y
 * cancelación/subida (calendario), clave de idempotencia del calendario, fundador solo en la primera contratación, paquetes reembolsados
 * y eventos caducados, y fallo de sincronización tras cobrar. Stripe y base de datos simulados.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type Stripe from "stripe";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeDb, claimStripeEventHandler } from "./helpers/fake-supabase";

const fake = vi.hoisted(() => ({ db: null as unknown, stripe: null as unknown }));
vi.mock("@/lib/supabase/server", () => ({ createServiceClient: () => fake.db }));
vi.mock("@/server/billing/stripe", () => ({ CHECKOUT_INTEGRATION_ID: "x", stripe: () => fake.stripe }));

import { grantAddonFromSession } from "@/server/billing/addons";
import { clearPlanConfigCache } from "@/server/billing/entitlements";
import { MAX_AUTO_ATTEMPTS, processStripeEvent, retryPendingEvents } from "@/server/billing/events";
import { clearFounderCache, founderPriceCents, resolveSelfServePrice, type FounderOffer } from "@/server/billing/founder";
import { applyPlanChange, previewPlanChange } from "@/server/billing/plan-change";
import { isFounderPrice, planOfPrice } from "@/server/billing/plans";
import { reconcileSubscriptions } from "@/server/billing/reconcile";
import { isExhaustedOwnSchedule, savedPendingOf } from "@/server/billing/schedule";
import { cancelAtPeriodEnd, reactivate } from "@/server/billing/subscription";
import { expectedState, syncSubscription } from "@/server/billing/sync";

const NOW = new Date("2026-12-02T10:00:00Z");
const NOW_S = Math.floor(NOW.getTime() / 1000);
const PERIOD_END = Math.floor(new Date("2026-12-31T00:00:00Z").getTime() / 1000);

type PriceOver = { lookup_key?: string | null; metadata?: Record<string, string>; amount?: number; interval?: "month" | "year"; id?: string };
const mkPrice = (o: PriceOver = {}) => ({
  id: o.id ?? "price_x",
  lookup_key: o.lookup_key === undefined ? null : o.lookup_key,
  unit_amount: o.amount ?? 690,
  currency: "eur",
  recurring: { interval: o.interval ?? "month" },
  metadata: o.metadata ?? {},
});
// Fundador en el Price ANTIGUO tras volver a ejecutar stripe-setup con otro importe: transfer_lookup_key le quitó la lookup_key.
const oldFounder = mkPrice({ id: "price_old_founder", metadata: { app_plan: "digital", app_founder: "1" } });
const normal = (lookup: string, id: string, amount: number, interval: "month" | "year" = "month") => mkPrice({ id, lookup_key: lookup, amount, interval, metadata: { app_plan: lookup.split("_")[0] } });

function sub(price: unknown, over: Record<string, unknown> = {}): Stripe.Subscription {
  return {
    id: "sub_1",
    customer: "cus_1",
    status: "active",
    cancel_at_period_end: false,
    cancel_at: null,
    schedule: null,
    items: { data: [{ id: "si_1", quantity: 1, current_period_end: PERIOD_END, price, tax_rates: [{ id: "txr_1" }] }] },
    ...over,
  } as unknown as Stripe.Subscription;
}

function event(id: string, type: string, object: unknown): Stripe.Event {
  return { id, type, created: 1_700_000_000, data: { object } } as unknown as Stripe.Event;
}

const localRow = (over: Record<string, unknown> = {}) => ({
  user_id: "u1",
  plan: "digital",
  status: "active",
  stripe_customer_id: "cus_1",
  stripe_subscription_id: "sub_1",
  current_period_end: new Date(PERIOD_END * 1000).toISOString(),
  cancel_at_period_end: false,
  billing_interval: "month",
  reconciled_at: null,
  ...over,
});

let db: FakeDb;
beforeEach(() => {
  db = new FakeDb().on("claim_stripe_event", claimStripeEventHandler(() => NOW));
  fake.db = db;
  clearPlanConfigCache();
  clearFounderCache();
});

describe("1. Price antiguo de fundador (sin lookup_key) y Price no reconocido", () => {
  it("el plan sale de la metadata del Price; la lookup_key es solo el respaldo", () => {
    expect(planOfPrice(oldFounder)).toBe("digital");
    expect(planOfPrice({ lookup_key: "pro_yearly_founder", metadata: {} })).toBe("pro");
    expect(planOfPrice({ lookup_key: "digital_monthly", metadata: { app_plan: "pro" } })).toBe("pro");
    expect(planOfPrice(mkPrice())).toBeNull();
    expect(planOfPrice({ lookup_key: null, metadata: { app_plan: "free" } })).toBeNull();
    expect(isFounderPrice(oldFounder)).toBe(true);
    expect(isFounderPrice({ lookup_key: "digital_monthly_founder" })).toBe(true);
    expect(isFounderPrice(normal("digital_monthly", "p", 990))).toBe(false);
  });

  it("el estado esperado de un fundador en el Price antiguo es su plan (no «free»); un Price desconocido no tiene plan", () => {
    expect(expectedState(sub(oldFounder))).toMatchObject({ plan: "digital", status: "active", billing_interval: "month" });
    expect(expectedState(sub(mkPrice()))).toMatchObject({ plan: null, status: "active" });
    expect(expectedState(sub(mkPrice(), { status: "canceled" }))).toMatchObject({ plan: "free", status: "canceled" });
  });

  it("la conciliación con reparación NO baja a free a un fundador en el Price antiguo", async () => {
    db.seed("subscriptions", [localRow()]);
    const stripe = { subscriptions: { retrieve: vi.fn(async () => sub(oldFounder)), list: vi.fn() }, events: { retrieve: vi.fn() } };
    const r = await reconcileSubscriptions({ stripe: stripe as never, db: db as never, now: () => NOW }, { trigger: "cron", repair: true });
    expect(r.discrepancies).toBe(0);
    expect(db.table("subscriptions")[0]).toMatchObject({ plan: "digital", status: "active", stripe_subscription_id: "sub_1" });
  });

  it("un Price que no se reconoce nunca degrada una suscripción viva: se deja el plan y se marca la discrepancia", async () => {
    db.seed("subscriptions", [localRow({ plan: "pro" })]);
    const stripe = { subscriptions: { retrieve: vi.fn(async () => sub(mkPrice({ id: "price_raro" }))), list: vi.fn() }, events: { retrieve: vi.fn() } };
    const r = await reconcileSubscriptions({ stripe: stripe as never, db: db as never, now: () => NOW }, { trigger: "cron", repair: true });
    expect(r).toMatchObject({ status: "discrepancies", discrepancies: 1, repaired: 0 });
    expect(db.table("subscriptions")[0]).toMatchObject({ plan: "pro", status: "active" });
    const d = db.table("billing_discrepancies")[0];
    expect(d).toMatchObject({ kind: "state_mismatch", status: "open" });
    expect(JSON.stringify(d.detail)).toContain("unrecognized_price");
  });

  it("invoice.paid con un Price desconocido no cambia el plan y lo audita", async () => {
    db.seed("subscriptions", [localRow({ plan: "pro" })]);
    const stripe = { subscriptions: { retrieve: vi.fn(async () => sub(mkPrice({ id: "price_raro" }))) } };
    const e = event("evt_1", "invoice.paid", { id: "in_1", parent: { subscription_details: { subscription: "sub_1" } } });
    expect((await processStripeEvent({ stripe: stripe as never, db: db as never, now: () => NOW }, e)).outcome).toBe("processed");
    expect(db.table("subscriptions")[0].plan).toBe("pro");
    expect(db.table("audit_log").map((r) => r.action)).toContain("billing.price_unrecognized");
  });

  it("el cambio de plan funciona desde un fundador en el Price antiguo (no responde «unavailable»)", async () => {
    db.seed("subscriptions", [localRow()]);
    const stripe = {
      subscriptions: { retrieve: vi.fn(async () => sub(oldFounder)) },
      prices: { list: vi.fn(async ({ lookup_keys }: { lookup_keys: string[] }) => ({ data: [normal(lookup_keys[0], "price_pm", 1990)] })) },
      invoices: { createPreview: vi.fn(async () => ({ total: 1210, total_excluding_tax: 1000, lines: { data: [] } })) },
    };
    const p = await previewPlanChange({ stripe: stripe as never, db: db as never, now: () => NOW }, { supabase: db as never, userId: "u1", plan: "pro", interval: "monthly" });
    expect(p.kind).toBe("upgrade");
    expect(p.current).toEqual({ plan: "digital", interval: "monthly" });
  });
});

describe("2. calendario: cancelar y reactivar con una bajada programada", () => {
  const pendingSchedule = () => ({
    id: "sub_sched_1",
    status: "active",
    current_phase: { start_date: NOW_S - 86_400, end_date: PERIOD_END },
    phases: [
      { start_date: NOW_S - 86_400, end_date: PERIOD_END, metadata: null, items: [{ price: "price_pm", quantity: 1 }], discounts: [] },
      { start_date: PERIOD_END, end_date: PERIOD_END + 2_592_000, metadata: { app_plan: "digital", app_interval: "month" }, items: [{ price: "price_dm", quantity: 1 }], discounts: [] },
    ],
  });
  function stripeWithSchedule(scheduleId: string | null, opts: { updateFails?: boolean; metadata?: Record<string, string>; reprogramFails?: boolean } = {}) {
    const calls: string[] = [];
    let schedule: string | null = scheduleId;
    let cancelling = false;
    const current = () => sub(normal("pro_monthly", "price_pm", 1990), { cancel_at_period_end: cancelling, schedule: schedule ? pendingSchedule() : null, metadata: opts.metadata ?? {} });
    const stripe = {
      subscriptions: {
        retrieve: vi.fn(async () => current()),
        update: vi.fn(async (_id: string, params: Record<string, unknown>) => {
          calls.push("update");
          if (opts.updateFails) throw new Error("Stripe caído");
          cancelling = Boolean(params.cancel_at_period_end);
          return current();
        }),
      },
      subscriptionSchedules: {
        release: vi.fn(async () => {
          calls.push("release");
          schedule = null;
          return {};
        }),
        retrieve: vi.fn(async () => pendingSchedule()),
        create: vi.fn(async () => {
          calls.push("create");
          if (opts.reprogramFails) throw new Error("no se puede programar");
          schedule = "sub_sched_new";
          return { id: "sub_sched_new", current_phase: { start_date: NOW_S - 86_400, end_date: PERIOD_END }, phases: [] };
        }),
        update: vi.fn(async () => ({})),
      },
    };
    fake.stripe = stripe;
    return { stripe, calls };
  }

  it("cancelar libera el calendario ANTES de pedir cancelar al final del periodo", async () => {
    db.seed("subscriptions", [localRow({ plan: "pro", stripe_schedule_id: "sub_sched_1", pending_plan: "digital" })]);
    const { stripe, calls } = stripeWithSchedule("sub_sched_1");
    await cancelAtPeriodEnd("u1", "other", null);
    expect(calls).toEqual(["release", "update"]);
    expect(stripe.subscriptionSchedules.release).toHaveBeenCalledWith("sub_sched_1");
    expect(db.table("subscriptions")[0]).toMatchObject({ cancel_at_period_end: true, stripe_schedule_id: null, pending_plan: null });
  });

  it("cancelar guarda la bajada retirada en la metadata de la suscripción y lo avisa", async () => {
    db.seed("subscriptions", [localRow({ plan: "pro" })]);
    const { stripe } = stripeWithSchedule("sub_sched_1");
    await expect(cancelAtPeriodEnd("u1", "other", null)).resolves.toEqual({ droppedPending: true });
    const [, params] = stripe.subscriptions.update.mock.calls[0] as unknown as [string, { metadata: Record<string, string> }];
    expect(params.metadata).toEqual({ app_pending_plan: "digital", app_pending_interval: "month", app_pending_price: "price_dm" });
  });

  it("si la cancelación falla tras liberar el calendario, la bajada se vuelve a programar", async () => {
    db.seed("subscriptions", [localRow({ plan: "pro" })]);
    const { stripe, calls } = stripeWithSchedule("sub_sched_1", { updateFails: true });
    await expect(cancelAtPeriodEnd("u1", "other", null)).rejects.toThrow(/Stripe caído/);
    expect(calls).toEqual(["release", "update", "create"]);
    const [, params] = stripe.subscriptionSchedules.update.mock.calls[0] as unknown as [string, { phases: Record<string, unknown>[] }];
    expect(params.phases[1]).toMatchObject({ items: [{ price: "price_dm" }], metadata: { app_plan: "digital", app_interval: "month" } });
  });

  it("reactivar vuelve a programar la bajada guardada al cancelar y borra la metadata", async () => {
    db.seed("subscriptions", [localRow({ plan: "pro", cancel_at_period_end: true })]);
    const { stripe, calls } = stripeWithSchedule(null, { metadata: { app_pending_plan: "digital", app_pending_interval: "month", app_pending_price: "price_dm" } });
    await expect(reactivate("u1")).resolves.toEqual({ pending: "restored" });
    expect(calls).toEqual(["update", "create"]);
    const [, params] = stripe.subscriptions.update.mock.calls[0] as unknown as [string, Record<string, unknown>];
    expect(params).toMatchObject({ cancel_at_period_end: false, metadata: { app_pending_plan: "", app_pending_interval: "", app_pending_price: "" } });
  });

  it("si no se puede volver a programar, reactivar lo dice (pending: lost) y la suscripción sigue viva", async () => {
    db.seed("subscriptions", [localRow({ plan: "pro", cancel_at_period_end: true })]);
    stripeWithSchedule(null, { reprogramFails: true, metadata: { app_pending_plan: "digital", app_pending_interval: "month", app_pending_price: "price_dm" } });
    await expect(reactivate("u1")).resolves.toEqual({ pending: "lost" });
    await expect(reactivate("u1")).resolves.toEqual({ pending: "lost" });
  });

  it("reactivar sin bajada guardada no programa nada", async () => {
    db.seed("subscriptions", [localRow({ plan: "pro" })]);
    const { calls } = stripeWithSchedule(null);
    await expect(reactivate("u1")).resolves.toEqual({ pending: null });
    expect(calls).toEqual(["update"]);
  });

  it("reactivar libera el calendario si lo hubiera; sin calendario no libera nada", async () => {
    db.seed("subscriptions", [localRow({ plan: "pro" })]);
    const a = stripeWithSchedule("sub_sched_2");
    await reactivate("u1");
    expect(a.calls).toEqual(["release", "update"]);
    const b = stripeWithSchedule(null);
    await cancelAtPeriodEnd("u1", "other", null);
    expect(b.calls).toEqual(["update"]);
  });

  const phase = (start: number, end: number, meta: Record<string, string> | null) => ({ start_date: start, end_date: end, metadata: meta, items: [{ price: "price_dm", quantity: 1, tax_rates: [{ id: "txr_1" }] }] });
  const ours = { app_plan: "digital", app_interval: "month" };

  it("solo es un calendario agotado el nuestro, activo, en su último tramo", () => {
    const sch = (status: string, phases: unknown[]) => ({ id: "sub_sched_1", status, phases }) as unknown as Stripe.SubscriptionSchedule;
    expect(isExhaustedOwnSchedule(sch("active", [phase(NOW_S - 100, NOW_S - 50, null), phase(NOW_S - 50, NOW_S + 1000, ours)]), NOW_S)).toBe(true);
    // El tramo del plan nuevo aún no ha empezado: sigue la bajada programada.
    expect(isExhaustedOwnSchedule(sch("active", [phase(NOW_S - 100, NOW_S + 50, null), phase(NOW_S + 50, NOW_S + 5000, ours)]), NOW_S)).toBe(false);
    // Un calendario que no es nuestro (sin marca) o ya liberado no se toca.
    expect(isExhaustedOwnSchedule(sch("active", [phase(NOW_S - 100, NOW_S + 1000, null)]), NOW_S)).toBe(false);
    expect(isExhaustedOwnSchedule(sch("released", [phase(NOW_S - 50, NOW_S + 1000, ours)]), NOW_S)).toBe(false);
  });

  it("al empezar el tramo del plan nuevo, el webhook libera el calendario y resincroniza", async () => {
    db.seed("subscriptions", [localRow({ plan: "pro" })]);
    const schedule = { id: "sub_sched_1", status: "active", phases: [phase(NOW_S - 100, NOW_S - 50, null), phase(NOW_S - 50, NOW_S + 1000, ours)] };
    let released = false;
    const stripe = {
      subscriptions: { retrieve: vi.fn(async () => sub(normal("digital_monthly", "price_dm", 990), { schedule: released ? null : schedule })) },
      subscriptionSchedules: {
        release: vi.fn(async () => {
          released = true;
          return {};
        }),
      },
    };
    const e = event("evt_sched", "customer.subscription.updated", { id: "sub_1", customer: "cus_1" });
    await processStripeEvent({ stripe: stripe as never, db: db as never, now: () => NOW }, e);
    expect(stripe.subscriptionSchedules.release).toHaveBeenCalledWith("sub_sched_1");
    expect(db.table("subscriptions")[0]).toMatchObject({ plan: "digital", stripe_schedule_id: null, pending_plan: null });
  });

  it("con la bajada aún pendiente, el webhook NO libera el calendario", async () => {
    db.seed("subscriptions", [localRow({ plan: "pro" })]);
    const schedule = { id: "sub_sched_1", status: "active", phases: [phase(NOW_S - 100, NOW_S + 50, null), phase(NOW_S + 50, NOW_S + 5000, ours)] };
    const stripe = { subscriptions: { retrieve: vi.fn(async () => sub(normal("pro_monthly", "price_pm", 1990), { schedule })) }, subscriptionSchedules: { release: vi.fn() } };
    await processStripeEvent({ stripe: stripe as never, db: db as never, now: () => NOW }, event("evt_p", "subscription_schedule.updated", { id: "sub_sched_1", subscription: "sub_1" }));
    expect(stripe.subscriptionSchedules.release).not.toHaveBeenCalled();
    expect(db.table("subscriptions")[0]).toMatchObject({ pending_plan: "digital", stripe_schedule_id: "sub_sched_1" });
  });

  it("de un calendario se recupera la bajada que programaba (precio, plan, periodo e IVA)", () => {
    const sch = { phases: [phase(NOW_S - 100, NOW_S + 50, null), phase(NOW_S + 50, NOW_S + 5000, ours)] } as unknown as Stripe.SubscriptionSchedule;
    expect(savedPendingOf(sch, NOW_S)).toEqual({ priceId: "price_dm", plan: "digital", interval: "month", taxRates: ["txr_1"] });
    expect(savedPendingOf({ phases: [phase(NOW_S - 100, NOW_S + 50, null)] } as unknown as Stripe.SubscriptionSchedule, NOW_S)).toBeNull();
  });
});

describe("3, 4 y 7. cambio de plan: restaurar la bajada, clave única y fallo de sincronización", () => {
  const PM = normal("pro_monthly", "price_pm", 1990);
  const DM = normal("digital_monthly", "price_dm", 990);
  const dy = normal("digital_yearly", "price_dy", 9900, "year");
  const pending = {
    id: "sub_sched_9",
    status: "active",
    current_phase: { start_date: NOW_S - 86_400, end_date: PERIOD_END },
    phases: [
      { start_date: NOW_S - 86_400, end_date: PERIOD_END, metadata: null, items: [{ price: "price_dy", quantity: 1 }] },
      { start_date: PERIOD_END, end_date: PERIOD_END + 2_592_000, metadata: { app_plan: "digital", app_interval: "month" }, items: [{ price: "price_dm", quantity: 1, tax_rates: ["txr_1"] }] },
    ],
  };

  function harness(opts: { current: Stripe.Subscription; upgradeFails?: boolean; syncFails?: boolean; scheduleCreateIds?: string[] }) {
    db.seed("subscriptions", [localRow()]);
    let updated = false;
    let released = false;
    const created: string[] = [];
    const stripe = {
      subscriptions: {
        retrieve: vi.fn(async () => {
          if (opts.syncFails && updated) throw new Error("Stripe caído");
          return released ? { ...opts.current, schedule: null } : opts.current;
        }),
        update: vi.fn(async () => {
          if (opts.upgradeFails) throw Object.assign(new Error("Your card was declined."), { type: "StripeCardError" });
          updated = true;
          return opts.current;
        }),
      },
      prices: { list: vi.fn(async ({ lookup_keys }: { lookup_keys: string[] }) => ({ data: [lookup_keys[0] === "pro_monthly" ? PM : lookup_keys[0] === "digital_monthly" ? DM : dy] })) },
      invoices: { createPreview: vi.fn(async () => ({ total: 1210, total_excluding_tax: 1000, lines: { data: [] } })) },
      subscriptionSchedules: {
        release: vi.fn(async () => {
          released = true;
          return {};
        }),
        create: vi.fn(async (_p: unknown, o: { idempotencyKey: string }) => {
          created.push(o.idempotencyKey);
          released = false;
          return { id: "sub_sched_new", current_phase: { start_date: NOW_S - 86_400, end_date: PERIOD_END }, phases: [] };
        }),
        retrieve: vi.fn(async () => pending),
        update: vi.fn(async () => ({})),
      },
    };
    const deps = { stripe: stripe as unknown as Stripe, db: db as unknown as SupabaseClient, now: () => NOW };
    return { stripe, deps, created };
  }
  const input = { supabase: undefined as unknown as SupabaseClient, userId: "u1" };

  it("si la subida falla al cobrar, la bajada programada se restaura (calendario nuevo con los mismos tramos)", async () => {
    const h = harness({ current: sub(dy, { schedule: pending }), upgradeFails: true });
    await expect(applyPlanChange(h.deps, { ...input, supabase: db as never, plan: "pro", interval: "monthly", prorationDate: NOW_S, expectedCents: 1210 })).rejects.toMatchObject({ code: "payment_failed" });
    expect(h.stripe.subscriptionSchedules.release).toHaveBeenCalledWith("sub_sched_9");
    expect(h.stripe.subscriptionSchedules.create).toHaveBeenCalledTimes(1);
    const [, params] = h.stripe.subscriptionSchedules.update.mock.calls[0] as unknown as [string, { phases: Record<string, unknown>[] }];
    expect(params.phases[1]).toMatchObject({ items: [{ price: "price_dm", quantity: 1 }], duration: { interval: "month", interval_count: 1 }, metadata: { app_plan: "digital", app_interval: "month" } });
  });

  it("no restaura si el cobro llegó a hacerse (la suscripción ya no está como estaba)", async () => {
    const h = harness({ current: sub(dy, { schedule: pending }), upgradeFails: true });
    // Tras el error la suscripción ya está en otro Price: no se vuelve a programar nada sobre ella.
    h.stripe.subscriptions.retrieve.mockResolvedValueOnce(sub(dy, { schedule: pending })).mockResolvedValueOnce(sub(dy, { schedule: pending }));
    h.stripe.subscriptions.retrieve.mockImplementation(async () => sub(PM));
    await expect(applyPlanChange(h.deps, { ...input, supabase: db as never, plan: "pro", interval: "monthly", prorationDate: NOW_S, expectedCents: 1210 })).rejects.toBeDefined();
    expect(h.stripe.subscriptionSchedules.create).not.toHaveBeenCalled();
  });

  it("reprogramar tras «Retirar» no reutiliza el calendario liberado: la clave de idempotencia es de cada operación", async () => {
    const keys: string[] = [];
    for (const prorationDate of [NOW_S, NOW_S + 60]) {
      const h = harness({ current: sub(PM) });
      h.stripe.invoices.createPreview.mockResolvedValue({ total: 1198, total_excluding_tax: 990, lines: { data: [] } } as never);
      await applyPlanChange(h.deps, { ...input, supabase: db as never, plan: "digital", interval: "monthly", prorationDate, expectedCents: 1198 });
      keys.push(...h.created);
      db.table("subscriptions").length = 0;
    }
    expect(keys).toHaveLength(2);
    expect(keys[0]).not.toBe(keys[1]);
  });

  it("las fases del calendario conservan los descuentos de la suscripción", async () => {
    const h = harness({ current: sub(PM) });
    h.stripe.invoices.createPreview.mockResolvedValue({ total: 1198, total_excluding_tax: 990, lines: { data: [] } } as never);
    h.stripe.subscriptionSchedules.create.mockResolvedValue({
      id: "sub_sched_new",
      current_phase: { start_date: NOW_S - 86_400, end_date: PERIOD_END },
      phases: [{ start_date: NOW_S - 86_400, end_date: PERIOD_END, discounts: [{ discount: "di_1", coupon: "c_1", promotion_code: null }] }],
    } as never);
    await applyPlanChange(h.deps, { ...input, supabase: db as never, plan: "digital", interval: "monthly", prorationDate: NOW_S, expectedCents: 1198 });
    const [, params] = h.stripe.subscriptionSchedules.update.mock.calls[0] as unknown as [string, { phases: Record<string, unknown>[] }];
    expect(params.phases[0]).toMatchObject({ discounts: [{ discount: "di_1" }] });
    expect(params.phases[1]).toMatchObject({ discounts: [{ discount: "di_1" }] });
  });

  it("si cobra y falla solo la sincronización, no se dice que no se cobró: error propio y registro", async () => {
    const h = harness({ current: sub(DM), syncFails: true });
    // Subida a Pro: el preview lee la suscripción antes de actualizar; después de actualizar, Stripe «cae».
    await expect(applyPlanChange(h.deps, { ...input, supabase: db as never, plan: "pro", interval: "monthly", prorationDate: NOW_S, expectedCents: 1210 })).rejects.toMatchObject({ code: "sync_failed" });
    expect(h.stripe.subscriptions.update).toHaveBeenCalledTimes(1);
    expect(db.table("audit_log")[0]).toMatchObject({ action: "subscription.plan_change", meta: { sync_failed: true } });
  });
});

describe("5. fundador: solo en la primera contratación y respetando al admin", () => {
  const offers: FounderOffer[] = [{ plan: "digital", monthlyCents: 690, yearlyCents: 6900, until: "2027-03-31T22:59:59.000Z" }];

  it("la ventana de la oferta no alcanza a quien ya está suscrito; el fundador marcado lo sigue siendo", () => {
    expect(founderPriceCents(offers, "digital", "yearly", false, NOW)).toBe(6900);
    expect(founderPriceCents(offers, "digital", "yearly", false, NOW, false)).toBeNull();
    expect(founderPriceCents(offers, "digital", "yearly", true, NOW, false)).toBe(6900);
  });

  it("al cambiar de periodo, un suscriptor no fundador paga el precio normal", async () => {
    db.seed("plan_config", [{ plan_id: "digital", founder_monthly_cents: 690, founder_yearly_cents: 6900, founder_until: "2099-01-01T00:00:00Z" }]);
    const sb = db as unknown as SupabaseClient;
    expect(await resolveSelfServePrice(sb, "u1", "digital", "yearly", NOW)).toMatchObject({ founder: true, shownCents: 6900 });
    expect(await resolveSelfServePrice(sb, "u1", "digital", "yearly", NOW, { firstPurchase: false })).toMatchObject({ founder: false, shownCents: 9900, lookupKey: "digital_yearly" });
  });

  const liveFounder = mkPrice({ id: "price_f", lookup_key: "digital_monthly_founder", metadata: { app_plan: "digital", app_founder: "1" } });
  const founderSub = (id = "sub_1") => sub(liveFounder, { id });

  it("la primera contratación con Price de fundador marca al usuario", async () => {
    db.seed("subscriptions", [localRow({ stripe_subscription_id: null, plan: "free" })]);
    await syncSubscription(db as never, founderSub(), NOW);
    expect(db.table("user_plan_overrides")[0]).toMatchObject({ user_id: "u1", founder: true, locked_monthly_cents: 690 });
  });

  it("si el admin quitó la marca, otra sincronización de la misma suscripción no la repone", async () => {
    db.seed("subscriptions", [localRow()]);
    db.seed("user_plan_overrides", [{ user_id: "u1", founder: false, plan_override: "pro", locked_monthly_cents: null }]);
    await syncSubscription(db as never, founderSub(), NOW);
    expect(db.table("user_plan_overrides")[0]).toMatchObject({ founder: false, plan_override: "pro" });
  });

  it("un fundador marcado conserva y refresca su precio fijado", async () => {
    db.seed("subscriptions", [localRow()]);
    db.seed("user_plan_overrides", [{ user_id: "u1", founder: true, locked_monthly_cents: 500 }]);
    await syncSubscription(db as never, founderSub(), NOW);
    expect(db.table("user_plan_overrides")[0]).toMatchObject({ founder: true, locked_monthly_cents: 690 });
  });
});

describe("6. paquetes: pago reembolsado y eventos caducados", () => {
  const pack = { id: "scans_25", label: "25 lecturas", metric: "ai_documents", quantity: 25, price_cents: 490, validity_days: 365, active: true };
  const session = { id: "cs_1", mode: "payment", payment_status: "paid", customer: "cus_1", payment_intent: "pi_1", amount_subtotal: 490 } as unknown as Stripe.Checkout.Session;

  function stripeFor(charge: Record<string, unknown>) {
    return {
      checkout: { sessions: { listLineItems: vi.fn(async () => ({ data: [{ quantity: 1, price: { lookup_key: "addon_scans_25" } }] })) } },
      paymentIntents: { retrieve: vi.fn(async () => ({ latest_charge: charge })) },
    };
  }

  it("un pago ya reembolsado del todo no concede créditos al reprocesar el evento", async () => {
    db.seed("addon_packs", [pack]).seed("subscriptions", [{ user_id: "u1", stripe_customer_id: "cus_1" }]);
    db.on("grant_addon_purchase", () => "purchase-1");
    await grantAddonFromSession({ stripe: stripeFor({ id: "ch_1", refunded: true }) as never, db: db as never }, session);
    expect(db.calls.filter((c) => c.rpc === "grant_addon_purchase")).toHaveLength(0);
    expect(db.table("audit_log").map((r) => r.action)).toEqual(["addon.skipped_refunded"]);
  });

  it("un pago no reembolsado (o con reembolso parcial) sí concede", async () => {
    db.seed("addon_packs", [pack]).seed("subscriptions", [{ user_id: "u1", stripe_customer_id: "cus_1" }]);
    db.on("grant_addon_purchase", () => "purchase-1");
    await grantAddonFromSession({ stripe: stripeFor({ id: "ch_1", refunded: false, amount_refunded: 100 }) as never, db: db as never }, session);
    expect(db.calls.filter((c) => c.rpc === "grant_addon_purchase")).toHaveLength(1);
  });

  const old = (id: string, type: string) => ({ event_id: id, type, status: "failed", attempts: 2, updated_at: new Date(NOW.getTime() - 3_600_000).toISOString(), stripe_created_at: "2026-01-01T00:00:00Z" });
  const gone = () => ({ events: { retrieve: vi.fn().mockRejectedValue(Object.assign(new Error("No such event"), { code: "resource_missing" })) } });

  it("un evento de paquete caducado en Stripe NO se da por cubierto por la conciliación: queda fallido y visible", async () => {
    db.seed("stripe_webhook_events", [old("evt_pack", "checkout.session.completed"), old("evt_refund", "charge.refunded"), old("evt_inv", "invoice.paid")]);
    const r = await retryPendingEvents({ stripe: gone() as never, db: db as never, now: () => NOW });
    expect(r).toMatchObject({ expired: 1, failed: 2 });
    const byId = Object.fromEntries(db.table("stripe_webhook_events").map((e) => [e.event_id, e]));
    expect(byId.evt_inv.status).toBe("processed");
    expect(byId.evt_pack).toMatchObject({ status: "failed", attempts: MAX_AUTO_ATTEMPTS });
    expect(String(byId.evt_pack.last_error)).toMatch(/revisar a mano/);
    expect(byId.evt_refund.status).toBe("failed");
    // Sin más reintentos automáticos (Stripe ya no tiene el evento), pero visible para el admin.
    expect((await retryPendingEvents({ stripe: gone() as never, db: db as never, now: () => NOW })).retried).toBe(0);
  });
});

describe("re-revisión: primera compra real y restauración con reenvío del formulario", () => {
  const plan = { plan_id: "digital", founder_monthly_cents: 690, founder_yearly_cents: 6900, founder_until: "2099-01-01T00:00:00Z" };

  function checkoutStripe(customerSubs: unknown[]) {
    const stripe = {
      prices: { list: vi.fn(async ({ lookup_keys }: { lookup_keys: string[] }) => ({ data: [{ id: `price_${lookup_keys[0]}`, lookup_key: lookup_keys[0], unit_amount: lookup_keys[0].endsWith("_founder") ? 690 : 990, currency: "eur", recurring: { interval: "month" } }] })) },
      subscriptions: { list: vi.fn(async () => ({ data: customerSubs })) },
      customers: { create: vi.fn(async () => ({ id: "cus_new" })) },
      checkout: { sessions: { create: vi.fn(async () => ({ url: "https://checkout.stripe.test/s" })) } },
    };
    fake.stripe = stripe;
    return stripe;
  }
  const lookupUsed = (st: ReturnType<typeof checkoutStripe>) => (st.prices.list.mock.calls[0] as unknown as [{ lookup_keys: string[] }])[0].lookup_keys[0];

  it("quien nunca ha tenido suscripción (aunque haya abandonado un checkout) con la oferta abierta paga el precio de fundador", async () => {
    const { createCheckout } = await import("@/server/billing/checkout");
    db.seed("plan_config", [plan]).seed("subscriptions", [{ user_id: "u1", plan: "free", status: "active", stripe_customer_id: "cus_1", stripe_subscription_id: null }]);
    const st = checkoutStripe([]);
    await createCheckout("u1", "a@b.c", "digital", "monthly");
    expect(lookupUsed(st)).toBe("digital_monthly_founder");
  });

  it("quien canceló y vuelve a contratar con la oferta abierta paga el precio normal", async () => {
    const { createCheckout } = await import("@/server/billing/checkout");
    db.seed("plan_config", [plan]).seed("subscriptions", [{ user_id: "u1", plan: "free", status: "canceled", stripe_customer_id: "cus_1", stripe_subscription_id: null }]);
    const st = checkoutStripe([]);
    await createCheckout("u1", "a@b.c", "digital", "monthly");
    expect(lookupUsed(st)).toBe("digital_monthly");
  });

  it("si Stripe tiene alguna suscripción del cliente (aunque nuestra fila no la recuerde), paga el normal; y el fundador marcado conserva el suyo", async () => {
    const { createCheckout } = await import("@/server/billing/checkout");
    db.seed("plan_config", [plan]).seed("subscriptions", [{ user_id: "u1", plan: "free", status: "active", stripe_customer_id: "cus_1", stripe_subscription_id: null }]);
    const st = checkoutStripe([{ id: "sub_old", status: "canceled" }]);
    await createCheckout("u1", "a@b.c", "digital", "monthly");
    expect(lookupUsed(st)).toBe("digital_monthly");
    clearFounderCache();
    db.seed("user_plan_overrides", [{ user_id: "u1", founder: true, plan_override: null, limits: {}, locked_monthly_cents: 690, expires_at: null }]);
    const st2 = checkoutStripe([{ id: "sub_old", status: "canceled" }]);
    await createCheckout("u1", "a@b.c", "digital", "monthly");
    expect(lookupUsed(st2)).toBe("digital_monthly_founder");
  });

  // Stripe con estado: los calendarios se liberan y la misma clave de idempotencia devuelve la misma respuesta (como el real).
  function sim() {
    const state: { schedule: string | null } = { schedule: "sub_sched_9" };
    const dy = { id: "price_dy", lookup_key: "digital_yearly", unit_amount: 9900, currency: "eur", recurring: { interval: "year" }, metadata: {} };
    const pm = { id: "price_pm", lookup_key: "pro_monthly", unit_amount: 1990, currency: "eur", recurring: { interval: "month" }, metadata: {} };
    type Sched = { id: string; status: string; current_phase: { start_date: number; end_date: number }; phases: Record<string, unknown>[] };
    const schedules = new Map<string, Sched>();
    schedules.set("sub_sched_9", {
      id: "sub_sched_9",
      status: "active",
      current_phase: { start_date: NOW_S - 86_400, end_date: PERIOD_END },
      phases: [
        { start_date: NOW_S - 86_400, end_date: PERIOD_END, items: [{ price: "price_dy" }], discounts: [], metadata: {} },
        { start_date: PERIOD_END, end_date: PERIOD_END + 31 * 86_400, items: [{ price: "price_dm", tax_rates: [{ id: "txr_1" }] }], discounts: [], metadata: { app_plan: "digital", app_interval: "month" } },
      ],
    });
    const idem = new Map<string, unknown>();
    const once = async (key: string | undefined, fn: () => Promise<unknown>) => {
      if (key && idem.has(key)) {
        const r = idem.get(key);
        if (r instanceof Error) throw r;
        return structuredClone(r);
      }
      try {
        const r = await fn();
        if (key) idem.set(key, structuredClone(r));
        return r;
      } catch (e) {
        if (key) idem.set(key, e);
        throw e;
      }
    };
    let n = 10;
    const subObj = () => ({ id: "sub_1", customer: "cus_1", status: "active", cancel_at_period_end: false, cancel_at: null, schedule: state.schedule ? schedules.get(state.schedule) : null, items: { data: [{ id: "si_1", quantity: 1, current_period_end: PERIOD_END, price: dy, tax_rates: [] }] } });
    const stripe = {
      subscriptions: {
        retrieve: vi.fn(async () => subObj()),
        update: vi.fn(async (_id: string, _p: unknown, o?: { idempotencyKey?: string }) =>
          once(o?.idempotencyKey, async () => {
            throw Object.assign(new Error("Your card was declined."), { type: "StripeCardError" });
          }),
        ),
      },
      prices: { list: vi.fn(async () => ({ data: [pm] })) },
      invoices: { createPreview: vi.fn(async () => ({ total: 1210, total_excluding_tax: 1000, lines: { data: [] } })) },
      subscriptionSchedules: {
        retrieve: vi.fn(async (id: string) => schedules.get(id)),
        release: vi.fn(async (id: string) => {
          const sc = schedules.get(id)!;
          if (sc.status !== "active") throw new Error("already released");
          sc.status = "released";
          if (state.schedule === id) state.schedule = null;
          return sc;
        }),
        create: vi.fn(async (_p: unknown, o?: { idempotencyKey?: string }) =>
          once(o?.idempotencyKey, async () => {
            const id = `sub_sched_${n++}`;
            const sc: Sched = { id, status: "active", current_phase: { start_date: NOW_S - 86_400, end_date: PERIOD_END }, phases: [{ start_date: NOW_S - 86_400, end_date: PERIOD_END, items: [{ price: "price_dy" }], discounts: [], metadata: {} }] };
            schedules.set(id, sc);
            state.schedule = id;
            return sc;
          }),
        ),
        update: vi.fn(async (id: string, p: { phases: Record<string, unknown>[] }) => {
          const sc = schedules.get(id)!;
          if (sc.status !== "active") throw new Error("You cannot update a subscription schedule that is released");
          sc.phases = p.phases.map((ph, i) => ({ ...ph, start_date: i === 0 ? ph.start_date : PERIOD_END, metadata: ph.metadata ?? {} }));
          return sc;
        }),
      },
    };
    db.seed("subscriptions", [localRow()]);
    return { state, schedules, deps: { stripe: stripe as never, db: db as never, now: () => NOW }, input: { supabase: db as never, userId: "u1", plan: "pro" as const, interval: "monthly" as const, prorationDate: NOW_S, expectedCents: 1210 } };
  }

  it("reenviar el mismo formulario tras un pago fallido no pierde la bajada (la clave de restauración es única por calendario liberado)", async () => {
    const h = sim();
    await expect(applyPlanChange(h.deps, h.input)).rejects.toMatchObject({ code: "payment_failed" });
    expect(h.state.schedule).toBe("sub_sched_10");
    await expect(applyPlanChange(h.deps, h.input)).rejects.toMatchObject({ code: "payment_failed" });
    expect(h.state.schedule).not.toBeNull();
    expect(h.schedules.get(h.state.schedule!)!.phases[1]).toMatchObject({ items: [{ price: "price_dm" }], metadata: { app_plan: "digital", app_interval: "month" } });
    expect(db.table("audit_log").map((r) => r.action)).not.toContain("subscription.plan_change_restore_failed");
  });
});
