import { calculateAutonomoNetIncome } from "@cuadra/tax-engine";
import { describe, expect, it } from "vitest";
import { homeExample, HOME_EXAMPLE, nextDeadlineGroups } from "@/lib/home-example";

describe("ejemplo de la portada (todo sale del motor)", () => {
  it("303 de un trimestre tipo: IVA repercutido 21 % de 11.250 € menos soportado 21 % de 750 €", () => {
    // 11.250 × 0,21 = 2.362,50; 750 × 0,21 = 157,50; diferencia 2.205,00.
    expect(homeExample("2026-12-01").quarterly303).toBe(2205);
  });

  it("130 de un trimestre tipo: 20 % de (ingresos - gastos - cuota de autónomos del trimestre)", () => {
    const e = HOME_EXAMPLE;
    const ss = calculateAutonomoNetIncome({ annualRevenue: e.annualRevenue, annualExpenses: e.annualExpenses, region: e.region }).result.socialSecurityAnnual;
    const expected = Math.round(0.2 * (e.annualRevenue / 4 - (e.annualExpenses + ss) / 4) * 100) / 100;
    expect(homeExample("2026-12-01").quarterly130).toBeCloseTo(expected, 2);
  });

  it("el neto mensual es el de la calculadora", () => {
    const e = HOME_EXAMPLE;
    const net = calculateAutonomoNetIncome({ annualRevenue: e.annualRevenue, annualExpenses: e.annualExpenses, region: e.region }).result.netIncomeMonthly;
    expect(homeExample("2026-12-01").netMonthly).toBe(net);
  });

  it("plazos desde el 1/12/2026: 4T de 2026 el 30/01/2027 pasa al lunes 1/02/2027; después 1T (20/04) y 2T (20/07)", () => {
    // 30/01/2027 es sábado (nextBusinessDay lo traslada al lunes 1 de febrero); 20/04/2027 es martes; 20/07/2027 es martes.
    const g = nextDeadlineGroups("2026-12-01", 3);
    expect(g.map((x) => x.date)).toEqual(["2027-02-01", "2027-04-20", "2027-07-20"]);
    expect(g[0].models).toEqual(["130", "303", "390"]);
    expect(g[1].models).toEqual(["130", "303"]);
  });

  it("un plazo que ya venció no aparece", () => {
    expect(nextDeadlineGroups("2027-02-02", 1)[0].date).toBe("2027-04-20");
  });
});
