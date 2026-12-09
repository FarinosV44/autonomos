import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { PRICING_APPROVED, PLANS } from "@/content/pricing";
import { allFeatureAccess, featureAccess, FEATURE_MIN_PLAN, loadPlan, planAllows, type FeatureId } from "@/server/billing/features";

const FEATURES = Object.keys(FEATURE_MIN_PLAN) as FeatureId[];

/** Cliente simulado: la suscripción y, opcionalmente, una excepción del usuario (user_plan_overrides). */
function fakeSubs(row: { plan: string; status: string } | null, error = false, override: Record<string, unknown> | null = null) {
  let queried = 0;
  const client = {
    from: (t: string) => {
      expect(["subscriptions", "user_plan_overrides"]).toContain(t);
      if (t === "subscriptions") queried += 1;
      const b: Record<string, unknown> = {};
      b.select = () => b;
      b.eq = () => b;
      b.maybeSingle = async () => (t === "subscriptions" ? { data: row, error: error ? { code: "x" } : null } : { data: override, error: null });
      return b;
    },
  };
  return { client: client as unknown as SupabaseClient, queries: () => queried };
}

describe("límites de plan de las funciones del área privada", () => {
  it("con los cobros cerrados todo está abierto para todos (por defecto en pruebas)", () => {
    expect(PRICING_APPROVED).toBe(false);
    for (const f of FEATURES) expect(planAllows("free", f)).toBe(true);
    for (const f of FEATURES) expect(planAllows("free", f, false)).toBe(true);
  });

  it("con el cobro activo cada función exige su plan: informes y avisos Pro, importador y panel Digital, simulaciones gratis", () => {
    const matrix: Record<string, Record<FeatureId, boolean>> = {
      free: { simulaciones: true, panel: false, explicaciones: false, importador: false, informes: false, alertas: false, renta: false, decisiones: false, asistente: true, libros: false, preparacion: false, amortizaciones: false, conciliacion: false, masiva: false, tesoreria: false },
      digital: { simulaciones: true, panel: true, explicaciones: true, importador: true, informes: false, alertas: false, renta: true, decisiones: false, asistente: true, libros: true, preparacion: true, amortizaciones: false, conciliacion: false, masiva: false, tesoreria: false },
      pro: { simulaciones: true, panel: true, explicaciones: true, importador: true, informes: true, alertas: true, renta: true, decisiones: true, asistente: true, libros: true, preparacion: true, amortizaciones: true, conciliacion: true, masiva: true, tesoreria: true },
      profesional: { simulaciones: true, panel: true, explicaciones: true, importador: true, informes: true, alertas: true, renta: true, decisiones: true, asistente: true, libros: true, preparacion: true, amortizaciones: true, conciliacion: true, masiva: true, tesoreria: true },
    };
    for (const [plan, expected] of Object.entries(matrix)) for (const f of FEATURES) expect(planAllows(plan as never, f, true), `${plan} ${f}`).toBe(expected[f]);
  });

  it("lo anunciado en pricing.ts coincide con el plan mínimo de cada función", () => {
    const listed = (id: string) => PLANS.find((p) => p.id === id)!.features.join(" | ");
    expect(listed("free")).toContain("simulaciones");
    expect(listed("digital")).toContain("Panel");
    expect(listed("digital")).toContain("Importador");
    expect(listed("pro")).toContain("Informes");
    expect(listed("pro")).toContain("Avisos");
  });

  it("sin límites activos no se consulta la base de datos", async () => {
    const { client, queries } = fakeSubs(null);
    expect(await loadPlan(client, "u", false)).toBe("profesional");
    expect((await featureAccess(client, "u", "informes", false)).allowed).toBe(true);
    expect(queries()).toBe(0);
  });

  it("con límites activos lee la suscripción: activa da su plan; impagada, cancelada, ausente o con error, el gratuito", async () => {
    expect(await loadPlan(fakeSubs({ plan: "pro", status: "active" }).client, "u", true)).toBe("pro");
    expect(await loadPlan(fakeSubs({ plan: "digital", status: "trialing" }).client, "u", true)).toBe("digital");
    expect(await loadPlan(fakeSubs({ plan: "pro", status: "past_due" }).client, "u", true)).toBe("free");
    expect(await loadPlan(fakeSubs({ plan: "pro", status: "canceled" }).client, "u", true)).toBe("free");
    expect(await loadPlan(fakeSubs(null).client, "u", true)).toBe("free");
    expect(await loadPlan(fakeSubs({ plan: "pro", status: "active" }, true).client, "u", true)).toBe("free");
  });

  it("una excepción del usuario concede el plan sin suscripción; caducada o ilegible no concede nada", async () => {
    const granted = { plan_override: "pro", limits: {}, founder: false, locked_monthly_cents: null, locked_yearly_cents: null, expires_at: null };
    expect(await loadPlan(fakeSubs(null, false, granted).client, "u", true)).toBe("pro");
    // La suscripción mejor que la excepción manda.
    expect(await loadPlan(fakeSubs({ plan: "pro", status: "active" }, false, { ...granted, plan_override: "digital" }).client, "u", true)).toBe("pro");
    expect(await loadPlan(fakeSubs(null, false, { ...granted, expires_at: "2020-01-01T00:00:00Z" }).client, "u", true)).toBe("free");
    expect(await loadPlan(fakeSubs(null, false, { ...granted, plan_override: "otro" }).client, "u", true)).toBe("free");
    // Con los cobros cerrados no se consulta nada ni siquiera con una excepción.
    expect(await loadPlan(fakeSubs(null, false, granted).client, "u", false)).toBe("profesional");
  });

  it("featureAccess dice qué plan hace falta y allFeatureAccess resume todo con una consulta", async () => {
    const free = fakeSubs({ plan: "free", status: "active" });
    const a = await featureAccess(free.client, "u", "informes", true);
    expect(a).toMatchObject({ allowed: false, plan: "free", requiredPlan: "Pro" });
    const digital = fakeSubs({ plan: "digital", status: "active" });
    const all = await allFeatureAccess(digital.client, "u", true);
    expect(all).toMatchObject({ panel: true, importador: true, informes: false, alertas: false, simulaciones: true });
    expect(digital.queries()).toBe(1);
  });
});
