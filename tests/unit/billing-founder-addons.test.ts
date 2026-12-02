/**
 * Clientes fundadores y paquetes adicionales: precio de fundador (ventana, marca permanente, mostrado = cobrado) y compras sueltas
 * (checkout de pago único, créditos concedidos una sola vez por pago, reembolso, créditos vigentes). Stripe y base de datos simulados.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type Stripe from "stripe";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeDb } from "./helpers/fake-supabase";

const fake = vi.hoisted(() => ({ db: null as unknown }));
const stripeMock = vi.hoisted(() => ({
  prices: { list: vi.fn() },
  subscriptions: { list: vi.fn(async () => ({ data: [] })) },
  customers: { create: vi.fn(async () => ({ id: "cus_new" })), retrieve: vi.fn(async (id: string) => ({ id, metadata: { app_user_id: "u-x" } })) },
  paymentIntents: { retrieve: vi.fn(async () => ({ latest_charge: { id: "ch_1", refunded: false } })) },
  checkout: { sessions: { create: vi.fn(async () => ({ url: "https://checkout.stripe.test/s" })), listLineItems: vi.fn() } },
}));
vi.mock("@/lib/supabase/server", () => ({ createServiceClient: () => fake.db }));
vi.mock("@/server/billing/stripe", () => ({ CHECKOUT_INTEGRATION_ID: "x", stripe: () => stripeMock }));

import { clearPlanConfigCache } from "@/server/billing/entitlements";
import { clearFounderCache, founderPriceCents, resolveSelfServePrice, toOffers, type FounderOffer } from "@/server/billing/founder";
import { addonLookupKey, createAddonCheckout, grantAddonFromSession, loadAddonCredits, packIdFromLookupKey, revokeAddonForCharge, toPack, validityText } from "@/server/billing/addons";
import { assertPriceMatches, createCheckout, PriceMismatchError } from "@/server/billing/checkout";
import { planFromLookupKey, lookupKeyFor } from "@/server/billing/plans";

const NOW = new Date("2026-12-02T10:00:00Z");
const offers: FounderOffer[] = [{ plan: "digital", monthlyCents: 690, yearlyCents: null, until: "2027-03-31T22:59:59.000Z" }];

let db: FakeDb;
beforeEach(() => {
  db = new FakeDb();
  fake.db = db;
  clearPlanConfigCache();
  clearFounderCache();
  stripeMock.prices.list.mockReset();
  stripeMock.checkout.sessions.create.mockClear();
  stripeMock.checkout.sessions.listLineItems.mockReset();
});
afterEach(() => vi.unstubAllEnvs());

describe("Price de fundador", () => {
  it("las claves de Stripe de fundador cuentan como las de su plan y periodo", () => {
    expect(lookupKeyFor("digital", "monthly", { founder: true })).toBe("digital_monthly_founder");
    expect(planFromLookupKey("pro_yearly_founder")).toBe("pro");
    expect(planFromLookupKey("pro_yearly_otro")).toBeNull();
  });

  it("dentro de la fecha lo recibe quien contrata por primera vez; pasada, solo quien ya es fundador", () => {
    expect(founderPriceCents(offers, "digital", "monthly", false, NOW)).toBe(690);
    expect(founderPriceCents(offers, "digital", "monthly", false, new Date("2027-04-01T00:00:00Z"))).toBeNull();
    expect(founderPriceCents(offers, "digital", "monthly", true, new Date("2027-04-01T00:00:00Z"))).toBe(690);
    expect(founderPriceCents(offers, "digital", "yearly", true, NOW)).toBeNull(); // sin precio anual de fundador
    expect(founderPriceCents(offers, "pro", "monthly", true, NOW)).toBeNull();
    expect(founderPriceCents([{ ...offers[0], until: null }], "digital", "monthly", false, NOW)).toBeNull(); // sin fecha: solo marcados
    expect(founderPriceCents([{ ...offers[0], until: null }], "digital", "monthly", true, NOW)).toBe(690);
  });

  it("solo hay oferta en digital y pro, y si hay algún precio", () => {
    const rows = [
      { plan_id: "digital", founder_monthly_cents: 690, founder_yearly_cents: null, founder_until: "2027-03-31T22:59:59Z" },
      { plan_id: "pro", founder_monthly_cents: null, founder_yearly_cents: null, founder_until: null },
      { plan_id: "profesional", founder_monthly_cents: 100, founder_yearly_cents: 100, founder_until: null },
    ];
    expect(toOffers(rows)).toEqual([{ plan: "digital", monthlyCents: 690, yearlyCents: null, until: "2027-03-31T22:59:59Z" }]);
  });

  it("el precio resuelto es el de fundador si procede (y sale de la configuración del admin)", async () => {
    db.seed("plan_config", [{ plan_id: "digital", founder_monthly_cents: 690, founder_yearly_cents: 6900, founder_until: "2099-01-01T00:00:00Z" }]);
    const nuevo = await resolveSelfServePrice(null, "u1", "digital", "monthly", NOW);
    expect(nuevo).toEqual({ plan: "digital", interval: "monthly", lookupKey: "digital_monthly_founder", shownCents: 690, founder: true });
    const anual = await resolveSelfServePrice(null, "u1", "digital", "yearly", NOW);
    expect(anual.shownCents).toBe(6900);
    const pro = await resolveSelfServePrice(null, "u1", "pro", "monthly", NOW);
    expect(pro).toMatchObject({ lookupKey: "pro_monthly", shownCents: 1990, founder: false });
  });

  it("con la oferta cerrada, el fundador marcado conserva su precio y el resto paga el normal", async () => {
    db.seed("plan_config", [{ plan_id: "digital", founder_monthly_cents: 690, founder_yearly_cents: null, founder_until: "2026-01-01T00:00:00Z" }]);
    db.seed("user_plan_overrides", [{ user_id: "fundador", founder: true, plan_override: null, limits: {}, locked_monthly_cents: 690, locked_yearly_cents: null, expires_at: null }]);
    const supabase = db as unknown as SupabaseClient;
    expect((await resolveSelfServePrice(supabase, "fundador", "digital", "monthly", NOW)).founder).toBe(true);
    expect((await resolveSelfServePrice(supabase, "otro", "digital", "monthly", NOW))).toMatchObject({ founder: false, shownCents: 990 });
  });

  it("mostrado = cobrado: el Price de fundador de Stripe ha de tener el importe fijado, en euros y del periodo", () => {
    const ok = { unit_amount: 690, lookup_key: "digital_monthly_founder", currency: "eur", recurring: { interval: "month" } } as Stripe.Price;
    expect(() => assertPriceMatches(ok, 690, "monthly")).not.toThrow();
    expect(() => assertPriceMatches({ ...ok, unit_amount: 700 }, 690, "monthly")).toThrow(PriceMismatchError);
    expect(() => assertPriceMatches({ ...ok, currency: "usd" }, 690, "monthly")).toThrow(PriceMismatchError);
    expect(() => assertPriceMatches(ok, 690, "yearly")).toThrow(PriceMismatchError);
  });

  it("el checkout de un fundador cobra su Price y se niega si Stripe no lo tiene al importe fijado", async () => {
    db.seed("plan_config", [{ plan_id: "digital", founder_monthly_cents: 690, founder_yearly_cents: null, founder_until: "2099-01-01T00:00:00Z" }]);
    db.seed("subscriptions", [{ user_id: "u1", stripe_customer_id: "cus_1" }]);
    stripeMock.prices.list.mockImplementation(async ({ lookup_keys }: { lookup_keys: string[] }) => ({ data: [{ id: `price_${lookup_keys[0]}`, lookup_key: lookup_keys[0], unit_amount: 700, currency: "eur", recurring: { interval: "month" } }] }));
    await expect(createCheckout("u1", "a@b.c", "digital", "monthly")).rejects.toBeInstanceOf(PriceMismatchError);
    expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();

    stripeMock.prices.list.mockImplementation(async ({ lookup_keys }: { lookup_keys: string[] }) => ({ data: [{ id: `price_${lookup_keys[0]}`, lookup_key: lookup_keys[0], unit_amount: 690, currency: "eur", recurring: { interval: "month" } }] }));
    await expect(createCheckout("u1", "a@b.c", "digital", "monthly")).resolves.toBe("https://checkout.stripe.test/s");
    const args = stripeMock.checkout.sessions.create.mock.calls[0] as unknown as [Record<string, unknown>];
    expect(args[0]).toMatchObject({ mode: "subscription", customer: "cus_1", line_items: [{ price: "price_digital_monthly_founder", quantity: 1 }] });
    expect(args[0]).not.toHaveProperty("payment_method_types");
  });
});

describe("paquetes adicionales", () => {
  const pack = { id: "scans_25", label: "25 lecturas", metric: "ai_documents", quantity: 25, price_cents: 490, validity_days: 365, active: true };

  it("regla de caducidad y claves de Stripe", () => {
    expect(validityText(365)).toBe("caducan a los 1 año de la compra");
    expect(validityText(730)).toBe("caducan a los 2 años de la compra");
    expect(validityText(90)).toBe("caducan a los 90 días de la compra");
    expect(validityText(null)).toBe("no caducan");
    expect(addonLookupKey("scans_25")).toBe("addon_scans_25");
    expect(packIdFromLookupKey("addon_scans_25")).toBe("scans_25");
    expect(packIdFromLookupKey("digital_monthly")).toBeNull();
    expect(toPack(pack)).toMatchObject({ priceCents: 490, validityDays: 365 });
  });

  it("el checkout abre un pago único con el Price real y se niega si no tiene el importe mostrado", async () => {
    db.seed("addon_packs", [pack, { ...pack, id: "oculto", active: false }]);
    db.seed("subscriptions", [{ user_id: "u1", stripe_customer_id: "cus_1" }]);
    vi.stubEnv("STRIPE_TAX_RATE_IVA", "txr_iva");
    stripeMock.prices.list.mockResolvedValue({ data: [{ id: "price_addon", lookup_key: "addon_scans_25", unit_amount: 500, currency: "eur", recurring: null }] });
    await expect(createAddonCheckout("u1", "a@b.c", "scans_25")).rejects.toBeInstanceOf(PriceMismatchError);
    await expect(createAddonCheckout("u1", "a@b.c", "oculto")).rejects.toThrow(/no disponible/);
    await expect(createAddonCheckout("u1", "a@b.c", "no_existe")).rejects.toThrow(/no disponible/);

    stripeMock.prices.list.mockResolvedValue({ data: [{ id: "price_addon", lookup_key: "addon_scans_25", unit_amount: 490, currency: "eur", recurring: null }] });
    await expect(createAddonCheckout("u1", "a@b.c", "scans_25")).resolves.toBe("https://checkout.stripe.test/s");
    const [args] = stripeMock.checkout.sessions.create.mock.calls[0] as unknown as [Record<string, unknown>];
    expect(args).toMatchObject({ mode: "payment", customer: "cus_1", line_items: [{ price: "price_addon", quantity: 1, tax_rates: ["txr_iva"] }], client_reference_id: "u1" });
    expect(args).not.toHaveProperty("payment_method_types");
  });

  it("un Price recurrente no se vende como paquete", async () => {
    db.seed("addon_packs", [pack]);
    stripeMock.prices.list.mockResolvedValue({ data: [{ id: "p", lookup_key: "addon_scans_25", unit_amount: 490, currency: "eur", recurring: { interval: "month" } }] });
    await expect(createAddonCheckout("u1", undefined, "scans_25")).rejects.toBeInstanceOf(PriceMismatchError);
  });

  function session(over: Record<string, unknown> = {}) {
    return { id: "cs_1", mode: "payment", payment_status: "paid", customer: "cus_1", payment_intent: "pi_1", amount_subtotal: 490, ...over } as unknown as Stripe.Checkout.Session;
  }
  const deps = () => ({ stripe: stripeMock as unknown as Stripe, db: db as unknown as SupabaseClient });
  const lineItems = (lookup: string, quantity = 1) => ({ data: [{ quantity, price: { lookup_key: lookup } }] });

  it("el pago concede los créditos UNA vez, aunque el evento llegue repetido", async () => {
    db.seed("addon_packs", [pack]).seed("subscriptions", [{ user_id: "u1", stripe_customer_id: "cus_1" }]);
    const granted = new Set<string>();
    db.on("grant_addon_purchase", (a) => {
      if (granted.has(String(a.p_session))) return null;
      granted.add(String(a.p_session));
      return "purchase-1";
    });
    stripeMock.checkout.sessions.listLineItems.mockResolvedValue(lineItems("addon_scans_25"));
    await grantAddonFromSession(deps(), session());
    await grantAddonFromSession(deps(), session());
    expect(db.calls.filter((c) => c.rpc === "grant_addon_purchase")).toHaveLength(2);
    expect(db.calls[0].args).toMatchObject({ p_user: "u1", p_pack: "scans_25", p_session: "cs_1", p_payment_intent: "pi_1" });
    expect(db.table("audit_log")).toHaveLength(1); // solo la primera vez
    expect(db.table("audit_log")[0]).toMatchObject({ action: "addon.granted", meta: { pack: "scans_25", charged_matches_pack: true } });
  });

  it("el paquete sale del Price pagado, no de metadatos; un pago que no es de un paquete se ignora", async () => {
    db.seed("addon_packs", [pack]).seed("subscriptions", [{ user_id: "u1", stripe_customer_id: "cus_1" }]);
    db.on("grant_addon_purchase", () => "p");
    stripeMock.checkout.sessions.listLineItems.mockResolvedValue(lineItems("otro_pago"));
    await grantAddonFromSession(deps(), session({ metadata: { app_pack_id: "scans_25" } }));
    expect(db.calls).toHaveLength(0);
  });

  it("falla (y se reintenta) si el cliente no tiene usuario o la cantidad no es la esperada", async () => {
    db.seed("addon_packs", [pack]);
    db.on("grant_addon_purchase", () => "p");
    stripeMock.checkout.sessions.listLineItems.mockResolvedValue(lineItems("addon_scans_25"));
    await expect(grantAddonFromSession(deps(), session())).rejects.toThrow(/sin usuario vinculado/);
    db.seed("subscriptions", [{ user_id: "u1", stripe_customer_id: "cus_1" }]);
    stripeMock.checkout.sessions.listLineItems.mockResolvedValue(lineItems("addon_scans_25", 2));
    await expect(grantAddonFromSession(deps(), session())).rejects.toThrow(/Cantidad inesperada/);
  });

  it("un reembolso total retira los créditos sin gastar; uno parcial solo se audita", async () => {
    db.on("revoke_addon_purchase", (a) => a.p_payment_intent === "pi_1");
    await revokeAddonForCharge(db as unknown as SupabaseClient, { id: "ch_1", payment_intent: "pi_1", refunded: true } as Stripe.Charge);
    expect(db.calls.map((c) => c.rpc)).toEqual(["revoke_addon_purchase"]);
    expect(db.table("audit_log").map((r) => r.action)).toEqual(["addon.revoked"]);
    await revokeAddonForCharge(db as unknown as SupabaseClient, { id: "ch_2", payment_intent: "pi_1", refunded: false } as Stripe.Charge);
    expect(db.calls).toHaveLength(1);
    expect(db.table("audit_log").map((r) => r.action)).toEqual(["addon.revoked", "addon.partial_refund"]);
  });

  it("los créditos vigentes no cuentan los caducados ni los reembolsados, y avisan de la primera caducidad", async () => {
    db.seed("addon_purchases", [
      { user_id: "u1", status: "active", remaining: 10, expires_at: "2027-06-01T00:00:00Z" },
      { user_id: "u1", status: "active", remaining: 5, expires_at: "2027-01-15T00:00:00Z" },
      { user_id: "u1", status: "active", remaining: 7, expires_at: "2026-11-01T00:00:00Z" }, // caducado
      { user_id: "u1", status: "active", remaining: 3, expires_at: null },
      { user_id: "u1", status: "refunded", remaining: 0, expires_at: null },
      { user_id: "u2", status: "active", remaining: 99, expires_at: null },
    ]);
    expect(await loadAddonCredits(db as unknown as SupabaseClient, "u1", NOW)).toEqual({ remaining: 18, nextExpiry: "2027-01-15T00:00:00Z" });
    db.failing.add("addon_purchases");
    expect(await loadAddonCredits(db as unknown as SupabaseClient, "u1", NOW)).toEqual({ remaining: 0, nextExpiry: null });
  });
});
