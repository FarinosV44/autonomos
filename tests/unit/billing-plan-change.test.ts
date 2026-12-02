/**
 * Cambio de plan con prorrateo e IVA transparente (src/server/billing/plan-change.ts): subida inmediata con importe visible,
 * bajada programada a fin de periodo, límites de los derechos, y que el importe del cliente nunca se cobra. Stripe simulado.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type Stripe from "stripe";
import { afterEach, describe, expect, it, vi } from "vitest";
import { addInterval, applyPlanChange, cancelPendingChange, classifyChange, downgradeBlockers, moneyOf, moneyWithVat, PlanChangeError, previewPlanChange } from "@/server/billing/plan-change";
import { getPlan } from "@/content/pricing";
import { FakeDb } from "./helpers/fake-supabase";

const NOW = new Date("2026-12-02T10:00:00Z");
const NOW_S = Math.floor(NOW.getTime() / 1000);
const PERIOD_END = Math.floor(new Date("2026-12-20T00:00:00Z").getTime() / 1000);
const MB = 1024 * 1024;

const PRICES: Record<string, { id: string; unit_amount: number; interval: "month" | "year" }> = {
  digital_monthly: { id: "price_dm", unit_amount: 990, interval: "month" },
  digital_yearly: { id: "price_dy", unit_amount: 9900, interval: "year" },
  pro_monthly: { id: "price_pm", unit_amount: 1990, interval: "month" },
  pro_yearly: { id: "price_py", unit_amount: 19900, interval: "year" },
};
const priceObj = (lookup: string) => ({ id: PRICES[lookup].id, lookup_key: lookup, unit_amount: PRICES[lookup].unit_amount, currency: "eur", recurring: { interval: PRICES[lookup].interval } });

function subOn(lookup: string, over: Record<string, unknown> = {}): Stripe.Subscription {
  return {
    id: "sub_1",
    customer: "cus_1",
    status: "active",
    cancel_at_period_end: false,
    cancel_at: null,
    schedule: null,
    items: { data: [{ id: "si_1", quantity: 1, current_period_end: PERIOD_END, price: priceObj(lookup), tax_rates: [{ id: "txr_1" }] }] },
    ...over,
  } as unknown as Stripe.Subscription;
}

function harness(opts: { current?: string; sub?: Stripe.Subscription; after?: Stripe.Subscription; preview?: Partial<Stripe.Invoice>; priceAmount?: Record<string, number> } = {}) {
  const current = opts.sub ?? subOn(opts.current ?? "digital_monthly");
  const after = opts.after ?? current;
  const db = new FakeDb();
  db.seed("subscriptions", [{ user_id: "u1", plan: "digital", status: "active", stripe_customer_id: "cus_1", stripe_subscription_id: "sub_1", cancel_at_period_end: false }]);
  let updated = false;
  const stripe = {
    subscriptions: {
      retrieve: vi.fn(async () => (updated ? after : current)),
      update: vi.fn(async () => {
        updated = true;
        return after;
      }),
    },
    prices: {
      list: vi.fn(async ({ lookup_keys }: { lookup_keys: string[] }) => {
        const k = lookup_keys[0];
        const p = PRICES[k];
        return { data: p ? [{ ...priceObj(k), unit_amount: opts.priceAmount?.[k] ?? p.unit_amount }] : [] };
      }),
    },
    invoices: {
      createPreview: vi.fn(async () => ({ total: 1210, total_excluding_tax: 1000, lines: { data: [{ description: "Tiempo sin usar en Digital", amount: -300 }, { description: "Tiempo restante en Pro", amount: 1300 }] }, ...opts.preview })),
    },
    subscriptionSchedules: {
      create: vi.fn(async () => ({ id: "sub_sched_1", current_phase: { start_date: NOW_S - 86_400, end_date: PERIOD_END } })),
      retrieve: vi.fn(async () => ({ id: "sub_sched_1", current_phase: { start_date: NOW_S - 86_400, end_date: PERIOD_END } })),
      update: vi.fn(async () => {
        updated = true;
        return {};
      }),
      release: vi.fn(async () => {
        updated = true;
        return {};
      }),
    },
  };
  const deps = { stripe: stripe as unknown as Stripe, db: db as unknown as SupabaseClient, now: () => NOW };
  return { db, stripe, deps, supabase: db as unknown as SupabaseClient };
}

const input = (h: ReturnType<typeof harness>, plan: "digital" | "pro", interval: "monthly" | "yearly", extra: Record<string, unknown> = {}) => ({ supabase: h.supabase, userId: "u1", plan, interval, ...extra });

afterEach(() => vi.unstubAllEnvs());

describe("funciones puras", () => {
  it("subida o bajada: plan superior, o mismo plan de mensual a anual", () => {
    const c = (a: [string, string], b: [string, string]) => classifyChange({ plan: a[0] as "digital", interval: a[1] as "monthly" }, { plan: b[0] as "pro", interval: b[1] as "monthly" });
    expect(c(["digital", "monthly"], ["pro", "monthly"])).toBe("upgrade");
    expect(c(["pro", "yearly"], ["digital", "yearly"])).toBe("downgrade");
    expect(c(["digital", "monthly"], ["digital", "yearly"])).toBe("upgrade");
    expect(c(["pro", "yearly"], ["pro", "monthly"])).toBe("downgrade");
    expect(c(["pro", "monthly"], ["pro", "monthly"])).toBe("same");
  });

  it("importes en céntimos: base, IVA y total de Stripe; estimación con IVA", () => {
    expect(moneyOf({ total: 1210, total_excluding_tax: 1000 })).toEqual({ baseCents: 1000, taxCents: 210, totalCents: 1210, taxPercent: 21 });
    expect(moneyOf({ total: 500, total_excluding_tax: null })).toEqual({ baseCents: 500, taxCents: 0, totalCents: 500, taxPercent: null });
    expect(moneyWithVat(1990, 21)).toEqual({ baseCents: 1990, taxCents: 418, totalCents: 2408, taxPercent: 21 });
    expect(moneyWithVat(990, 21).totalCents).toBe(1198); // 11,98 € como en docs/PRICING.md
  });

  it("la próxima renovación tras cambiar de periodo se estima desde hoy", () => {
    expect(addInterval(new Date("2026-12-02T10:00:00Z"), "monthly").toISOString()).toBe("2027-01-02T10:00:00.000Z");
    expect(addInterval(new Date("2026-12-02T10:00:00Z"), "yearly").toISOString()).toBe("2027-12-02T10:00:00.000Z");
  });

  it("una bajada se bloquea solo por lo que ya no cabe", () => {
    const digital = getPlan("digital").limits;
    expect(downgradeBlockers({ storageMb: 100, simulations: 3 }, digital)).toEqual([]);
    const b = downgradeBlockers({ storageMb: 3000, simulations: 150 }, digital);
    expect(b.map((x) => x.meter)).toEqual(["storage", "simulations"]);
    expect(downgradeBlockers({ storageMb: null, simulations: null }, digital)).toEqual([]);
  });
});

describe("subida de plan", () => {
  it("la vista previa enseña lo que se cobra hoy con IVA y la renovación siguiente, y no toca nada", async () => {
    const h = harness();
    const p = await previewPlanChange(h.deps, input(h, "pro", "monthly"));
    expect(p.kind).toBe("upgrade");
    expect(p.dueNow).toEqual({ baseCents: 1000, taxCents: 210, totalCents: 1210, taxPercent: 21 });
    expect(p.confirmCents).toBe(1210);
    expect(p.then).toMatchObject({ baseCents: 1990, taxCents: 418, totalCents: 2408, estimated: true, at: new Date(PERIOD_END * 1000).toISOString() });
    expect(p.lines).toEqual([
      { description: "Tiempo sin usar en Digital", amountCents: -300 },
      { description: "Tiempo restante en Pro", amountCents: 1300 },
    ]);
    expect(h.stripe.invoices.createPreview).toHaveBeenCalledWith({
      customer: "cus_1",
      subscription: "sub_1",
      subscription_details: { items: [{ id: "si_1", price: "price_pm", quantity: 1, tax_rates: ["txr_test_iva"] }], proration_behavior: "always_invoice", proration_date: NOW_S },
    });
    expect(h.stripe.subscriptions.update).not.toHaveBeenCalled();
  });

  it("con el tipo de IVA configurado, el cambio lo conserva", async () => {
    vi.stubEnv("STRIPE_TAX_RATE_IVA", "txr_iva");
    const h = harness();
    await previewPlanChange(h.deps, input(h, "pro", "monthly"));
    expect(h.stripe.invoices.createPreview).toHaveBeenCalledWith(expect.objectContaining({ subscription_details: expect.objectContaining({ items: [{ id: "si_1", price: "price_pm", quantity: 1, tax_rates: ["txr_iva"] }] }) }));
  });

  it("mostrado = cobrado: si el Price de Stripe no tiene el importe mostrado, no hay cambio", async () => {
    const h = harness({ priceAmount: { pro_monthly: 2000 } });
    await expect(previewPlanChange(h.deps, input(h, "pro", "monthly"))).rejects.toMatchObject({ code: "price" });
    expect(h.stripe.invoices.createPreview).not.toHaveBeenCalled();
  });

  it("al confirmar se aplica con la MISMA fecha de prorrateo, cobrando al instante y sin cambiar si el pago falla", async () => {
    const h = harness({ after: subOn("pro_monthly") });
    const r = await applyPlanChange(h.deps, { ...input(h, "pro", "monthly"), prorationDate: NOW_S - 60, expectedCents: 1210 });
    expect(r.kind).toBe("upgrade");
    expect(h.stripe.subscriptions.update).toHaveBeenCalledTimes(1);
    expect(h.stripe.subscriptions.update).toHaveBeenCalledWith(
      "sub_1",
      { items: [{ id: "si_1", price: "price_pm", quantity: 1, tax_rates: ["txr_test_iva"] }], proration_behavior: "always_invoice", proration_date: NOW_S - 60, payment_behavior: "error_if_incomplete" },
      { idempotencyKey: `plan-change:sub_1:price_pm:${NOW_S - 60}` },
    );
    // La fila local se sincroniza con lo que dice Stripe y la auditoría no lleva importes.
    expect(h.db.table("subscriptions")[0]).toMatchObject({ plan: "pro", billing_interval: "month" });
    const audit = h.db.table("audit_log")[0];
    expect(audit).toMatchObject({ action: "subscription.plan_change", meta: { kind: "upgrade", from: "digital/monthly", to: "pro/monthly" } });
    expect(JSON.stringify(audit)).not.toMatch(/1210|total|cents/);
  });

  it("el importe que dice el cliente nunca se cobra: si no coincide con el del servidor, no pasa nada", async () => {
    const h = harness();
    await expect(applyPlanChange(h.deps, { ...input(h, "pro", "monthly"), prorationDate: NOW_S, expectedCents: 1 })).rejects.toMatchObject({ code: "amount_changed" });
    await expect(applyPlanChange(h.deps, { ...input(h, "pro", "monthly"), prorationDate: NOW_S, expectedCents: 1211 })).rejects.toBeInstanceOf(PlanChangeError);
    expect(h.stripe.subscriptions.update).not.toHaveBeenCalled();
  });

  it("una fecha de prorrateo caducada o del futuro se rechaza", async () => {
    const h = harness();
    await expect(applyPlanChange(h.deps, { ...input(h, "pro", "monthly"), prorationDate: NOW_S - 20 * 60, expectedCents: 1210 })).rejects.toMatchObject({ code: "expired" });
    await expect(applyPlanChange(h.deps, { ...input(h, "pro", "monthly"), prorationDate: NOW_S + 3600, expectedCents: 1210 })).rejects.toMatchObject({ code: "expired" });
    expect(h.stripe.subscriptions.update).not.toHaveBeenCalled();
  });

  it("si el cobro falla, el cambio no se aplica ni se sincroniza", async () => {
    const h = harness();
    h.stripe.subscriptions.update.mockRejectedValueOnce(Object.assign(new Error("Your card was declined."), { type: "StripeCardError" }));
    await expect(applyPlanChange(h.deps, { ...input(h, "pro", "monthly"), prorationDate: NOW_S, expectedCents: 1210 })).rejects.toMatchObject({ code: "payment_failed" });
    expect(h.db.table("subscriptions")[0].plan).toBe("digital");
    expect(h.db.table("audit_log")).toHaveLength(0);
  });

  it("con un cambio programado pendiente, se libera el calendario antes de subir", async () => {
    const h = harness({ sub: subOn("digital_monthly", { schedule: "sub_sched_9" }), after: subOn("pro_monthly") });
    await applyPlanChange(h.deps, { ...input(h, "pro", "monthly"), prorationDate: NOW_S, expectedCents: 1210 });
    expect(h.stripe.subscriptionSchedules.release).toHaveBeenCalledWith("sub_sched_9");
    expect(h.stripe.subscriptions.update).toHaveBeenCalled();
  });

  it("de mensual a anual del mismo plan es una subida con la renovación a un año", async () => {
    const h = harness();
    const p = await previewPlanChange(h.deps, input(h, "digital", "yearly"));
    expect(p.kind).toBe("upgrade");
    expect(p.then.at).toBe("2027-12-02T10:00:00.000Z");
    expect(p.then.baseCents).toBe(9900);
  });
});

describe("bajada de plan", () => {
  const downgradeAfter = subOn("pro_monthly", {
    schedule: { id: "sub_sched_1", phases: [{ start_date: NOW_S - 86_400, end_date: PERIOD_END, metadata: null }, { start_date: PERIOD_END, end_date: PERIOD_END + 2_592_000, metadata: { app_plan: "digital", app_interval: "month" } }] },
  });

  it("la vista previa no cobra nada hoy y enseña desde cuándo y cuánto con IVA", async () => {
    const h = harness({ current: "pro_monthly", preview: { total: 1198, total_excluding_tax: 990 } });
    const p = await previewPlanChange(h.deps, input(h, "digital", "monthly"));
    expect(p.kind).toBe("downgrade");
    expect(p.dueNow).toBeNull();
    expect(p.effectiveAt).toBe(new Date(PERIOD_END * 1000).toISOString());
    expect(p.then).toMatchObject({ baseCents: 990, taxCents: 208, totalCents: 1198, estimated: false });
    expect(p.confirmCents).toBe(1198);
    expect(p.blockers).toEqual([]);
    expect(h.stripe.invoices.createPreview).toHaveBeenCalledWith(expect.objectContaining({ subscription_details: { items: [{ id: "si_1", price: "price_dm", quantity: 1, tax_rates: ["txr_test_iva"] }], proration_behavior: "none" } }));
  });

  it("se programa con un calendario: tramo actual hasta el fin del periodo y el plan nuevo después; sin cobro ni abono", async () => {
    const h = harness({ current: "pro_monthly", after: downgradeAfter, preview: { total: 1198, total_excluding_tax: 990 } });
    const r = await applyPlanChange(h.deps, { ...input(h, "digital", "monthly"), prorationDate: NOW_S, expectedCents: 1198 });
    expect(r.kind).toBe("downgrade");
    expect(h.stripe.subscriptions.update).not.toHaveBeenCalled();
    expect(h.stripe.subscriptionSchedules.create).toHaveBeenCalledWith({ from_subscription: "sub_1" }, expect.any(Object));
    const [id, params] = h.stripe.subscriptionSchedules.update.mock.calls[0] as unknown as [string, Record<string, unknown>];
    expect(id).toBe("sub_sched_1");
    expect(params).toMatchObject({ end_behavior: "release", proration_behavior: "none" });
    const phases = params.phases as Record<string, unknown>[];
    expect(phases[0]).toMatchObject({ items: [{ price: "price_pm", quantity: 1, tax_rates: ["txr_1"] }], end_date: PERIOD_END, proration_behavior: "none" });
    expect(phases[1]).toMatchObject({ items: [{ price: "price_dm", quantity: 1, tax_rates: ["txr_test_iva"] }], duration: { interval: "month", interval_count: 1 }, metadata: { app_plan: "digital", app_interval: "month" } });
    // Hasta la fecha conserva Pro y la fila refleja el cambio pendiente.
    expect(h.db.table("subscriptions")[0]).toMatchObject({ plan: "pro", stripe_schedule_id: "sub_sched_1", pending_plan: "digital", pending_interval: "month", pending_change_at: new Date(PERIOD_END * 1000).toISOString() });
  });

  it("si lo que tiene guardado no cabe en el plan nuevo, no se programa", async () => {
    const h = harness({ current: "pro_monthly", preview: { total: 1198, total_excluding_tax: 990 } });
    h.db.seed("documents", [{ owner_id: "u1", size_bytes: 3000 * MB }]);
    const p = await previewPlanChange(h.deps, input(h, "digital", "monthly"));
    expect(p.blockers).toEqual([{ meter: "storage", label: "Almacenamiento", used: 3000, limit: 2048, unit: "MB" }]);
    await expect(applyPlanChange(h.deps, { ...input(h, "digital", "monthly"), prorationDate: NOW_S, expectedCents: 1198 })).rejects.toMatchObject({ code: "blocked" });
    expect(h.stripe.subscriptionSchedules.create).not.toHaveBeenCalled();
  });

  it("de anual a mensual del mismo plan también es una bajada a fin de periodo", async () => {
    const h = harness({ current: "pro_yearly", preview: { total: 2408, total_excluding_tax: 1990 } });
    const p = await previewPlanChange(h.deps, input(h, "pro", "monthly"));
    expect(p.kind).toBe("downgrade");
    expect(p.dueNow).toBeNull();
  });

  it("retirar el cambio programado libera el calendario", async () => {
    const h = harness({ sub: subOn("pro_monthly", { schedule: "sub_sched_1" }), after: subOn("pro_monthly") });
    await cancelPendingChange(h.deps, "u1");
    expect(h.stripe.subscriptionSchedules.release).toHaveBeenCalledWith("sub_sched_1");
    expect(h.db.table("subscriptions")[0]).toMatchObject({ stripe_schedule_id: null, pending_plan: null });
  });
});

describe("casos que no se pueden cambiar", () => {
  it("suscripción que se cancela, sin suscripción, mismo plan o plan no autoservicio", async () => {
    const cancelling = harness({ sub: subOn("digital_monthly", { cancel_at_period_end: true }) });
    await expect(previewPlanChange(cancelling.deps, input(cancelling, "pro", "monthly"))).rejects.toMatchObject({ code: "cancelling" });

    const none = harness();
    none.db.table("subscriptions")[0].stripe_subscription_id = null;
    await expect(previewPlanChange(none.deps, input(none, "pro", "monthly"))).rejects.toMatchObject({ code: "not_subscribed" });

    const same = harness();
    await expect(previewPlanChange(same.deps, input(same, "digital", "monthly"))).rejects.toMatchObject({ code: "same" });

    const adv = harness();
    await expect(previewPlanChange(adv.deps, { ...input(adv, "pro", "monthly"), plan: "profesional" })).rejects.toMatchObject({ code: "unavailable" });
  });

  it("si Stripe no calcula la vista previa, no se confirma nada a ciegas", async () => {
    const h = harness();
    h.stripe.invoices.createPreview.mockRejectedValueOnce(new Error("boom"));
    await expect(previewPlanChange(h.deps, input(h, "pro", "monthly"))).rejects.toMatchObject({ code: "preview" });
  });
});
