import { describe, expect, it } from "vitest";
import { compareAutonomoVsSl } from "../../packages/tax-engine/src/modules/company";

// Regresión: la búsqueda del sueldo óptimo recorría el beneficio en pasos de 500 €
// (100 M → ~50 s de CPU en una sola petición pública).
describe("autónomo vs SL: coste acotado de la búsqueda", () => {
  it("un beneficio de 100 M se calcula en poco tiempo y el sueldo es múltiplo de 500", () => {
    const t = performance.now();
    const r = compareAutonomoVsSl({ fiscalYear: 2026, region: "madrid", annualProfit: 100_000_000 });
    expect(performance.now() - t).toBeLessThan(3000);
    expect(r.result.sociedad.adminSalary % 500).toBe(0);
  });

  it("hasta 100.000 € encuentra el mismo sueldo que recorrer todos los múltiplos de 500", () => {
    for (const annualProfit of [0, 499, 30_000, 60_000, 99_500, 100_000]) {
      const auto = compareAutonomoVsSl({ fiscalYear: 2026, region: "madrid", annualProfit });
      let best = -Infinity;
      for (let s = 0; s <= annualProfit; s += 500) {
        const r = compareAutonomoVsSl({ fiscalYear: 2026, region: "madrid", annualProfit, adminSalary: s }).result.sociedad;
        best = Math.max(best, r.netToOwner + r.retainedInCompany);
      }
      expect(auto.result.sociedad.netToOwner + auto.result.sociedad.retainedInCompany).toBeCloseTo(best, 2);
    }
  }, 60_000);
});
