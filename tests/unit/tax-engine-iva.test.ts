import { describe, expect, it } from "vitest";
import { CALCULATORS, calculateInvoice, calculateModelo390, calculateVat, checkModelo347, getCalculator, getParams } from "./engine-under-test";

describe("Calculadora de IVA (sumar o quitar)", () => {
  it("suma el 21 % a una base", () => {
    const r = calculateVat({ amount: 1000, rate: 21, mode: "add" }).result;
    expect(r).toMatchObject({ base: 1000, vatAmount: 210, total: 1210, rate: 21 });
  });
  it("quita el 21 % a un total (dividir entre 1,21)", () => {
    const r = calculateVat({ amount: 1210, rate: 21, mode: "remove" }).result;
    expect(r).toMatchObject({ base: 1000, vatAmount: 210, total: 1210 });
  });
  it("al quitar el IVA, base + cuota = total aunque haya redondeo", () => {
    const r = calculateVat({ amount: 100, rate: 21, mode: "remove" }).result;
    expect(r.base).toBe(82.64);
    expect(r.vatAmount).toBe(17.36);
    expect(r.base + r.vatAmount).toBeCloseTo(100, 2);
  });
  it("tipos reducido y superreducido", () => {
    expect(calculateVat({ amount: 50, rate: 10, mode: "add" }).result.total).toBe(55);
    expect(calculateVat({ amount: 104, rate: 4, mode: "remove" }).result.base).toBe(100);
  });
  it("los tipos válidos coinciden con los parámetros del ejercicio", () => {
    const p = getParams(2026);
    for (const rate of [p.iva.general, p.iva.reduced, p.iva.superReduced]) {
      expect(() => calculateVat({ amount: 1, rate: rate as 21 | 10 | 4 })).not.toThrow();
    }
    expect(() => calculateVat({ amount: 1, rate: 7 as unknown as 21 })).toThrow();
  });
  it("rechaza importes negativos", () => {
    expect(() => calculateVat({ amount: -5 })).toThrow();
  });
  it("cita los artículos 90 y 91 de la Ley del IVA", () => {
    expect(calculateVat({ amount: 10 }).sources[0].reference).toContain("90 y 91");
  });
});

describe("Factura con IVA y retención de IRPF", () => {
  it("profesional con retención general: 1.000 € de base", () => {
    const r = calculateInvoice({ amount: 1000, vatRate: 21, withholding: "professional" }).result;
    expect(r).toMatchObject({ base: 1000, vatAmount: 210, withholdingRate: 15, withholdingAmount: 150, invoiceTotal: 1210, amountToReceive: 1060 });
  });
  it("tipo reducido de inicio de actividad sale de los parámetros", () => {
    const p = getParams(2026);
    const r = calculateInvoice({ amount: 1000, withholding: "professional_new" }).result;
    expect(r.withholdingRate).toBe(p.irpf.professionalWithholdingNewRate);
    expect(r.amountToReceive).toBe(1000 + 210 - (1000 * p.irpf.professionalWithholdingNewRate) / 100);
  });
  it("sin retención: el líquido es el total", () => {
    const r = calculateInvoice({ amount: 500, vatRate: 10 }).result;
    expect(r.withholdingAmount).toBe(0);
    expect(r.amountToReceive).toBe(r.invoiceTotal);
    expect(r.invoiceTotal).toBe(550);
  });
  it("al revés: desde el líquido que quieres cobrar", () => {
    const r = calculateInvoice({ amount: 1060, amountType: "net", withholding: "professional" }).result;
    expect(r.base).toBe(1000);
    expect(r.amountToReceive).toBe(1060);
  });
  it("avisa si el redondeo impide cuadrar el líquido exacto", () => {
    const out = calculateInvoice({ amount: 1000, amountType: "net", withholding: "professional" });
    expect(Math.abs(out.result.amountToReceive - 1000)).toBeLessThanOrEqual(0.01);
    if (out.result.amountToReceive !== 1000) expect(out.warnings.some((w) => w.includes("redondeo"))).toBe(true);
  });
  it("IVA exento (0 %) avisa de que hay que citar la exención", () => {
    const out = calculateInvoice({ amount: 300, vatRate: 0 });
    expect(out.result.vatAmount).toBe(0);
    expect(out.warnings.some((w) => w.includes("exención"))).toBe(true);
  });
});

describe("Modelo 390", () => {
  const base = { fiscalYear: 2026 as const, sales: [{ base: 40000, rate: 21 as const }], purchases: [{ base: 6000, rate: 21 as const }] };
  it("resume el IVA del año", () => {
    const r = calculateModelo390(base).result;
    expect(r.totalOutputVat).toBe(8400);
    expect(r.totalInputVat).toBe(1260);
    expect(r.generalRegimeResult).toBe(7140);
    expect(r.finalResult).toBe(7140);
    expect(r.reconciliationDifference).toBeNull();
  });
  it("el plazo sale del calendario: 390 de 2026 hasta el 1 de febrero de 2027 (30 de enero es sábado)", () => {
    expect(calculateModelo390(base).result.dueDate).toBe("2027-02-01");
    expect(calculateModelo390({ ...base, fiscalYear: 2025 }).result.dueDate).toBe("2026-01-30");
  });
  it("comprueba que cuadra con los 303", () => {
    const ok = calculateModelo390({ ...base, quarterlyResults: [1000, 2000, 2000, 2140] });
    expect(ok.result.reconciliationDifference).toBe(0);
    expect(ok.warnings.some((w) => w.includes("no cuadra"))).toBe(false);
    const ko = calculateModelo390({ ...base, quarterlyResults: [1000, 2000, 2000, 2000] });
    expect(ko.result.reconciliationDifference).toBe(140);
    expect(ko.warnings.some((w) => w.includes("no cuadra"))).toBe(true);
  });
  it("aplica compensaciones de ejercicios anteriores", () => {
    const r = calculateModelo390({ ...base, previousCompensation: 500 }).result;
    expect(r.compensationApplied).toBe(500);
    expect(r.finalResult).toBe(6640);
  });
});

describe("Modelo 347", () => {
  it("cliente que supera el umbral por poco: se declara con clave B", () => {
    const r = checkModelo347({ fiscalYear: 2026, amountQ1: 1000, amountQ2: 1000, amountQ3: 1000, amountQ4: 10 }).result;
    expect(r.annualAmount).toBe(3010);
    expect(r.mustDeclare).toBe(true);
    expect(r.key).toBe("B");
    expect(r.quarterlyAmounts).toEqual([1000, 1000, 1000, 10]);
  });
  it("exactamente el umbral no obliga (hay que superarlo)", () => {
    const p = getParams(2026);
    const r = checkModelo347({ amountQ1: p.modelo347.threshold }).result;
    expect(r.mustDeclare).toBe(false);
  });
  it("proveedor: clave A", () => {
    expect(checkModelo347({ operationType: "purchases", amountQ2: 5000 }).result.key).toBe("A");
  });
  it("operaciones con retención de IRPF no se incluyen", () => {
    const r = checkModelo347({ amountQ1: 20000, withholdingApplied: true }).result;
    expect(r.mustDeclare).toBe(false);
    expect(r.decision).toContain("retención");
  });
  it("cobros en efectivo por encima del umbral se declaran aparte", () => {
    const out = checkModelo347({ amountQ1: 8000, cashReceived: 7000 });
    expect(out.result.cashToReport).toBe(7000);
    expect(out.warnings.length).toBeGreaterThan(0);
    expect(checkModelo347({ amountQ1: 8000, cashReceived: 6000 }).result.cashToReport).toBe(0);
  });
  it("plazo del calendario: 347 de 2026 hasta el 1 de marzo de 2027 (28 de febrero es domingo)", () => {
    expect(checkModelo347({ fiscalYear: 2026, amountQ1: 1 }).result.dueDate).toBe("2027-03-01");
    expect(checkModelo347({ fiscalYear: 2025, amountQ1: 1 }).result.dueDate).toBe("2026-03-02");
  });
});

describe("Registro de las nuevas calculadoras", () => {
  it("están en el catálogo público (web, API y MCP)", () => {
    for (const id of ["vat", "invoice", "modelo-390", "modelo-347"]) expect(getCalculator(id)).toBeTruthy();
    expect(CALCULATORS.map((c) => c.mcpName)).toEqual(expect.arrayContaining(["calculate_vat", "calculate_invoice", "calculate_model_390", "check_model_347"]));
  });
});
