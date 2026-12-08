import { describe, expect, it } from "vitest";
import {
  CALCULATORS,
  DECISIONS_VERSION,
  ENGINE_VERSION,
  RDL_43_2026,
  calculateDecisions2027,
  calculateReta,
  compareAutonomoVsSl,
  calculateRentaAutonomo,
  explainResult,
  getCalculator,
  type DecisionItem,
} from "./engine-under-test";

/**
 * Valores calculados a mano. Renta del autónomo, región «otra» (escala autonómica = estatal):
 * escala estatal 9,5 % hasta 12.450 €, 12 % hasta 20.200 €, 15 % hasta 35.200 €, 18,5 % hasta 60.000 €,
 * mínimo personal 5.550 € (cuota del mínimo = 527,25 €).
 */
const decision = (r: ReturnType<typeof calculateDecisions2027>, id: DecisionItem["id"]) => r.result.decisions.find((x) => x.id === id)!;
const figure = (item: DecisionItem, startsWith: string) => item.figures.find((f) => f.label.startsWith(startsWith))!.value;

describe("Renta del autónomo (F11-lite)", () => {
  it("2026: 60.000 de ingresos, 10.000 de gastos y 4.000 de cuota dan 43.000 de rendimiento neto y 4.557 a pagar", () => {
    const r = calculateRentaAutonomo({ fiscalYear: 2026, region: "otra", annualRevenue: 60000, annualExpenses: 10000, socialSecurityPaid: 4000, modelo130Paid: 6000 });
    // 60.000 - 10.000 - 4.000 = 46.000; 10 % = 4.600 con tope de 3.000 (DA 67.ª) => 43.000
    expect(r.result.hardToJustifyExpenses).toBe(3000);
    expect(r.result.activityNetIncome).toBe(43000);
    // Escala estatal sobre 43.000: 1.182,75 + 930 + 2.250 + 7.800 x 18,5 % (1.443) = 5.805,75; menos 527,25 = 5.278,50; por dos (estatal + autonómica)
    expect(r.result.totalQuota).toBe(10557);
    expect(r.result.result).toBe(4557);
    expect(r.result.outcome).toBe("a_pagar");
    expect(r.result.personalFamilyMinimum).toBe(5550);
  });

  it("2025 usa el 5 % con tope de 2.000 € y descuenta retenciones y pagos fraccionados", () => {
    const r = calculateRentaAutonomo({ fiscalYear: 2025, region: "otra", annualRevenue: 60000, annualExpenses: 10000, socialSecurityPaid: 4000, activityWithholdings: 3000, modelo130Paid: 6000 });
    expect(r.result.hardToJustifyExpenses).toBe(2000);
    expect(r.result.activityNetIncome).toBe(44000);
    // 1.182,75 + 930 + 2.250 + 8.800 x 18,5 % (1.628) = 5.990,75; menos 527,25 = 5.463,50; por dos = 10.927
    expect(r.result.totalQuota).toBe(10927);
    expect(r.result.totalPaidOnAccount).toBe(9000);
    expect(r.result.result).toBe(1927);
  });

  it("devuelve cuando lo adelantado supera la cuota (a devolver, con signo negativo)", () => {
    const r = calculateRentaAutonomo({ fiscalYear: 2026, region: "otra", annualRevenue: 20000, annualExpenses: 2000, socialSecurityPaid: 3200, modelo130Paid: 4000 });
    // 20.000 - 2.000 - 3.200 = 14.800; 10 % = 1.480 => 13.320. 1.182,75 + 870 x 12 % (104,40) - 527,25 = 759,90; por dos = 1.519,80
    expect(r.result.activityNetIncome).toBe(13320);
    expect(r.result.totalQuota).toBe(1519.8);
    expect(r.result.result).toBe(-2480.2);
    expect(r.result.outcome).toBe("a_devolver");
  });

  it("las aportaciones a planes de pensiones reducen la base y la cuota", () => {
    const r = calculateRentaAutonomo({ fiscalYear: 2026, region: "otra", annualRevenue: 60000, annualExpenses: 10000, socialSecurityPaid: 4000, pensionPlanContributions: 1000 });
    // Base 42.000: 1.182,75 + 930 + 2.250 + 6.800 x 18,5 % (1.258) = 5.620,75; menos 527,25 = 5.093,50; por dos = 10.187
    expect(r.result.generalTaxableBase).toBe(42000);
    expect(r.result.totalQuota).toBe(10187);
  });

  it("sin estimación simplificada no hay gastos de difícil justificación", () => {
    const r = calculateRentaAutonomo({ fiscalYear: 2026, region: "otra", annualRevenue: 60000, annualExpenses: 10000, socialSecurityPaid: 4000, simplifiedDirectEstimation: false });
    expect(r.result.hardToJustifyExpenses).toBe(0);
    expect(r.result.activityNetIncome).toBe(46000);
    // 1.182,75 + 930 + 2.250 + 10.800 x 18,5 % (1.998) = 6.360,75; menos 527,25 = 5.833,50; por dos = 11.667
    expect(r.result.totalQuota).toBe(11667);
  });

  it("las deducciones indicadas restan de la cuota sin pasar de ella", () => {
    const base = { fiscalYear: 2026 as const, region: "otra" as const, annualRevenue: 60000, annualExpenses: 10000, socialSecurityPaid: 4000 };
    expect(calculateRentaAutonomo({ ...base, otherQuotaDeductions: 500 }).result.quotaAfterDeductions).toBe(10057);
    const capped = calculateRentaAutonomo({ ...base, otherQuotaDeductions: 50000, modelo130Paid: 100 });
    expect(capped.result.quotaDeductions).toBe(10557);
    expect(capped.result.quotaAfterDeductions).toBe(0);
    expect(capped.result.result).toBe(-100);
  });

  it("suma la nómina y sus retenciones a la base general", () => {
    const solo = calculateRentaAutonomo({ fiscalYear: 2026, region: "madrid", annualRevenue: 20000, annualExpenses: 2000, socialSecurityPaid: 3000 });
    const mixta = calculateRentaAutonomo({ fiscalYear: 2026, region: "madrid", annualRevenue: 20000, annualExpenses: 2000, socialSecurityPaid: 3000, workGrossIncome: 15000, workSocialSecurity: 950, workWithholdings: 700 });
    expect(mixta.result.totalQuota).toBeGreaterThan(solo.result.totalQuota);
    expect(mixta.result.workWithholdings).toBe(700);
    expect(mixta.result.totalPaidOnAccount).toBe(700);
  });

  it("avisa de lo que falta (130 y cuota) y avisa de la ausencia de deducciones autonómicas", () => {
    const r = calculateRentaAutonomo({ fiscalYear: 2026, region: "madrid", annualRevenue: 30000, annualExpenses: 2000 });
    expect(r.warnings.join(" ")).toContain("pagos fraccionados");
    expect(r.warnings.join(" ")).toContain("cuotas de autónomos");
    expect(r.limitations.join(" ")).toContain("deducciones estatales ni autonómicas");
    expect(r.engineVersion).toBe("0.15.0");
  });

  it("rechaza importes negativos y es determinista", () => {
    expect(() => calculateRentaAutonomo({ fiscalYear: 2026, region: "otra", annualRevenue: -1 })).toThrow();
    const a = calculateRentaAutonomo({ fiscalYear: 2026, region: "otra", annualRevenue: 1000 });
    const b = calculateRentaAutonomo({ annualRevenue: 1000, region: "otra", fiscalYear: 2026 });
    expect(a.calculationId).toBe(b.calculationId);
  });

  it("cada paso del desglose tiene su «¿Por qué esta cifra?»", () => {
    const r = calculateRentaAutonomo({ fiscalYear: 2026, region: "madrid", annualRevenue: 60000, annualExpenses: 10000, socialSecurityPaid: 4000, activityWithholdings: 1000, modelo130Paid: 5000, workGrossIncome: 12000, workSocialSecurity: 800, workWithholdings: 300, pensionPlanContributions: 500, otherQuotaDeductions: 100 });
    const ex = explainResult(r);
    r.breakdown.forEach((s, n) => expect(ex[n], s.ruleId).not.toBeNull());
  });
});

describe("Asistente de decisiones 2027: constantes del RDL 43/2026", () => {
  it("recoge las cifras y fechas leídas en el BOE y su estado de convalidación", () => {
    expect(RDL_43_2026.status).toBe("pendiente_de_convalidacion");
    expect(RDL_43_2026.iva.volumeLimit).toBe(85000);
    expect(RDL_43_2026.irpf.reducedRate).toBe(19);
    expect(RDL_43_2026.irpf.reducedRateTurnoverLimit).toBe(250000);
    expect(RDL_43_2026.irpf.exemptionTurnoverLimit).toBe(85000);
    expect(RDL_43_2026.irpf.quotaMethodShare).toBe(25);
    expect(RDL_43_2026.iva.optionWindow2027).toEqual({ from: "2027-03-01", to: "2027-03-31" });
    expect(RDL_43_2026.modulos.renunciationWindow.to).toBe("2026-12-31");
  });
});

describe("Asistente de decisiones 2027: IVA anual", () => {
  const vat = { region: "otra" as const, annualRevenue: 60000, annualExpenses: 10000, vatCollected: 12600, vatDeductible: 2100 };

  it("con la misma cuota en 2027 el régimen anual paga lo mismo hasta octubre: recomienda anual", () => {
    const r = calculateDecisions2027(vat);
    const iva = decision(r, "iva_anual");
    // Cuota 2026 = 12.600 - 2.100 = 10.500; cada pago a cuenta = 10.500 / 4 = 2.625; tres pagos = 7.875
    expect(figure(iva, "Cuota de IVA de 2026")).toBe(10500);
    expect(figure(iva, "Cada pago a cuenta")).toBe(2625);
    expect(figure(iva, "Pagado hasta octubre con el régimen anual")).toBe(7875);
    expect(figure(iva, "Pagado hasta octubre si sigues trimestral")).toBe(7875);
    expect(figure(iva, "Saldo de enero")).toBe(2625);
    expect(iva.applicable).toBe("si");
    expect(iva.recommendation).toBe("anual");
    expect(iva.deadlines.map((x) => x.to)).toEqual(["2027-03-31", "2027-04-20", "2027-07-20", "2027-10-20", "2028-01-31"]);
    // 30/01/2028 es domingo: se traslada al lunes 31 y queda pendiente de confirmar.
    expect(iva.deadlines.slice(0, 4).every((x) => x.basis === "rdl")).toBe(true);
    expect(iva.deadlines[4].basis).toBe("pendiente");
  });

  it("si la cuota baja un 40 % en 2027 el anual adelanta de más: recomienda seguir trimestral", () => {
    const iva = decision(calculateDecisions2027({ ...vat, expectedGrowthPercent: -40 }), "iva_anual");
    // Cuota 2027 = 6.300; trimestral hasta octubre = 6.300 x 3/4 = 4.725; anual = 7.875; saldo = 6.300 - 7.875 = -1.575
    expect(figure(iva, "Cuota de IVA prevista")).toBe(6300);
    expect(figure(iva, "Pagado hasta octubre si sigues trimestral")).toBe(4725);
    expect(figure(iva, "Saldo de enero")).toBe(-1575);
    expect(iva.recommendation).toBe("trimestral");
    expect(iva.headline).toContain("3.150,00");
  });

  it("si la cuota sube un 20 % el anual paga menos hasta octubre: recomienda anual y lo cuantifica", () => {
    const iva = decision(calculateDecisions2027({ ...vat, expectedGrowthPercent: 20 }), "iva_anual");
    // Cuota 2027 = 12.600; trimestral = 9.450; anual = 7.875; diferencia 1.575; saldo = 4.725
    expect(figure(iva, "Pagado hasta octubre si sigues trimestral")).toBe(9450);
    expect(figure(iva, "Saldo de enero")).toBe(4725);
    expect(iva.recommendation).toBe("anual");
    expect(iva.headline).toContain("1.575,00");
  });

  it("no aplica por encima de 85.000 € (la cifra se eleva al año si empezaste en 2026)", () => {
    const grande = decision(calculateDecisions2027({ ...vat, annualRevenue: 90000 }), "iva_anual");
    expect(grande.applicable).toBe("no");
    expect(grande.recommendation).toBe("no_aplicable");
    // 50.000 € en 5 meses = 120.000 € al año > 85.000
    const nuevo = calculateDecisions2027({ ...vat, annualRevenue: 50000, activityMonthsInReferenceYear: 5 });
    expect(nuevo.result.turnoverReference).toBe(120000);
    expect(decision(nuevo, "iva_anual").applicable).toBe("no");
    // Justo en el límite sí aplica (volumen que no supere 85.000)
    expect(decision(calculateDecisions2027({ ...vat, annualRevenue: 85000 }), "iva_anual").applicable).toBe("si");
  });

  it("no aplica con periodo mensual y queda condicionado en simplificado y en criterio de caja", () => {
    expect(decision(calculateDecisions2027({ ...vat, monthlyVatPeriod: true }), "iva_anual").applicable).toBe("no");
    const simp = decision(calculateDecisions2027({ ...vat, vatRegime: "simplificado" }), "iva_anual");
    expect(simp.applicable).toBe("condicionado");
    expect(simp.reasons.join(" ")).toContain("régimen simplificado");
    expect(decision(calculateDecisions2027({ ...vat, vatRegime: "caja" }), "iva_anual").applicable).toBe("condicionado");
  });

  it("quien empieza en 2027 no tiene pagos a cuenta (cuota de referencia cero)", () => {
    const iva = decision(calculateDecisions2027({ ...vat, startsIn2027: true }), "iva_anual");
    expect(figure(iva, "Cada pago a cuenta")).toBe(0);
    expect(iva.reasons.join(" ")).toContain("pagos a cuenta del primer año son cero");
  });

  it("sin IVA indicado lo estima con el 21 % y lo avisa", () => {
    const r = calculateDecisions2027({ region: "otra", annualRevenue: 60000, annualExpenses: 10000 });
    // (60.000 - 10.000) x 21 % = 10.500
    expect(figure(decision(r, "iva_anual"), "Cuota de IVA de 2026")).toBe(10500);
    expect(r.warnings.join(" ")).toContain("No has indicado el IVA de 2026");
  });
});

describe("Asistente de decisiones 2027: plazos con reloj inyectado", () => {
  const base = { region: "otra" as const, annualRevenue: 60000, annualExpenses: 10000, moduleNetIncome: 25000 };
  it("cuenta los días hasta cada plazo desde `today`", () => {
    const r = calculateDecisions2027({ ...base, today: "2026-12-01" });
    expect(decision(r, "modulos_directa").deadlines[0]).toMatchObject({ to: "2026-12-31", daysLeft: 30, expired: false, basis: "rdl" });
    // 1 dic 2026 -> 31 mar 2027: 30 + 31 + 28 + 31 = 120 días
    expect(decision(r, "iva_anual").deadlines[0]).toMatchObject({ from: "2027-03-01", to: "2027-03-31", daysLeft: 120 });
    expect(decision(r, "pago_fraccionado_irpf").deadlines[0]).toMatchObject({ to: "2027-03-31", daysLeft: 120 });
  });
  it("marca como vencido lo que ya pasó y no cuenta sin `today`", () => {
    const late = decision(calculateDecisions2027({ ...base, today: "2027-01-05" }), "modulos_directa").deadlines[0];
    expect(late.expired).toBe(true);
    expect(late.daysLeft).toBeNull();
    const none = decision(calculateDecisions2027(base), "modulos_directa").deadlines[0];
    expect(none.daysLeft).toBeNull();
    expect(none.expired).toBe(false);
    expect(decision(calculateDecisions2027({ ...base, today: "2026-12-31" }), "modulos_directa").deadlines[0].daysLeft).toBe(0);
  });
  it("rechaza una fecha mal formada", () => {
    expect(() => calculateDecisions2027({ ...base, today: "01/12/2026" })).toThrow();
  });
});

describe("Asistente de decisiones 2027: pagos fraccionados del IRPF", () => {
  // Ingresos 35.000, gastos 5.000, sin retenciones. Cuota de autónomos con el motor (verificado aparte).
  const input = { region: "otra" as const, annualRevenue: 35000, annualExpenses: 5000 };
  const ss = calculateReta({ fiscalYear: 2026, annualNetIncomeBeforeSocialSecurity: 30000 }).result.annualFee;
  const ss25 = calculateReta({ fiscalYear: 2025, annualNetIncomeBeforeSocialSecurity: 30000 }).result.annualFee;

  it("19 % y 20 % sobre el rendimiento neto con difícil justificación del 5 % (como el 130 con includeHardToJustify), sin retenciones", () => {
    const irpf = decision(calculateDecisions2027({ ...input, moduleNetIncome: undefined }), "pago_fraccionado_irpf");
    // Beneficio del 130 = 30.000 - cuota - 5 % de (30.000 - cuota) (por debajo del tope de 2.000)
    const profit = (30000 - ss) * 0.95;
    expect((30000 - ss) * 0.05).toBeLessThan(2000);
    expect(figure(irpf, "Con el 19 %")).toBeCloseTo(profit * 0.19, 2);
    expect(figure(irpf, "Con el 20 %")).toBeCloseTo(profit * 0.2, 2);
  });

  it("método de cuota: cuatro pagos de 25 % de (rendimiento neto de 2025 x tipo medio) = la cuota de 2025, y es más barato que el 19 %", () => {
    const r = calculateDecisions2027(input);
    const irpf = decision(r, "pago_fraccionado_irpf");
    // Ejercicio de referencia 2025 (aproximado con las cifras de 2026 y los parámetros de 2025): 5 % de difícil justificación
    const net25 = (30000 - ss25) * 0.95;
    const stateQuota = 1182.75 + 930 + (net25 - 20200) * 0.15 - 527.25;
    const quota25 = 2 * stateQuota;
    expect(net25).toBeGreaterThan(20200);
    expect(net25).toBeLessThan(35200);
    expect(figure(irpf, "Con el método de cuota")).toBeCloseTo(quota25, 1);
    expect(figure(irpf, "Cada pago del método de cuota")).toBeCloseTo(quota25 / 4, 1);
    // La renta de 2025 sale a devolver (20 % del beneficio > cuota) y la cifra de negocios es menor de 250.000
    expect(figure(irpf, "Cuota diferencial estimada de 2025")).toBeLessThan(0);
    expect(irpf.recommendation).toBe("metodo_cuota");
    expect(irpf.deadlines[0]).toMatchObject({ from: "2027-03-01", to: "2027-03-31", basis: "rdl" });
    expect(irpf.headline).toContain("método de cuota");
    // Sin las cifras de 2025 se avisa de la aproximación, y el texto cita 2025 como ejercicio de referencia.
    expect(irpf.pending.join(" ")).toContain("No has indicado tus cifras de 2025");
    expect(irpf.pending.join(" ")).toContain("2025 (la renta de 2026 se presenta de abril a junio de 2027)");
    // Los plazos de los 130 salen del calendario fiscal, no del texto del RDL.
    expect(irpf.deadlines.slice(1).every((x) => x.basis === "calendario")).toBe(true);
  });

  it("las cifras de 2025 indicadas sustituyen a las de 2026 en la exención y el método de cuota", () => {
    // 2025: 20.000 de ingresos y 2.000 de gastos => 18.000 antes de la cuota; 2026: 60.000 y 10.000
    const ss18 = calculateReta({ fiscalYear: 2025, annualNetIncomeBeforeSocialSecurity: 18000 }).result.annualFee;
    const r = calculateDecisions2027({ region: "otra", annualRevenue: 60000, annualExpenses: 10000, referenceRevenue2025: 20000, referenceExpenses2025: 2000 });
    const irpf = decision(r, "pago_fraccionado_irpf");
    const net25 = (18000 - ss18) * 0.95;
    // (18.000 - cuota) x 5 % queda por debajo de 2.000; la base cae entre 12.450 y 20.200 (12 %)
    expect(net25).toBeGreaterThan(12450);
    expect(net25).toBeLessThan(20200);
    const quota25 = 2 * (1182.75 + (net25 - 12450) * 0.12 - 527.25);
    expect(figure(irpf, "Con el método de cuota")).toBeCloseTo(quota25, 1);
    expect(irpf.pending.join(" ")).not.toContain("No has indicado tus cifras de 2025");
  });

  it("sin actividad en 2025 (empezaste en 2026) el 19 % se aplica sin exención por cuota diferencial ni método de cuota", () => {
    const irpf = decision(calculateDecisions2027({ ...input, activityMonthsInReferenceYear: 6 }), "pago_fraccionado_irpf");
    expect(irpf.recommendation).toBe("regla_general");
    expect(irpf.figures.some((f) => f.label.startsWith("Con el método de cuota"))).toBe(false);
    expect(irpf.reasons.join(" ")).toContain("Sin actividad en el ejercicio de referencia");
  });

  it("exención del art. 109.2: cifra de negocios < 85.000 y retenciones que cubren la cuota", () => {
    const irpf = decision(calculateDecisions2027({ region: "otra", annualRevenue: 30000, annualExpenses: 5000, withholdingShare: 100 }), "pago_fraccionado_irpf");
    // Retenciones 15 % x 30.000 = 4.500 > cuota de 2026 (unos 3.000): renta a devolver y sin pagos fraccionados
    expect(irpf.recommendation).toBe("exencion");
    expect(figure(irpf, "Sin pagos fraccionados")).toBe(0);
    expect(irpf.reasons.join(" ")).toContain("Exención del art. 109.2");
  });

  it("exención por 70 % de ingresos con retención", () => {
    const irpf = decision(calculateDecisions2027({ region: "otra", annualRevenue: 120000, annualExpenses: 20000, withholdingShare: 80 }), "pago_fraccionado_irpf");
    expect(irpf.recommendation).toBe("exencion");
    expect(irpf.reasons.join(" ")).toContain("70 %");
  });

  it("a partir de 250.000 € sigue el 20 % y no hay método de cuota", () => {
    const irpf = decision(calculateDecisions2027({ region: "otra", annualRevenue: 300000, annualExpenses: 50000 }), "pago_fraccionado_irpf");
    expect(irpf.recommendation).toBe("regla_general");
    expect(irpf.headline).toContain("20 %");
    expect(irpf.figures.some((f) => f.label.startsWith("Con el método de cuota"))).toBe(false);
  });

  it("empezar en 2027: 19 % y sin exención ni método de cuota", () => {
    const irpf = decision(calculateDecisions2027({ ...input, startsIn2027: true }), "pago_fraccionado_irpf");
    expect(irpf.recommendation).toBe("regla_general");
    expect(irpf.headline).toContain("19 %");
    expect(irpf.reasons.join(" ")).toContain("Sin actividad en el ejercicio de referencia");
  });

  it("en módulos el RDL no cambia el 131", () => {
    const irpf = decision(calculateDecisions2027({ ...input, irpfRegime: "modulos" }), "pago_fraccionado_irpf");
    expect(irpf.applicable).toBe("no");
  });

  it("el rendimiento de 2027 vuelve al 5 % de difícil justificación (la subida de la DA 67.ª es solo de 2026)", () => {
    const r = calculateDecisions2027(input);
    const step = (id: string) => r.breakdown.find((s) => s.ruleId === id)!.value as number;
    // Referencia 2025 y 2027: 5 % con tope de 2.000 (la DA 67.ª solo vale para 2026)
    expect(step("DEC.BASE.RENDIMIENTO_REFERENCIA")).toBeCloseTo((30000 - ss25) * 0.95, 2);
    expect(step("DEC.BASE.RENDIMIENTO_2027")).toBeCloseTo((30000 - ss) * 0.95, 2);
  });
});

describe("Asistente de decisiones 2027: módulos y autónomo o SL", () => {
  const input = { region: "otra" as const, annualRevenue: 60000, annualExpenses: 10000 };

  it("sin rendimiento neto de módulos no inventa nada: pide el dato", () => {
    const m = decision(calculateDecisions2027(input), "modulos_directa");
    expect(m.applicable).toBe("pendiente");
    expect(m.recommendation).toBe("faltan_datos");
  });

  it("compara el IRPF de módulos con el de directa simplificada", () => {
    const low = decision(calculateDecisions2027({ ...input, moduleNetIncome: 20000 }), "modulos_directa");
    expect(low.recommendation).toBe("modulos");
    expect(figure(low, "Diferencia")).toBeGreaterThan(0);
    const high = decision(calculateDecisions2027({ ...input, moduleNetIncome: 60000 }), "modulos_directa");
    expect(high.recommendation).toBe("directa");
    // IRPF de 20.000 de rendimiento neto: 1.182,75 + 7.550 x 12 % (906) - 527,25 = 1.561,50; por dos = 3.123
    expect(figure(low, "IRPF en módulos")).toBe(3123);
  });

  it("supera los límites de módulos (250.000, 125.000 a empresas y 250.000 de compras)", () => {
    expect(decision(calculateDecisions2027({ region: "otra", annualRevenue: 260000, annualExpenses: 10000, moduleNetIncome: 50000 }), "modulos_directa").applicable).toBe("no");
    const empresas = decision(calculateDecisions2027({ ...input, revenueToBusinesses: 130000, moduleNetIncome: 20000 }), "modulos_directa");
    expect(empresas.applicable).toBe("no");
    expect(empresas.reasons.join(" ")).toContain("125.000");
    expect(decision(calculateDecisions2027({ region: "otra", annualRevenue: 100000, annualExpenses: 260000, moduleNetIncome: 20000 }), "modulos_directa").applicable).toBe("no");
  });

  it("estando en módulos, recomendar directa avisa de renunciar antes del 31/12/2026", () => {
    const m = decision(calculateDecisions2027({ ...input, irpfRegime: "modulos", moduleNetIncome: 60000 }), "modulos_directa");
    expect(m.headline).toContain("31/12/2026");
  });

  it("autónomo o SL: reutiliza la comparativa del motor con el beneficio de 2027", () => {
    const r = calculateDecisions2027({ ...input, annualRevenue: 180000, annualExpenses: 20000, region: "madrid" });
    const sl = decision(r, "autonomo_sl");
    expect(sl.applicable).toBe("si");
    expect(figure(sl, "Neto como autónomo")).toBeGreaterThan(0);
    expect(sl.recommendation).toBe("sociedad");
    expect(figure(sl, "Diferencia")).toBeGreaterThan(0);
    expect(sl.deadlines).toEqual([]);
  });

  it("sin beneficio no compara", () => {
    const sl = decision(calculateDecisions2027({ region: "otra", annualRevenue: 10000, annualExpenses: 12000 }), "autonomo_sl");
    expect(sl.recommendation).toBe("sin_beneficio");
  });
});

describe("Asistente de decisiones 2027: transparencia", () => {
  const r = calculateDecisions2027({ region: "madrid", annualRevenue: 60000, annualExpenses: 10000, vatCollected: 12600, vatDeductible: 2100, moduleNetIncome: 30000, withholdingShare: 30, today: "2026-12-01" });

  it("declara la convalidación pendiente y cada decisión lleva fuentes", () => {
    expect(r.result.rdlStatus).toBe("pendiente_de_convalidacion");
    expect(r.result.pendingConfirmation[0]).toContain("Convalidación");
    expect(r.warnings.join(" ")).toContain("pendiente de convalidación");
    for (const d of r.result.decisions) expect(d.sources.length, d.id).toBeGreaterThan(0);
    for (const d of r.result.decisions.filter((x) => x.id !== "autonomo_sl")) expect(d.sources[0].url, d.id).toContain("boe.es");
    expect(r.result.decisionsVersion).toBe(DECISIONS_VERSION);
    expect(r.reviewStatus).toBe("pending_professional_review");
  });

  it("cada paso del desglose se explica", () => {
    const ex = explainResult(r);
    r.breakdown.forEach((s, n) => expect(ex[n], s.ruleId).not.toBeNull());
  });

  it("la versión del motor es 0.7.0 y el registro expone las dos calculadoras nuevas", () => {
    expect(ENGINE_VERSION).toBe("0.15.0");
    expect(r.engineVersion).toBe("0.15.0");
    const names = CALCULATORS.map((c) => c.mcpName);
    expect(names).toEqual(expect.arrayContaining(["compare_decisions_2027", "estimate_renta_autonomo"]));
    expect(getCalculator("decisiones-2027")!.run({ region: "otra", annualRevenue: 40000 })).toBeTruthy();
    expect(getCalculator("renta-autonomo")!.run({ region: "otra", annualRevenue: 40000 })).toBeTruthy();
  });

  it("es determinista y rechaza importes negativos", () => {
    const a = calculateDecisions2027({ region: "otra", annualRevenue: 40000 });
    const b = calculateDecisions2027({ annualRevenue: 40000, region: "otra" });
    expect(a).toEqual(b);
    expect(() => calculateDecisions2027({ region: "otra", annualRevenue: -5 })).toThrow();
    expect(() => calculateDecisions2027({ region: "otra", annualRevenue: 5, expectedGrowthPercent: 900 })).toThrow();
  });
});
