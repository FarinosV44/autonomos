import { describe, expect, it } from "vitest";
import { compareAutonomoVsSl } from "../../packages/tax-engine/src/modules/company";

/**
 * Art. 308.1.c regla 1.ª LGSS (con el art. 305.2.b): la base de cotización del socio con control efectivo computa
 * «la totalidad de los rendimientos íntegros, dinerarios o en especie, derivados de la participación en los fondos
 * propios» además de los rendimientos del trabajo. Valores calculados a mano con la tabla 2025/2026 del RETA.
 *
 * Caso: 2026, micro, beneficio 60.000 €, costes extra 1.500 €, sueldo 12.000 €, reparto del 100 %.
 *   beneficio de la sociedad = 60.000 - 12.000 - 1.500 = 46.500
 *   IS micro (19 % hasta 50.000 €) = 46.500 × 0,19 = 8.835  → dividendos = 37.665
 */
const base = { fiscalYear: 2026, region: "madrid", annualProfit: 60000, companyType: "micro", extraCompanyCosts: 1500, adminSalary: 12000, dividendPayout: 100 } as const;

describe("autónomo vs SL: dividendos en la base del RETA del administrador", () => {
  it("por defecto computa sueldo + dividendos (49.665 €) y la cuota sube al tramo de 3.620-4.050 €/mes", () => {
    const s = compareAutonomoVsSl(base).result.sociedad;
    expect(s.dividends).toBe(37665);
    expect(s.corporateTax).toBe(8835);
    expect(s.retaComputableIncome).toBe(49665);
    // 49.665 × 0,97 / 12 = 4.014,59 €/mes → tramo 3.620-4.050, base mínima 1.601,31 → × 31,5 % = 504,41 €/mes
    expect(s.socialSecurity).toBe(504.41 * 12);
  });

  it("con el interruptor desactivado vuelve al cálculo antiguo (solo sueldo) y avisa", () => {
    const r = compareAutonomoVsSl({ ...base, includeDividendsInRetaBase: false });
    expect(r.result.sociedad.retaComputableIncome).toBe(12000);
    // 12.000 × 0,97 / 12 = 970 €/mes → base del tramo 849,67 por debajo del mínimo societario 1.000 → 1.000 × 31,5 % = 315 €/mes
    expect(r.result.sociedad.socialSecurity).toBe(315 * 12);
    expect(r.warnings.join(" ")).toMatch(/desactivado el cómputo de dividendos/);
  });

  it("sin reparto de dividendos no hay nada que computar: igual con o sin interruptor", () => {
    const a = compareAutonomoVsSl({ ...base, dividendPayout: 0 }).result.sociedad;
    const b = compareAutonomoVsSl({ ...base, dividendPayout: 0, includeDividendsInRetaBase: false }).result.sociedad;
    expect(a.retaComputableIncome).toBe(12000);
    expect(a.socialSecurity).toBe(b.socialSecurity);
  });

  it("computar los dividendos nunca baja la cuota y reduce el neto del escenario SL", () => {
    const con = compareAutonomoVsSl(base).result.sociedad;
    const sin = compareAutonomoVsSl({ ...base, includeDividendsInRetaBase: false }).result.sociedad;
    expect(con.socialSecurity).toBeGreaterThan(sin.socialSecurity);
    expect(con.netToOwner).toBeLessThan(sin.netToOwner);
    expect(sin.netToOwner - con.netToOwner).toBeCloseTo(sin.socialSecurity * -1 + con.socialSecurity, 2);
  });

  it("la traza incluye el rendimiento computable y cita el art. 308 LGSS", () => {
    const r = compareAutonomoVsSl(base);
    expect(r.breakdown.some((l) => l.ruleId === "CMP.SL.BASE_RETA")).toBe(true);
    expect(r.sources.some((s) => s.id === "LGSS")).toBe(true);
  });
});
