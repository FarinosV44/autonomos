/**
 * Activación al volver del Checkout (src/server/billing/confirm.ts) sin depender del webhook, y diagnóstico de cobros del admin
 * (src/server/billing/diagnostics.ts). Sin Stripe real: cliente simulado.
 */
import type Stripe from "stripe";
import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { confirmCheckoutReturn } from "@/server/billing/confirm";
import { billingDiagnostics, REQUIRED_EVENTS } from "@/server/billing/diagnostics";
import { FakeDb } from "./helpers/fake-supabase";

const PERIOD_END = Math.floor(new Date("2026-12-31T00:00:00Z").getTime() / 1000);
const SESSION = "cs_test_a1B2c3D4e5F6g7H8";

const price = (lookup: string, amount: number, interval: "month" | "year" = "month", metadata: Record<string, string> = {}) => ({ id: `price_${lookup}`, lookup_key: lookup, unit_amount: amount, currency: "eur", recurring: { interval }, metadata, livemode: false });

const subscription = (status = "active") =>
  ({ id: "sub_1", customer: "cus_1", status, cancel_at_period_end: false, cancel_at: null, schedule: null, items: { data: [{ id: "si_1", current_period_end: PERIOD_END, price: price("digital_monthly", 990) }] } }) as unknown as Stripe.Subscription;

function setup(session: Record<string, unknown>, subStatus = "active") {
  const db = new FakeDb();
  db.seed("subscriptions", [{ user_id: "u1", plan: "free", status: "active", stripe_customer_id: "cus_1", stripe_subscription_id: null, current_period_end: null, cancel_at_period_end: false }]);
  const stripe = {
    checkout: { sessions: { retrieve: vi.fn(async () => ({ id: SESSION, client_reference_id: "u1", customer: "cus_1", mode: "subscription", subscription: "sub_1", status: "complete", payment_status: "paid", ...session })) } },
    subscriptions: { retrieve: vi.fn(async () => subscription(subStatus)) },
  } as unknown as Stripe;
  return { db, stripe, deps: { stripe, db: db as unknown as SupabaseClient } };
}

describe("confirmCheckoutReturn: el plan se activa al volver del pago", () => {
  it("activa el plan pagado aunque el webhook no haya llegado", async () => {
    const { db, deps } = setup({});
    expect(await confirmCheckoutReturn(deps, "u1", SESSION)).toBe("activated");
    expect(db.table("subscriptions")[0]).toMatchObject({ plan: "digital", status: "active", stripe_subscription_id: "sub_1" });
    // Repetirlo (recargar la página) no cambia nada.
    expect(await confirmCheckoutReturn(deps, "u1", SESSION)).toBe("activated");
    expect(db.table("subscriptions")).toHaveLength(1);
  });

  it("no aplica la sesión de otro usuario ni la de otro cliente de Stripe", async () => {
    const other = setup({ client_reference_id: "u2" });
    expect(await confirmCheckoutReturn(other.deps, "u1", SESSION)).toBe("forbidden");
    expect(other.db.table("subscriptions")[0].plan).toBe("free");
    const foreignCustomer = setup({ customer: "cus_9" });
    expect(await confirmCheckoutReturn(foreignCustomer.deps, "u1", SESSION)).toBe("forbidden");
    expect(foreignCustomer.db.table("subscriptions")[0].plan).toBe("free");
  });

  it("un pago aún sin confirmar (p. ej. SEPA) queda pendiente y no se activa", async () => {
    const { db, deps } = setup({ payment_status: "unpaid" });
    expect(await confirmCheckoutReturn(deps, "u1", SESSION)).toBe("pending");
    expect(db.table("subscriptions")[0].plan).toBe("free");
  });

  it("ids ausentes o mal formados no llaman a Stripe; un fallo de Stripe no rompe la página", async () => {
    const { stripe, deps } = setup({});
    expect(await confirmCheckoutReturn(deps, "u1", undefined)).toBe("not_found");
    expect(await confirmCheckoutReturn(deps, "u1", "{CHECKOUT_SESSION_ID}")).toBe("not_found");
    expect(stripe.checkout.sessions.retrieve).not.toHaveBeenCalled();
    (stripe.checkout.sessions.retrieve as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error("network"));
    expect(await confirmCheckoutReturn(deps, "u1", SESSION)).toBe("error");
  });
});

describe("billingDiagnostics: por qué un pago no activaría el plan", () => {
  const goodPrices: Record<string, ReturnType<typeof price>> = {
    digital_monthly: price("digital_monthly", 990, "month", { app_plan: "digital" }),
    digital_yearly: price("digital_yearly", 9900, "year", { app_plan: "digital" }),
    pro_monthly: price("pro_monthly", 1990, "month", { app_plan: "pro" }),
    pro_yearly: price("pro_yearly", 19900, "year", { app_plan: "pro" }),
  };
  const shown: Record<string, number> = { digital_monthly: 990, digital_yearly: 9900, pro_monthly: 1990, pro_yearly: 19900 };
  const env = { BILLING_ENABLED: "true", STRIPE_SECRET_KEY: "sk_test_x", STRIPE_WEBHOOK_SECRET: "whsec_x", STRIPE_TAX_RATE_IVA: "txr_1" };

  function fakeStripe(o: { prices?: Record<string, unknown>; endpoints?: unknown[] } = {}) {
    const prices = o.prices ?? goodPrices;
    return {
      prices: { list: vi.fn(async ({ lookup_keys }: { lookup_keys: string[] }) => ({ data: prices[lookup_keys[0]] ? [prices[lookup_keys[0]]] : [] })) },
      taxRates: { retrieve: vi.fn(async () => ({ active: true, percentage: 21, inclusive: false })) },
      webhookEndpoints: { list: vi.fn(async () => ({ data: o.endpoints ?? [{ url: "https://x.es/api/stripe/webhook", status: "enabled", enabled_events: [...REQUIRED_EVENTS] }] })) },
    } as unknown as Stripe;
  }
  const run = (stripe: Stripe, db: FakeDb | null = new FakeDb()) =>
    billingDiagnostics({ stripe, db: db as unknown as SupabaseClient, env, siteUrl: "https://x.es", shownCents: async (p, i) => shown[`${p}_${i}`] ?? null });
  const byId = (checks: Awaited<ReturnType<typeof billingDiagnostics>>) => Object.fromEntries(checks.map((c) => [c.id, c.status]));

  it("todo correcto: sin fallos", async () => {
    const checks = await run(fakeStripe());
    expect(checks.filter((c) => c.status === "fail")).toEqual([]);
    expect(byId(checks)).toMatchObject({ key: "ok", whsecret: "ok", "price-digital_monthly": "ok", tax: "ok", webhook: "ok" });
  });

  it("detecta un Price que falta, uno con otro importe y uno sin metadata", async () => {
    const checks = byId(await run(fakeStripe({ prices: { ...goodPrices, digital_monthly: undefined, pro_monthly: price("pro_monthly", 1500, "month", { app_plan: "pro" }), pro_yearly: price("pro_yearly", 19900, "year") } })));
    expect(checks["price-digital_monthly"]).toBe("fail");
    expect(checks["price-pro_monthly"]).toBe("fail");
    expect(checks["price-pro_yearly"]).toBe("warn");
  });

  it("detecta un webhook que no apunta a la web o al que le faltan eventos", async () => {
    expect(byId(await run(fakeStripe({ endpoints: [{ url: "https://otra.es/api/stripe/webhook", status: "enabled", enabled_events: ["*"] }] }))).webhook).toBe("fail");
    expect(byId(await run(fakeStripe({ endpoints: [{ url: "https://x.es/api/stripe/webhook/", status: "enabled", enabled_events: ["invoice.paid"] }] }))).webhook).toBe("fail");
  });

  it("sin clave ni secreto del webhook ni servicio: fallos claros", async () => {
    const checks = byId(await billingDiagnostics({ stripe: null, db: null, env: {}, siteUrl: "https://x.es", shownCents: async () => null }));
    expect(checks).toMatchObject({ key: "fail", whsecret: "fail", service: "fail", enabled: "warn" });
  });
});

describe("confirmCheckoutReturn: casos límite (revisión)", () => {
  it("una sesión aún abierta, aunque figure pagada, no activa nada", async () => {
    const { db, deps } = setup({ status: "open" });
    expect(await confirmCheckoutReturn(deps, "u1", SESSION)).toBe("pending");
    expect(db.table("subscriptions")[0].plan).toBe("free");
  });

  it("una sesión de pago único (paquete) no es una suscripción", async () => {
    const { deps } = setup({ mode: "payment", subscription: null });
    expect(await confirmCheckoutReturn(deps, "u1", SESSION)).toBe("not_found");
  });

  it("una fila sin cliente de Stripe vinculado no acepta ninguna sesión", async () => {
    const { db, deps } = setup({});
    db.table("subscriptions")[0].stripe_customer_id = null;
    expect(await confirmCheckoutReturn(deps, "u1", SESSION)).toBe("forbidden");
    expect(db.table("subscriptions")[0].plan).toBe("free");
  });

  it("una suscripción incompleta queda pendiente", async () => {
    const { deps } = setup({}, "incomplete");
    expect(await confirmCheckoutReturn(deps, "u1", SESSION)).toBe("pending");
  });

  it("con un Price que no reconocemos no se anuncia «plan activo»", async () => {
    const { db, stripe, deps } = setup({});
    const sub = subscription();
    (sub.items.data[0] as unknown as { price: unknown }).price = price("otro_monthly", 990);
    (stripe.subscriptions.retrieve as ReturnType<typeof vi.fn>).mockResolvedValue(sub);
    expect(await confirmCheckoutReturn(deps, "u1", SESSION)).toBe("pending");
    expect(db.table("subscriptions")[0].plan).toBe("free");
  });
});

describe("billingDiagnostics: más causas (revisión)", () => {
  const goodPrices: Record<string, unknown> = {
    digital_monthly: price("digital_monthly", 990, "month", { app_plan: "digital" }),
    digital_yearly: price("digital_yearly", 9900, "year", { app_plan: "digital" }),
    pro_monthly: price("pro_monthly", 1990, "month", { app_plan: "pro" }),
    pro_yearly: price("pro_yearly", 19900, "year", { app_plan: "pro" }),
  };
  const shown: Record<string, number> = { digital_monthly: 990, digital_yearly: 9900, pro_monthly: 1990, pro_yearly: 19900 };
  const env = { BILLING_ENABLED: "true", STRIPE_SECRET_KEY: "sk_test_x", STRIPE_WEBHOOK_SECRET: "whsec_x", STRIPE_TAX_RATE_IVA: "txr_1" };
  const hook = (o: Record<string, unknown> = {}) => ({ url: "https://x.es/api/stripe/webhook", status: "enabled", enabled_events: [...REQUIRED_EVENTS], ...o });

  function fakeStripe(o: { prices?: Record<string, unknown>; endpoints?: unknown[]; tax?: Record<string, unknown>; pricesFail?: boolean } = {}) {
    const prices = o.prices ?? goodPrices;
    return {
      prices: {
        list: vi.fn(async ({ lookup_keys }: { lookup_keys: string[] }) => {
          if (o.pricesFail) throw new Error("timeout");
          return { data: prices[lookup_keys[0]] ? [prices[lookup_keys[0]]] : [] };
        }),
      },
      taxRates: { retrieve: vi.fn(async () => ({ active: true, percentage: 21, inclusive: false, ...o.tax })) },
      webhookEndpoints: { list: vi.fn(async () => ({ data: o.endpoints ?? [hook()] })) },
    } as unknown as Stripe;
  }
  const run = (stripe: Stripe, extra: { db?: FakeDb; founderOffers?: { plan: "digital" | "pro"; monthlyCents: number | null; yearlyCents: number | null; until: string | null }[] } = {}) =>
    billingDiagnostics({ stripe, db: (extra.db ?? new FakeDb()) as unknown as SupabaseClient, env, siteUrl: "https://x.es", shownCents: async (p, i) => shown[`${p}_${i}`] ?? null, founderOffers: extra.founderOffers, now: new Date("2026-12-02T12:00:00Z") });
  const byId = (checks: Awaited<ReturnType<typeof billingDiagnostics>>) => Object.fromEntries(checks.map((c) => [c.id, c.status]));

  it("con oferta de fundador exige su Price con el importe fijado", async () => {
    const offers = [{ plan: "digital" as const, monthlyCents: 790, yearlyCents: null, until: "2027-03-01T00:00:00Z" }];
    expect(byId(await run(fakeStripe(), { founderOffers: offers }))["price-digital_monthly_founder"]).toBe("fail");
    const withFounder = { ...goodPrices, digital_monthly_founder: price("digital_monthly_founder", 790, "month", { app_plan: "digital" }) };
    expect(byId(await run(fakeStripe({ prices: withFounder }), { founderOffers: offers }))["price-digital_monthly_founder"]).toBe("ok");
  });

  it("IVA incluido o de otro tipo, endpoint deshabilitado o duplicado y Stripe caído", async () => {
    expect(byId(await run(fakeStripe({ tax: { inclusive: true } }))).tax).toBe("fail");
    expect(byId(await run(fakeStripe({ tax: { percentage: 10 } }))).tax).toBe("fail");
    expect(byId(await run(fakeStripe({ endpoints: [hook({ status: "disabled" })] }))).webhook).toBe("fail");
    expect(byId(await run(fakeStripe({ endpoints: [hook(), hook()] }))).webhook).toBe("warn");
    expect(byId(await run(fakeStripe({ pricesFail: true })))["price-pro_yearly"]).toBe("fail");
  });

  it("eventos fallidos y eventos atascados", async () => {
    const failed = new FakeDb();
    failed.seed("stripe_webhook_events", [{ event_id: "evt_1", type: "invoice.paid", status: "failed", last_error: "x", received_at: "2026-12-01T10:00:00Z" }]);
    expect(byId(await run(fakeStripe(), { db: failed })).events).toBe("fail");
    const stuck = new FakeDb();
    stuck.seed("stripe_webhook_events", [{ event_id: "evt_2", type: "invoice.paid", status: "processing", last_error: null, received_at: "2026-12-02T11:00:00Z" }]);
    expect(byId(await run(fakeStripe(), { db: stuck })).events).toBe("warn");
    const fresh = new FakeDb();
    fresh.seed("stripe_webhook_events", [{ event_id: "evt_3", type: "invoice.paid", status: "received", last_error: null, received_at: "2026-12-02T11:55:00Z" }]);
    expect(byId(await run(fakeStripe(), { db: fresh })).events).toBe("ok");
  });
});

describe("fallo en producción del 02/12/2026: «No hemos podido abrir el pago»", () => {
  it("sin tipo de IVA configurado no se cobra (se cobraría sin el IVA que se muestra)", async () => {
    const { requireTaxRate, PriceMismatchError } = await import("@/server/billing/checkout");
    vi.stubEnv("STRIPE_TAX_RATE_IVA", "");
    try {
      expect(() => requireTaxRate()).toThrow(PriceMismatchError);
    } finally {
      vi.unstubAllEnvs();
    }
    expect(requireTaxRate()).toBe("txr_test_iva");
  });

  it("los eventos de clientes de otra app de la misma cuenta de Stripe se ignoran (no 500); los nuestros sin vincular siguen fallando", async () => {
    const { syncSubscription } = await import("@/server/billing/sync");
    const sub = { id: "sub_deca", customer: "cus_deca", status: "active", cancel_at_period_end: false, cancel_at: null, schedule: null, items: { data: [{ id: "si", current_period_end: PERIOD_END, price: price("starter", 1000) }] } } as unknown as Stripe.Subscription;
    const foreign = { customers: { retrieve: vi.fn(async () => ({ id: "cus_deca", metadata: { plan_id: "starter" } })) } } as unknown as Stripe;
    const db = new FakeDb();
    await expect(syncSubscription(db as unknown as SupabaseClient, sub, new Date(), foreign)).resolves.toBeUndefined();
    expect(db.table("subscriptions")).toHaveLength(0);
    const deleted = { customers: { retrieve: vi.fn(async () => ({ id: "cus_deca", deleted: true })) } } as unknown as Stripe;
    await expect(syncSubscription(db as unknown as SupabaseClient, sub, new Date(), deleted)).resolves.toBeUndefined();
    const ours = { customers: { retrieve: vi.fn(async () => ({ id: "cus_deca", metadata: { app_user_id: "u9" } })) } } as unknown as Stripe;
    await expect(syncSubscription(db as unknown as SupabaseClient, sub, new Date(), ours)).rejects.toThrow(/sin usuario vinculado/);
  });

  it("al vincular el cliente se crea el perfil si falta (usuarios anteriores a la migración base)", async () => {
    vi.resetModules();
    const db = new FakeDb();
    vi.doMock("@/lib/supabase/server", () => ({ createServiceClient: () => db }));
    vi.doMock("@/server/billing/stripe", () => ({ stripe: () => ({ customers: { create: vi.fn(async () => ({ id: "cus_new" })) } }) }));
    const { ensureCustomer } = await import("@/server/billing/checkout");
    expect(await ensureCustomer("u-sin-perfil", "x@example.com")).toBe("cus_new");
    expect(db.table("profiles")).toMatchObject([{ id: "u-sin-perfil" }]);
    expect(db.table("subscriptions")).toMatchObject([{ user_id: "u-sin-perfil", stripe_customer_id: "cus_new" }]);
    vi.doUnmock("@/lib/supabase/server");
    vi.doUnmock("@/server/billing/stripe");
    vi.resetModules();
  });
});
