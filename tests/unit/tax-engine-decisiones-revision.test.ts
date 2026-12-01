import { describe, expect, it } from "vitest";
import { calculateDecisions2027, calculateReta, calculateRentaAutonomo, compareAutonomoVsSl, getParams, type DecisionItem } from "./engine-under-test";

const decision = (r: ReturnType<typeof calculateDecisions2027>, id: DecisionItem["id"]) => r.result.decisions.find((x) => x.id === id)!;
const figure = (item: DecisionItem, startsWith: string) => item.figures.find((f) => f.label.startsWith(startsWith))!.value;

describe("Decisiones 2027 (revisión): módulos frente a directa simplificada", () => {
  const input = { region: "otra" as const, annualRevenue: 60000, annualExpenses: 10000, moduleNetIncome: 20000 };
  const ss = calculateReta({ fiscalYear: 2026, annualNetIncomeBeforeSocialSecurity: 50000 }).result.annualFee;

  it("quien está en módulos se compara con la directa SIMPLIFICADA (con difícil justificación), no sin ella", () => {
    // 2027: (50.000 - cuota) x 5 % supera 2.000 => tope de 2.000. Rendimiento = 48.000 - cuota.
    expect((50000 - ss) * 0.05).toBeGreaterThan(2000);
    const net = 48000 - ss;
    expect(net).toBeGreaterThan(35200);
    expect(net).toBeLessThan(60000);
    // Escala estatal: 1.182,75 + 930 + 2.250 + (net - 35.200) x 18,5 % - 527,25; por dos (región «otra»)
    const quota = 2 * (1182.75 + 930 + 2250 + (net - 35200) * 0.185 - 527.25);
    const inModules = decision(calculateDecisions2027({ ...input, irpfRegime: "modulos" }), "modulos_directa");
    expect(figure(inModules, "Rendimiento neto en directa simplificada")).toBeCloseTo(net, 2);
    expect(figure(inModules, "IRPF en directa simplificada")).toBeCloseTo(quota, 1);
    const inDirect = decision(calculateDecisions2027({ ...input, irpfRegime: "directa_simplificada" }), "modulos_directa");
    expect(figure(inDirect, "IRPF en directa simplificada")).toBeCloseTo(quota, 1);
    // Quien está en directa normal compara igualmente contra la simplificada.
    const normal = decision(calculateDecisions2027({ ...input, irpfRegime: "directa_normal" }), "modulos_directa");
    expect(figure(normal, "IRPF en directa simplificada")).toBeCloseTo(quota, 1);
  });

  it("los límites de módulos se miden con 2026 elevado al año, también la parte facturada a empresas y las compras", () => {
    // 130.000 € en 6 meses = 260.000 € al año (> 250.000); 70.000 € a empresas en 6 meses = 140.000 € (> 125.000)
    const m = decision(calculateDecisions2027({ region: "otra", annualRevenue: 130000, annualExpenses: 20000, activityMonthsInReferenceYear: 6, revenueToBusinesses: 70000, moduleNetIncome: 30000 }), "modulos_directa");
    expect(m.applicable).toBe("no");
    expect(m.reasons.join(" ")).toContain("260.000,00");
    expect(m.reasons.join(" ")).toContain("140.000,00");
    // Compras de 130.000 € en 6 meses = 260.000 € al año (> 250.000)
    const compras = decision(calculateDecisions2027({ region: "otra", annualRevenue: 100000, annualExpenses: 130000, activityMonthsInReferenceYear: 6, moduleNetIncome: 30000 }), "modulos_directa");
    expect(compras.reasons.join(" ")).toContain("compras y servicios de 2026 de 260.000,00");
    // El crecimiento previsto de 2027 no cuenta: el límite es del año anterior (2026)
    const crece = decision(calculateDecisions2027({ region: "otra", annualRevenue: 200000, annualExpenses: 10000, expectedGrowthPercent: 50, moduleNetIncome: 30000 }), "modulos_directa");
    expect(crece.applicable).toBe("si");
  });
});

describe("Decisiones 2027 (revisión): IVA exento, SL en 2027 e identificador", () => {
  it("actividad exenta de IVA: no hay régimen que decidir", () => {
    const iva = decision(calculateDecisions2027({ region: "otra", annualRevenue: 40000, vatRegime: "exento" }), "iva_anual");
    expect(iva.applicable).toBe("no");
    expect(iva.headline).toContain("exenta");
  });

  it("autónomo o SL en 2027: el autónomo deduce la difícil justificación al 5 % y 2.000 €, no al 10 % y 3.000 €", () => {
    const base = getParams(2025).irpf;
    const profit = 90000;
    const sl = decision(calculateDecisions2027({ region: "otra", annualRevenue: 100000, annualExpenses: 10000 }), "autonomo_sl");
    const with5 = compareAutonomoVsSl({ fiscalYear: 2026, region: "otra", annualProfit: profit, hardToJustifyRate: base.edsHardToJustifyRate, hardToJustifyCap: base.edsHardToJustifyCap });
    const with10 = compareAutonomoVsSl({ fiscalYear: 2026, region: "otra", annualProfit: profit });
    expect(figure(sl, "Neto como autónomo")).toBe(with5.result.autonomo.netToOwner);
    // 1.000 € menos de gasto de difícil justificación (tope 3.000 → 2.000) cuestan IRPF: el neto baja
    expect(with5.result.autonomo.netToOwner).toBeLessThan(with10.result.autonomo.netToOwner);
    expect(with5.result.autonomo.irpf - with10.result.autonomo.irpf).toBeGreaterThan(300);
  });

  it("el identificador del cálculo incluye la versión del asistente (cambia con el ejercicio, no con el reloj)", () => {
    const a = calculateDecisions2027({ region: "otra", annualRevenue: 40000 });
    const b = calculateDecisions2027({ region: "otra", annualRevenue: 40000 });
    expect(a.calculationId).toBe(b.calculationId);
    expect(a.calculationId).toMatch(/^calc_[0-9a-f]{16}$/);
  });
});

describe("Renta del autónomo (revisión): planes de pensiones y DA 67.ª", () => {
  const base = { fiscalYear: 2026 as const, region: "otra" as const, annualRevenue: 60000, annualExpenses: 10000, socialSecurityPaid: 4000 };

  it("contribuciones empresariales y planes de empleo de autónomos amplían el límite de 1.500 € (art. 52.1.b)", () => {
    // Rendimiento neto 43.000 (30 % = 12.900). Límite = 1.500 + 5.000 + 3.000 = 9.500; aportado 8.000 => se aplica todo.
    const r = calculateRentaAutonomo({ ...base, pensionPlanEmployerContributions: 5000, pensionPlanSelfEmployedContributions: 3000 });
    expect(r.result.pensionContributed).toBe(8000);
    expect(r.result.pensionApplied).toBe(8000);
    // Base 35.000: 1.182,75 + 930 + 14.800 x 15 % (2.220) - 527,25 = 3.805,50; por dos = 7.611
    expect(r.result.generalTaxableBase).toBe(35000);
    expect(r.result.totalQuota).toBe(7611);
    expect(r.warnings.join(" ")).not.toContain("Solo se aplican");
  });

  it("aportación individual por encima de 1.500 €: solo se aplica el límite y se avisa con el arrastre de cinco años", () => {
    const r = calculateRentaAutonomo({ ...base, pensionPlanContributions: 3000 });
    // Base 41.500: 1.182,75 + 930 + 2.250 + 6.300 x 18,5 % (1.165,50) - 527,25 = 5.001; por dos = 10.002
    expect(r.result.pensionApplied).toBe(1500);
    expect(r.result.totalQuota).toBe(10002);
    const w = r.warnings.join(" ");
    expect(w).toContain("Solo se aplican 1.500,00 € de los 3.000,00 €");
    expect(w).toContain("cinco ejercicios siguientes");
    expect(w).toContain("art. 52.2");
  });

  it("los incrementos tienen un máximo conjunto de 8.500 €", () => {
    const r = calculateRentaAutonomo({ ...base, pensionPlanEmployerContributions: 8500, pensionPlanSelfEmployedContributions: 4250 });
    // Límite = 1.500 + min(8.500 + 4.250, 8.500) = 10.000 (30 % de 43.000 = 12.900): de los 12.750 aportados se aplican 10.000
    expect(r.result.pensionContributed).toBe(12750);
    expect(r.result.pensionApplied).toBe(10000);
    expect(r.warnings.join(" ")).toContain("Solo se aplican 10.000,00 € de los 12.750,00 €");
  });

  it("2026: avisa de la DA 67.ª y da el resultado sin ella (5 % y 2.000 €); cita el RDL solo en 2026", () => {
    const r = calculateRentaAutonomo({ ...base, modelo130Paid: 6000 });
    // Con la DA 67.ª: 46.000 - 3.000 = 43.000 => cuota 10.557 => a pagar 4.557
    expect(r.result.result).toBe(4557);
    // Sin ella: 5 % de 46.000 = 2.300, tope 2.000 => 44.000 => cuota 10.927 => a pagar 4.927
    expect(r.result.resultWithoutDa67).toBe(4927);
    const w = r.warnings.join(" ");
    expect(w).toContain("pendiente de convalidación");
    expect(w).toContain("4.927,00");
    expect(r.sources.map((s) => s.id)).toContain("RDL_43_2026");
    const y2025 = calculateRentaAutonomo({ ...base, fiscalYear: 2025, modelo130Paid: 6000 });
    expect(y2025.result.resultWithoutDa67).toBeNull();
    expect(y2025.sources.map((s) => s.id)).not.toContain("RDL_43_2026");
    expect(y2025.warnings.join(" ")).not.toContain("convalidación");
    // En estimación normal tampoco aplica
    const normal = calculateRentaAutonomo({ ...base, simplifiedDirectEstimation: false });
    expect(normal.result.resultWithoutDa67).toBeNull();
    expect(normal.sources.map((s) => s.id)).not.toContain("RDL_43_2026");
  });

  it("la escala autonómica entra en la cuota: Madrid no da lo mismo que «otra»", () => {
    const madrid = calculateRentaAutonomo({ ...base, region: "madrid" });
    const otra = calculateRentaAutonomo(base);
    // Base 43.000. Estatal 5.278,50 (igual en ambas). Madrid: 8,5 % hasta 13.362,22 (1.135,79) + 10,7 % hasta 19.004,63 (603,70)
    // + 12,8 % hasta 35.425,68 (2.101,92) + 17,4 % de 7.574,32 (1.317,93) = 5.159,34; menos el mínimo: 5.550 x 8,5 % = 471,75 => 4.687,59
    expect(madrid.result.totalQuota).toBeCloseTo(5278.5 + 4687.59, 1);
    expect(madrid.result.totalQuota).toBeLessThan(otra.result.totalQuota);
  });
});
