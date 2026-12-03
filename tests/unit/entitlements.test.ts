import { describe, expect, it } from "vitest";
import { PLANS } from "@/content/pricing";
import { applyPlanConfig, limitReached, mergeLimits, parseLimits, resolveEntitlements } from "@/server/billing/entitlements";
import { parseEmail, parseEuroToCents, parseExpiry, parseLimitField, parseLimitsForm } from "@/server/admin/plans-form";

const free = PLANS[0];
const digital = PLANS[1];

describe("configuración de planes del backoffice sobre los valores del código", () => {
  it("sin filas devuelve los planes del código", () => {
    expect(applyPlanConfig(null)).toEqual(PLANS);
    expect(applyPlanConfig([])).toEqual(PLANS);
  });

  it("sobrescribe precio mostrado y límites del plan, sin tocar el resto", () => {
    const plans = applyPlanConfig([{ plan_id: "digital", monthly_cents: 1190, yearly_cents: null, limits: { storageMb: 4096, savedSimulations: null } }]);
    const d = plans.find((p) => p.id === "digital")!;
    expect(d.monthly).toBe(11.9);
    expect(d.yearly).toBe(99); // sin valor propio: el del código
    expect(d.limits.storageMb).toBe(4096);
    expect(d.limits.savedSimulations).toBeNull();
    expect(d.limits.assistantMessagesPerMonth).toBe(digital.limits.assistantMessagesPerMonth);
    expect(plans.find((p) => p.id === "free")).toEqual(free);
  });

  it("ignora planes desconocidos y límites inválidos (cae al código)", () => {
    const plans = applyPlanConfig([
      { plan_id: "oro", monthly_cents: 1, yearly_cents: 1, limits: {} },
      { plan_id: "pro", monthly_cents: null, yearly_cents: null, limits: { storageMb: -5, otra: 1 } },
    ]);
    expect(plans).toEqual(PLANS);
  });

  it("parseLimits solo acepta claves conocidas y valores válidos", () => {
    expect(parseLimits({ storageMb: 10, mcpPrivate: true, manualOperationsPerMonth: null })).toEqual({ storageMb: 10, mcpPrivate: true, manualOperationsPerMonth: null });
    expect(parseLimits({ storageMb: 1.5 })).toEqual({});
    expect(parseLimits({ aiDocumentsPerMonth: null })).toEqual({}); // este no admite «sin límite»
    expect(parseLimits("x")).toEqual({});
    expect(mergeLimits(free.limits, { savedSimulations: 9 }).savedSimulations).toBe(9);
    expect(mergeLimits(free.limits, undefined)).toBe(free.limits);
  });
});

describe("derechos del usuario: suscripción + excepción", () => {
  const NOW = new Date("2026-12-01T10:00:00Z");
  const ov = (o: Partial<{ plan_override: string | null; limits: unknown; founder: boolean; locked_monthly_cents: number | null; locked_yearly_cents: number | null; expires_at: string | null }> = {}) => ({
    plan_override: null,
    limits: {},
    founder: false,
    locked_monthly_cents: null,
    locked_yearly_cents: null,
    expires_at: null,
    ...o,
  });

  it("sin suscripción ni excepción: plan gratuito con sus límites", () => {
    const e = resolveEntitlements({ subscription: null, override: null, now: NOW });
    expect(e).toMatchObject({ plan: "free", granted: false, founder: null });
    expect(e.limits).toEqual(free.limits);
  });

  it("una suscripción impagada o cancelada no da plan de pago", () => {
    expect(resolveEntitlements({ subscription: { plan: "pro", status: "past_due" }, override: null, now: NOW }).plan).toBe("free");
    expect(resolveEntitlements({ subscription: { plan: "pro", status: "active" }, override: null, now: NOW }).plan).toBe("pro");
  });

  it("la excepción concede un plan sin suscripción y es «concedido»", () => {
    const e = resolveEntitlements({ subscription: null, override: ov({ plan_override: "digital" }), now: NOW });
    expect(e).toMatchObject({ plan: "digital", subscriptionPlan: "free", granted: true });
    expect(e.limits.storageMb).toBe(digital.limits.storageMb);
  });

  it("la excepción nunca rebaja una suscripción mejor", () => {
    const e = resolveEntitlements({ subscription: { plan: "pro", status: "active" }, override: ov({ plan_override: "digital" }), now: NOW });
    expect(e).toMatchObject({ plan: "pro", granted: false });
  });

  it("una excepción caducada no concede nada; sin caducidad o futura, sí", () => {
    expect(resolveEntitlements({ subscription: null, override: ov({ plan_override: "pro", expires_at: "2026-11-30T00:00:00Z" }), now: NOW }).plan).toBe("free");
    expect(resolveEntitlements({ subscription: null, override: ov({ plan_override: "pro", expires_at: "2027-01-01T00:00:00Z" }), now: NOW })).toMatchObject({ plan: "pro", overrideExpiresAt: "2027-01-01T00:00:00Z" });
  });

  it("límites propios del usuario ganan al plan y al plan configurado", () => {
    const plans = applyPlanConfig([{ plan_id: "free", monthly_cents: null, yearly_cents: null, limits: { manualOperationsPerMonth: 40 } }]);
    expect(resolveEntitlements({ subscription: null, override: null, plans, now: NOW }).limits.manualOperationsPerMonth).toBe(40);
    const e = resolveEntitlements({ subscription: null, override: ov({ limits: { manualOperationsPerMonth: null, savedSimulations: 50 } }), plans, now: NOW });
    expect(e.limits.manualOperationsPerMonth).toBeNull();
    expect(e.limits.savedSimulations).toBe(50);
  });

  it("fundador: se conserva su precio fijado", () => {
    const e = resolveEntitlements({ subscription: { plan: "digital", status: "active" }, override: ov({ founder: true, locked_monthly_cents: 790, locked_yearly_cents: 7900 }), now: NOW });
    expect(e.founder).toEqual({ lockedMonthly: 790, lockedYearly: 7900 });
  });

  it("fundador con una cortesía caducada: la caducidad quita el plan concedido y sus límites, NO la condición de fundador (pagada)", () => {
    const e = resolveEntitlements({
      subscription: { plan: "digital", status: "active" },
      override: ov({ plan_override: "pro", limits: { savedSimulations: 99 }, founder: true, locked_monthly_cents: 790, locked_yearly_cents: 7900, expires_at: "2026-11-01T00:00:00Z" }),
      now: NOW,
    });
    expect(e.plan).toBe("digital");
    expect(e.granted).toBe(false);
    expect(e.limits.savedSimulations).not.toBe(99);
    expect(e.founder).toEqual({ lockedMonthly: 790, lockedYearly: 7900 });
    expect(e.overrideExpiresAt).toBeNull();
  });

  it("limitReached: null es sin límite", () => {
    expect(limitReached(null, 1e9)).toBe(false);
    expect(limitReached(20, 19)).toBe(false);
    expect(limitReached(20, 20)).toBe(true);
  });
});

describe("formularios de /admin/planes/", () => {
  it("precio en euros a céntimos, vacío = el del código", () => {
    expect(parseEuroToCents("9,90")).toEqual({ ok: true, cents: 990 });
    expect(parseEuroToCents("19.9")).toEqual({ ok: true, cents: 1990 });
    expect(parseEuroToCents(" ")).toEqual({ ok: true, cents: null });
    for (const bad of ["abc", "-1", "1,234", "99999999"]) expect(parseEuroToCents(bad).ok, bad).toBe(false);
  });

  it("límites: enteros, «sin» solo donde se admite", () => {
    expect(parseLimitField("storageMb", "2048")).toEqual({ ok: true, value: 2048 });
    expect(parseLimitField("storageMb", "")).toEqual({ ok: true, value: undefined });
    expect(parseLimitField("savedSimulations", "sin")).toEqual({ ok: true, value: null });
    expect(parseLimitField("storageMb", "sin").ok).toBe(false);
    expect(parseLimitField("storageMb", "1.5").ok).toBe(false);
    expect(parseLimitField("storageMb", "99999999999").ok).toBe(false);
  });

  it("parseLimitsForm recoge solo lo rellenado y el MCP privado", () => {
    const f = new FormData();
    f.set("limit_storageMb", "512");
    f.set("limit_manualOperationsPerMonth", "sin");
    f.set("mcpPrivate", "on");
    expect(parseLimitsForm(f)).toEqual({ ok: true, limits: { storageMb: 512, manualOperationsPerMonth: null, mcpPrivate: true } });
    f.set("limit_mcpCallsPerDay", "x");
    expect(parseLimitsForm(f).ok).toBe(false);
  });

  it("caducidad y correo", () => {
    expect(parseExpiry("")).toEqual({ ok: true, iso: null });
    expect(parseExpiry("2027-01-31")).toMatchObject({ ok: true });
    expect(parseExpiry("31/01/2027").ok).toBe(false);
    expect(parseEmail(" Ana@Example.test ")).toEqual({ ok: true, email: "ana@example.test" });
    expect(parseEmail("sin-arroba").ok).toBe(false);
  });
});
