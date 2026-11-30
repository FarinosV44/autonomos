import { describe, expect, it } from "vitest";
import {
  CALCULATORS,
  applyScaleForTest,
  buildCalendar,
  calculateAutonomoNetIncome,
  calculateCorporateTax,
  calculateIrpf,
  calculateModelo130,
  calculateModelo303,
  calculateRentalIncomeTax,
  calculateRequiredRevenue,
  calculateReta,
  calculateSalaryNet,
  compareAutonomoVsSl,
  getParams,
  nextBusinessDay,
  toIcs,
  workReduction,
  d,
} from "./engine-under-test";

describe("escala progresiva", () => {
  it("aplica la escala estatal 2025 por tramos", () => {
    // 12.450×9,5 % + 7.750×12 % + 9.800×15 %
    expect(applyScaleForTest(30000, getParams(2025).irpf.stateScale).toNumber()).toBe(3582.75);
  });
  it("devuelve cero con base nula o negativa", () => {
    expect(applyScaleForTest(0, getParams(2025).irpf.stateScale).toNumber()).toBe(0);
    expect(applyScaleForTest(-100, getParams(2025).irpf.stateScale).toNumber()).toBe(0);
  });
  it("valor límite exacto de tramo", () => {
    expect(applyScaleForTest(12450, getParams(2025).irpf.stateScale).toNumber()).toBe(1182.75);
  });
});

describe("IRPF", () => {
  it("actividad de 30.000 € con escala supletoria", () => {
    const r = calculateIrpf({ fiscalYear: 2025, region: "otra", activityNetIncome: 30000 });
    expect(r.result.stateQuota).toBe(3055.5);
    expect(r.result.regionalQuota).toBe(3055.5);
    expect(r.result.totalQuota).toBe(6111);
    expect(r.warnings.some((w) => w.includes("supletoria"))).toBe(true);
  });
  it("Comunidad de Madrid aplica su escala autonómica", () => {
    const r = calculateIrpf({ fiscalYear: 2025, region: "madrid", activityNetIncome: 30000 });
    expect(r.result.regionalQuota).toBe(2675.18);
    expect(r.result.totalQuota).toBe(5730.68);
  });
  it("reducción por rendimientos del trabajo (tramo intermedio)", () => {
    expect(workReduction(getParams(2025), d(16000)).toNumber()).toBe(5293);
    expect(workReduction(getParams(2025), d(14852)).toNumber()).toBe(7302);
    expect(workReduction(getParams(2025), d(25000)).toNumber()).toBe(0);
  });
  it("Cataluña: escala DLeg 1/2024", () => {
    expect(applyScaleForTest(30000, getParams(2025).irpf.regionalScales.cataluna).toNumber()).toBe(3655);
  });
  it("reducción art. 32.2.3º: íntegra hasta 8.000 € y nula desde 12.000 €", () => {
    const steps = (n: number) => calculateIrpf({ fiscalYear: 2025, region: "otra", activityNetIncome: n }).breakdown.find((s) => s.ruleId === "IRPF.ACTIVIDAD.REDUCCION")?.value;
    expect(steps(7000)).toBe(-1620);
    expect(steps(10000)).toBe(-(1620 - 0.405 * 2000));
    expect(steps(12000)).toBeUndefined();
    expect(steps(1000)).toBe(-1000);
  });
  it("2026 aplica gastos de difícil justificación del 10 % (máx. 3.000 €)", () => {
    const r = calculateAutonomoNetIncome({ fiscalYear: 2026, annualRevenue: 25000 }).result;
    expect(r.hardToJustifyExpenses).toBeCloseTo((25000 - r.socialSecurityAnnual) * 0.1, 1);
    expect(calculateAutonomoNetIncome({ fiscalYear: 2026, annualRevenue: 90000 }).result.hardToJustifyExpenses).toBe(3000);
  });
  it("renta baja: el mínimo personal deja la cuota a cero", () => {
    const r = calculateIrpf({ fiscalYear: 2025, region: "otra", activityNetIncome: 5000 });
    expect(r.result.totalQuota).toBe(0);
  });
  it("descendientes aumentan el mínimo y reducen la cuota", () => {
    const a = calculateIrpf({ fiscalYear: 2025, region: "otra", activityNetIncome: 40000 });
    const b = calculateIrpf({ fiscalYear: 2025, region: "otra", activityNetIncome: 40000, descendantsAges: [1, 5] });
    expect(b.result.personalFamilyMinimum).toBe(5550 + 2400 + 2800 + 2700);
    expect(b.result.totalQuota).toBeLessThan(a.result.totalQuota);
  });
  it("retenciones: resultado negativo es a devolver", () => {
    const r = calculateIrpf({ fiscalYear: 2025, region: "otra", activityNetIncome: 20000, withholdingsAndPayments: 10000 });
    expect(r.result.result).toBeLessThan(0);
    expect(r.breakdown.at(-1)?.label).toContain("devolver");
  });
  it("rechaza ejercicios no soportados", () => {
    expect(() => calculateIrpf({ fiscalYear: 2019 as never, region: "otra" })).toThrow();
  });
});

describe("RETA", () => {
  it("24.000 € anuales caen en el tramo 8 (2025)", () => {
    const r = calculateReta({ fiscalYear: 2025, annualNetIncomeBeforeSocialSecurity: 24000 });
    expect(r.result.monthlyComputableIncome).toBe(1860);
    expect(r.result.bracket).toBe(8);
    expect(r.result.contributionBase).toBe(1209.15);
    expect(r.result.monthlyFee).toBe(379.67);
  });
  it("rendimientos negativos van al tramo 1", () => {
    expect(calculateReta({ fiscalYear: 2025, annualNetIncomeBeforeSocialSecurity: -5000 }).result.bracket).toBe(1);
  });
  it("tarifa plana fija 80 €/mes", () => {
    const r = calculateReta({ fiscalYear: 2026, annualNetIncomeBeforeSocialSecurity: 40000, flatRate: true });
    expect(r.result.monthlyFee).toBe(80);
    expect(r.result.annualFee).toBe(960);
  });
  it("societario respeta base mínima de 1.000 €", () => {
    const r = calculateReta({ fiscalYear: 2025, annualNetIncomeBeforeSocialSecurity: 6000, corporate: true });
    expect(r.result.contributionBase).toBe(1000);
  });
  it("2026: tipo 31,5 % y parámetros pendientes de verificación", () => {
    const r = calculateReta({ fiscalYear: 2026, annualNetIncomeBeforeSocialSecurity: 24000 });
    expect(r.parameterStatus).toBe("pending_verification");
    expect(r.result.monthlyFee).toBe(380.88); // 1.209,15 × 31,5 %
    expect(calculateReta({ fiscalYear: 2026, annualNetIncomeBeforeSocialSecurity: 0 }).result.monthlyFee).toBe(205.88);
  });
});

describe("Autónomo: neto y facturación necesaria", () => {
  it("neto = ingresos - gastos - cuota - IRPF", () => {
    const r = calculateAutonomoNetIncome({ fiscalYear: 2025, region: "valencia", annualRevenue: 40000, annualExpenses: 5000 }).result;
    expect(r.netIncomeAnnual).toBeCloseTo(40000 - 5000 - r.socialSecurityAnnual - r.irpfAnnual, 2);
    expect(r.hardToJustifyExpenses).toBeLessThanOrEqual(2000);
    expect(r.netIncomeMonthly).toBeCloseTo(r.netIncomeAnnual / 12, 1);
  });
  it("la facturación necesaria reproduce el neto objetivo", () => {
    const r = calculateRequiredRevenue({ fiscalYear: 2025, region: "madrid", targetNetMonthly: 2000, annualExpenses: 3000 });
    expect(Math.abs(r.result.breakdown.netIncomeMonthly - 2000)).toBeLessThan(2);
    expect(r.result.requiredAnnualRevenue).toBeGreaterThan(24000 + 3000);
  });
});

describe("Modelo 130", () => {
  it("2T con pagos previos y retenciones", () => {
    const r = calculateModelo130({ fiscalYear: 2025, quarter: 2, cumulativeIncome: 20000, cumulativeExpenses: 8000, previousPayments: 400, cumulativeWithholdings: 500 });
    expect(r.result.boxes["03"]).toBe(12000);
    expect(r.result.boxes["04"]).toBe(2400);
    expect(r.result.boxes["07"]).toBe(1500);
    expect(r.result.amountToPay).toBe(1500);
    expect(r.result.dueDate).toBe("2025-07-21"); // 20/07/2025 es domingo
  });
  it("minoración de 100 € con rendimientos previos ≤ 9.000 €", () => {
    const r = calculateModelo130({ fiscalYear: 2025, quarter: 1, cumulativeIncome: 5000, cumulativeExpenses: 1000, previousYearNetIncome: 8000 });
    expect(r.result.boxes["13"]).toBe(100);
    expect(r.result.amountToPay).toBe(700);
  });
  it("pérdidas: nada a ingresar", () => {
    const r = calculateModelo130({ fiscalYear: 2025, quarter: 1, cumulativeIncome: 1000, cumulativeExpenses: 3000 });
    expect(r.result.amountToPay).toBe(0);
  });
});

describe("Modelo 303", () => {
  it("liquida repercutido menos soportado", () => {
    const r = calculateModelo303({ fiscalYear: 2026, quarter: 1, sales: [{ base: 10000, rate: 21 }, { base: 1000, rate: 10 }], purchases: [{ base: 3000, rate: 21 }] });
    expect(r.result.totalOutputVat).toBe(2200);
    expect(r.result.totalInputVat).toBe(630);
    expect(r.result.finalResult).toBe(1570);
    expect(r.result.outcome).toBe("a_ingresar");
    expect(r.result.dueDate).toBe("2026-04-20");
  });
  it("aritmética decimal sin errores de coma flotante", () => {
    const r = calculateModelo303({ fiscalYear: 2026, quarter: 2, sales: Array.from({ length: 10 }, () => ({ base: 0.1, rate: 21 as const })) });
    expect(r.result.totalOutputVat).toBe(0.21);
  });
  it("negativo en trimestre intermedio se compensa", () => {
    const r = calculateModelo303({ fiscalYear: 2026, quarter: 2, sales: [{ base: 100, rate: 21 }], purchases: [{ base: 1000, rate: 21 }] });
    expect(r.result.outcome).toBe("a_compensar");
  });
  it("aplica compensaciones previas sin dejar negativo", () => {
    const r = calculateModelo303({ fiscalYear: 2026, quarter: 3, sales: [{ base: 1000, rate: 21 }], previousCompensation: 500 });
    expect(r.result.compensationApplied).toBe(210);
    expect(r.result.finalResult).toBe(0);
  });
});

describe("Sociedades y comparativa", () => {
  it("microempresa: calendario Ley 7/2024", () => {
    expect(calculateCorporateTax({ fiscalYear: 2025, taxableBase: 100000, companyType: "micro" }).result.quota).toBe(21500);
    expect(calculateCorporateTax({ fiscalYear: 2026, taxableBase: 100000, companyType: "micro" }).result.quota).toBe(20000);
  });
  it("beneficio bajo: la SL no sale a cuenta", () => {
    expect(compareAutonomoVsSl({ fiscalYear: 2025, region: "otra", annualProfit: 20000 }).result.recommendation).not.toBe("sociedad");
  });
  it("beneficio alto: la SL resulta más eficiente", () => {
    expect(compareAutonomoVsSl({ fiscalYear: 2025, region: "otra", annualProfit: 150000 }).result.recommendation).toBe("sociedad");
  });
});

describe("Sueldo neto y alquiler", () => {
  it("sueldo neto coherente", () => {
    const r = calculateSalaryNet({ fiscalYear: 2025, region: "madrid", annualGrossSalary: 30000 }).result;
    expect(r.socialSecurityAnnual).toBe(1944); // 6,48 %
    expect(r.netAnnual).toBeCloseTo(30000 - 1944 - r.irpfAnnual, 2);
    expect(r.netPerPayment).toBeCloseTo(r.netAnnual / 14, 1);
  });
  it("alquiler con reducción del 50 %", () => {
    const r = calculateRentalIncomeTax({ fiscalYear: 2025, region: "otra", annualRent: 12000, annualExpenses: 2000, constructionValue: 100000, reductionRate: 50, otherWorkGrossIncome: 30000, otherWorkSocialSecurity: 1944 }).result;
    expect(r.netRentalIncome).toBe(7000);
    expect(r.taxableRentalIncome).toBe(3500);
    expect(r.additionalIrpf).toBeGreaterThan(0);
  });
});

describe("Calendario fiscal", () => {
  it("traslada al siguiente día hábil (fin de semana y Viernes Santo)", () => {
    expect(nextBusinessDay("2025-07-20")).toBe("2025-07-21");
    expect(nextBusinessDay("2026-04-03")).toBe("2026-04-06"); // Viernes Santo 2026
  });
  it("autónomo básico 2026: 303 y 130 trimestrales + 390 + renta", () => {
    const c = buildCalendar({ year: 2026 });
    const models = c.deadlines.map((x) => x.model);
    expect(models.filter((m) => m === "303")).toHaveLength(4);
    expect(models.filter((m) => m === "130")).toHaveLength(4);
    expect(models).toContain("390");
    expect(models).toContain("100");
    expect(c.deadlines[0].date).toBe("2026-01-30");
    expect(c.deadlines.every((x) => x.date.startsWith("2026-"))).toBe(true);
  });
  it("genera iCal válido", () => {
    const ics = toIcs(buildCalendar({ year: 2026 }).deadlines, "2026-11-30T00:00:00Z");
    expect(ics.startsWith("BEGIN:VCALENDAR")).toBe(true);
    expect(ics).toContain("DTSTART;VALUE=DATE:20260130");
  });
});

describe("Registro de calculadoras y reproducibilidad", () => {
  it("nombres MCP únicos y válidos", () => {
    const names = CALCULATORS.map((c) => c.mcpName);
    expect(new Set(names).size).toBe(names.length);
    for (const n of names) expect(n).toMatch(/^[a-z][a-z0-9_]{2,63}$/);
  });
  it("el mismo input produce el mismo calculationId; otro ejercicio, otro id", () => {
    const a = calculateIrpf({ fiscalYear: 2025, region: "otra", activityNetIncome: 30000 });
    const b = calculateIrpf({ region: "otra", activityNetIncome: 30000, fiscalYear: 2025 });
    const c = calculateIrpf({ fiscalYear: 2026, region: "otra", activityNetIncome: 30000 });
    expect(a.calculationId).toBe(b.calculationId);
    expect(a.calculationId).not.toBe(c.calculationId);
    expect(a).toEqual(b);
  });
  it("todos los resultados llevan fuentes, versión y advertencia de estimación", () => {
    const r = calculateAutonomoNetIncome({ annualRevenue: 30000 });
    expect(r.sources.length).toBeGreaterThan(0);
    expect(r.engineVersion).toMatch(/^\d+\.\d+\.\d+$/);
    expect(r.rulesetVersion).toMatch(/^2026@/);
    expect(r.isEstimate).toBe(true);
    expect(r.breakdown.length).toBeGreaterThan(3);
  });
});
