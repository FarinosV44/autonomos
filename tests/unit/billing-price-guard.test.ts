import { describe, expect, it, vi } from "vitest";
import { madridMonthStartIso } from "@/lib/madrid-date";
import { monthlyMessageLimit } from "@/server/assistant/config";
import { planLimitMessage } from "@/server/billing/limits";

let unitAmount = 1000;
vi.mock("@/server/billing/stripe", () => ({
  CHECKOUT_INTEGRATION_ID: "x",
  stripe: () => ({ prices: { list: async () => ({ data: [{ id: "price_1", unit_amount: unitAmount, lookup_key: "digital_monthly", currency: "eur", recurring: { interval: "month" } }] }) } }),
}));
vi.mock("@/lib/supabase/server", () => ({ createServiceClient: () => null }));

describe("precio mostrado = precio cobrado", () => {
  it("el checkout se niega si el Price de Stripe no es el importe mostrado", async () => {
    const { createCheckout, PriceMismatchError } = await import("@/server/billing/checkout");
    unitAmount = 1000; // Stripe cobra 10,00 € y se muestra 9,90 €
    await expect(createCheckout("u", "a@b.c", "digital", "monthly")).rejects.toBeInstanceOf(PriceMismatchError);
  });

  it("si coincide, pasa de largo (y falla después, por no haber cliente de pagos en la prueba)", async () => {
    const { createCheckout, PriceMismatchError } = await import("@/server/billing/checkout");
    unitAmount = 990;
    const err = await createCheckout("u", "a@b.c", "digital", "monthly").catch((e) => e);
    expect(err).not.toBeInstanceOf(PriceMismatchError);
    expect(String(err.message)).toMatch(/Pagos no configurados/);
  });

  it("el importe mostrado sale de la configuración efectiva (anual, 99 €)", async () => {
    const { shownCents } = await import("@/server/billing/checkout");
    expect(await shownCents("digital", "yearly")).toBe(9900);
    expect(await shownCents("profesional", "yearly")).toBe(43900);
  });
});

describe("mes de Madrid y mensajes de límite", () => {
  it("el mes empieza a medianoche de Madrid con el desfase real (invierno +1, verano +2)", () => {
    expect(madridMonthStartIso(new Date("2026-12-15T10:00:00Z"))).toBe("2026-11-30T23:00:00.000Z");
    expect(madridMonthStartIso(new Date("2026-07-15T10:00:00Z"))).toBe("2026-06-30T22:00:00.000Z");
    // 31 de octubre 23:30 UTC ya es noviembre en Madrid (CET)
    expect(madridMonthStartIso(new Date("2026-10-31T23:30:00Z"))).toBe("2026-10-31T23:00:00.000Z");
  });

  it("el cupo del asistente usa el límite efectivo del usuario cuando hay cobro", () => {
    expect(monthlyMessageLimit("digital", true)).toBe(100);
    expect(monthlyMessageLimit("digital", true, 7)).toBe(7);
    expect(monthlyMessageLimit("digital", false, 7)).toBe(30);
  });

  it("los errores de los disparadores de la base de datos se traducen", () => {
    expect(planLimitMessage({ message: "plan_limit:manual_operations" })).toMatch(/operaciones manuales/);
    expect(planLimitMessage({ message: "plan_limit:storage" })).toMatch(/almacenamiento/);
    expect(planLimitMessage({ message: "plan_limit:simulations" })).toMatch(/simulaciones/);
    expect(planLimitMessage({ message: "otra cosa" })).toBeNull();
    expect(planLimitMessage(null)).toBeNull();
  });
});
