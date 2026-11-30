import { describe, expect, it } from "vitest";
import { CALCULATORS, ENGINE_VERSION, calculateModelo131, getCalculator, getParams, modelo131Rate } from "./engine-under-test";

/**
 * Modelo 131: art. 110.1.b) RIRPF («el 4 por ciento de los rendimientos netos [...] sólo una persona asalariada
 * el 3 por ciento [...] no dispone de personal asalariado el 2 por ciento») y art. 110.3 (deducciones).
 * Textos del BOE consultados el 30/11/2026; casillas de las instrucciones de la AEAT.
 */
describe("Modelo 131: porcentaje según el personal asalariado", () => {
  it("0 unidades 2 %, de 0,01 a 1 el 3 % y más de 1 el 4 %", () => {
    expect(modelo131Rate(0, 2026)).toBe(2);
    expect(modelo131Rate(0.01, 2026)).toBe(3);
    expect(modelo131Rate(1, 2026)).toBe(3);
    expect(modelo131Rate(1.01, 2026)).toBe(4);
    expect(modelo131Rate(5, 2026)).toBe(4);
  });
  it("sale de los parámetros del ejercicio", () => {
    const m = getParams(2026).modelo131;
    expect([m.rateNoEmployees, m.rateOneEmployee, m.rateMoreThanOne]).toEqual([2, 3, 4]);
    expect(getParams(2025).modelo131).toEqual(m);
  });
  it("aplica el porcentaje a la casilla 01 completa, sin dividirla entre cuatro", () => {
    const base = { fiscalYear: 2026 as const, quarter: 1 as const, netIncome: 20000, previousYearNetIncome: 15000 };
    expect(calculateModelo131({ ...base, employeeUnits: 0 }).result.boxes["02"]).toBe(400);
    expect(calculateModelo131({ ...base, employeeUnits: 1 }).result.boxes["02"]).toBe(600);
    expect(calculateModelo131({ ...base, employeeUnits: 2 }).result.boxes["02"]).toBe(800);
    expect(calculateModelo131({ ...base, employeeUnits: 2 }).result.rate).toBe(4);
  });
  it("redondea las unidades a dos decimales", () => {
    const out = calculateModelo131({ quarter: 1, netIncome: 1000, employeeUnits: 1.004, previousYearNetIncome: 50000 });
    expect(out.result.rate).toBe(3);
    expect(out.warnings.join(" ")).toContain("redondeado");
  });
});

describe("Modelo 131: casillas, deducciones y resultado", () => {
  const base = { fiscalYear: 2026 as const, quarter: 1 as const, netIncome: 20000, employeeUnits: 1, previousYearNetIncome: 15000 };

  it("casilla a casilla: 07 − 08 − 09 = 10 y 15 es lo que se ingresa", () => {
    const out = calculateModelo131({ ...base, withholdings: 150, previousYearNetIncome: 8000 });
    expect(out.result.boxes).toMatchObject({ "01": 20000, "02": 600, "07": 600, "08": 150, "09": 100, "10": 350, "11": 0, "12": 0, "13": 350, "14": 0, "15": 350 });
    expect(out.result.amountToPay).toBe(350);
    expect(out.result.declarationType).toBe("ingreso");
    expect(out.result.isNegative).toBe(false);
  });

  it("minoración del art. 110.3.c): 100, 75, 50 y 25 € según el rendimiento del año anterior, y nada por encima de 12.000 €", () => {
    const min = (v: number | undefined) => calculateModelo131({ ...base, previousYearNetIncome: v }).result.boxes["09"];
    expect(min(0)).toBe(100);
    expect(min(9000)).toBe(100);
    expect(min(9000.01)).toBe(75);
    expect(min(10000)).toBe(75);
    expect(min(10000.01)).toBe(50);
    expect(min(11000)).toBe(50);
    expect(min(11000.01)).toBe(25);
    expect(min(12000)).toBe(25);
    expect(min(12000.01)).toBe(0);
    expect(min(undefined)).toBe(0);
  });

  it("sin el rendimiento del año anterior avisa de la posible minoración", () => {
    const out = calculateModelo131({ ...base, previousYearNetIncome: undefined });
    expect(out.warnings.join(" ")).toContain("casilla 09");
  });

  it("negativo en el 1T a 3T: «a deducir» y se aplica en el pago siguiente por la casilla 11 (art. 110.3.b.1.º y c)", () => {
    const q1 = calculateModelo131({ fiscalYear: 2026, quarter: 1, netIncome: 3000, employeeUnits: 0, previousYearNetIncome: 5000 });
    // 2 % de 3.000 = 60; menos 100 de minoración = −40
    expect(q1.result.boxes["10"]).toBe(-40);
    expect(q1.result.declarationType).toBe("a_deducir");
    expect(q1.result.amountToDeductLater).toBe(40);
    expect(q1.result.amountToPay).toBe(0);
    expect(q1.result.isNegative).toBe(true);
    const q2 = calculateModelo131({ fiscalYear: 2026, quarter: 2, netIncome: 3000, employeeUnits: 0, previousNegativeResults: 40 });
    expect(q2.result.boxes).toMatchObject({ "10": 60, "11": 40, "13": 20, "15": 20 });
    expect(q2.result.amountToPay).toBe(20);
  });

  it("la casilla 11 nunca supera la 10 ni se usa si la 10 es negativa", () => {
    const big = calculateModelo131({ fiscalYear: 2026, quarter: 3, netIncome: 3000, employeeUnits: 0, previousNegativeResults: 500 });
    expect(big.result.boxes).toMatchObject({ "10": 60, "11": 60, "15": 0 });
    expect(big.result.declarationType).toBe("negativa");
    const neg = calculateModelo131({ fiscalYear: 2026, quarter: 3, netIncome: 3000, employeeUnits: 0, previousYearNetIncome: 0, previousNegativeResults: 500 });
    expect(neg.result.boxes["11"]).toBe(0);
  });

  it("negativo en el 4T: declaración negativa y nada que deducir después", () => {
    const out = calculateModelo131({ fiscalYear: 2026, quarter: 4, netIncome: 3000, employeeUnits: 0, previousYearNetIncome: 5000 });
    expect(out.result.declarationType).toBe("negativa");
    expect(out.result.amountToDeductLater).toBe(0);
    expect(out.result.amountToPay).toBe(0);
    expect(out.warnings.join(" ")).toContain("4T");
  });

  it("resultado cero es declaración negativa", () => {
    const out = calculateModelo131({ fiscalYear: 2026, quarter: 2, netIncome: 0 });
    expect(out.result.declarationType).toBe("negativa");
    expect(out.warnings.join(" ")).toContain("ninguna base");
  });

  it("Ceuta y Melilla reducen los porcentajes un 60 % (art. 110.2): 4 % pasa a 1,6 %", () => {
    const out = calculateModelo131({ ...base, employeeUnits: 2, ceutaMelilla: true });
    expect(out.result.rate).toBe(1.6);
    expect(out.result.boxes["02"]).toBe(320);
    expect(calculateModelo131({ ...base, employeeUnits: 0, ceutaMelilla: true }).result.rate).toBe(0.8);
  });

  it("sin datos-base: 2 % de las ventas del trimestre (casillas 03 y 04), y se suma a la 02", () => {
    const out = calculateModelo131({ ...base, salesWithoutDataBase: 5000 });
    expect(out.result.boxes).toMatchObject({ "03": 5000, "04": 100, "02": 600, "07": 700 });
  });

  it("agrícolas, ganaderas y forestales: 2 % de los ingresos del trimestre y 25 % menos para jóvenes agricultores (casillas 05 y 06)", () => {
    const plain = calculateModelo131({ fiscalYear: 2026, quarter: 2, agriculturalRevenue: 10000, previousYearNetIncome: 50000 });
    expect(plain.result.boxes).toMatchObject({ "05": 10000, "06": 200, "07": 200, "15": 200 });
    expect(plain.warnings.join(" ")).toContain("70 %");
    const young = calculateModelo131({ fiscalYear: 2026, quarter: 2, agriculturalRevenue: 10000, youngFarmer: true, previousYearNetIncome: 50000 });
    expect(young.result.boxes["06"]).toBe(150);
  });

  it("una complementaria resta el resultado a ingresar de la anterior (casilla 14)", () => {
    const out = calculateModelo131({ ...base, previousResult: 500 });
    expect(out.result.boxes).toMatchObject({ "13": 600, "14": 500, "15": 100 });
    expect(out.result.amountToPay).toBe(100);
    const bad = calculateModelo131({ ...base, previousResult: 700 });
    expect(bad.warnings.join(" ")).toContain("complementaria");
  });

  it("redondea a céntimos", () => {
    // 3 % de 10.001,50 = 300,045 → 300,05 (mitad hacia arriba)
    expect(calculateModelo131({ ...base, netIncome: 10001.5 }).result.boxes["02"]).toBe(300.05);
  });

  it("el plazo sale del calendario del motor: día 20 y, en el 4T, el 30 de enero (o el siguiente hábil)", () => {
    const due = (q: 1 | 2 | 3 | 4) => calculateModelo131({ ...base, quarter: q }).result.dueDate;
    expect(due(1)).toBe("2026-04-20");
    expect(due(2)).toBe("2026-07-20");
    expect(due(3)).toBe("2026-10-20");
    expect(due(4)).toBe("2027-02-01");
  });

  it("rechaza datos no válidos", () => {
    expect(() => calculateModelo131({ ...base, netIncome: -1 })).toThrow();
    expect(() => calculateModelo131({ ...base, employeeUnits: -0.5 })).toThrow();
    expect(() => calculateModelo131({ ...base, quarter: 5 as 4 })).toThrow();
    expect(() => calculateModelo131({ ...base, fiscalYear: 2024 as 2026 })).toThrow();
  });

  it("es determinista y cita sus fuentes", () => {
    const a = calculateModelo131(base);
    const b = calculateModelo131(base);
    expect(a.calculationId).toBe(b.calculationId);
    expect(a.engineVersion).toBe(ENGINE_VERSION);
    const ids = a.sources.map((s) => s.id);
    expect(ids).toEqual(expect.arrayContaining(["AEAT_131", "ORDEN_130_131", "RIRPF", "AEAT_CALENDARIO"]));
    expect(a.rulesetVersion).toBe("2026@2026.1.3");
  });
});

describe("Registro de calculadoras: modelo 131", () => {
  it("está disponible para web, API y MCP", () => {
    expect(CALCULATORS.map((c) => c.mcpName)).toContain("calculate_model_131");
    expect(getCalculator("modelo-131")?.mcpName).toBe("calculate_model_131");
  });
  it("la versión del motor es 0.5.0 (calculadora pública nueva)", () => {
    expect(ENGINE_VERSION).toBe("0.5.0");
  });
});
