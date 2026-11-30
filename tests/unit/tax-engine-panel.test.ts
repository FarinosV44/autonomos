import { describe, expect, it } from "vitest";
import {
  ENGINE_VERSION,
  alarmTrigger,
  buildCalendar,
  calculateModelo130,
  calculateModelo303,
  calculateMoneySplit,
  calculateReta,
  calculateRetaRegularization,
  calculateTaxReserve,
  explainResult,
  explainStep,
  toIcs,
} from "./engine-under-test";

describe("Panel «tu dinero frente a Hacienda» (calculateMoneySplit)", () => {
  it("reparte el dinero entre Hacienda y el cliente (valores calculados a mano)", () => {
    const r = calculateMoneySplit({
      fiscalYear: 2026,
      collectedToDate: 60_500,
      paidToDate: 12_100,
      vatSettledToDate: 3_000,
      modelo130PaidToDate: 2_000,
      vatToReserve: 4_200,
      irpfToReserve: 5_000,
      modelo130ThisQuarter: 3_000,
      socialSecurityMonthlyFee: 400,
    });
    // 60.500 - 12.100 - 3.000 - 2.000 = 43.400
    expect(r.result.cashEstimate).toBe(43_400);
    expect(r.result.vat).toBe(4_200);
    expect(r.result.irpfModelo130).toBe(3_000);
    expect(r.result.irpfAnnual).toBe(2_000); // 5.000 de reserva - 3.000 del 130
    expect(r.result.haciendaTotal).toBe(9_200);
    expect(r.result.yours).toBe(34_200);
    expect(r.result.yoursAfterSocialSecurity).toBe(33_800);
    expect(r.result.haciendaSharePercent).toBe(21.2); // 9.200 / 43.400
    expect(r.engineVersion).toBe(ENGINE_VERSION);
    expect(r.sources.map((s) => s.id)).toEqual(expect.arrayContaining(["LIVA", "LIRPF"]));
  });

  it("el IRPF a apartar nunca baja del 130 que hay que ingresar", () => {
    const r = calculateMoneySplit({ fiscalYear: 2026, collectedToDate: 10_000, vatToReserve: 0, irpfToReserve: 1_000, modelo130ThisQuarter: 1_500 });
    expect(r.result.irpfModelo130).toBe(1_500);
    expect(r.result.irpfAnnual).toBe(0);
    expect(r.result.haciendaTotal).toBe(1_500);
    expect(r.result.yours).toBe(8_500);
  });

  it("avisa cuando lo registrado no cubre lo que se debe", () => {
    const r = calculateMoneySplit({ fiscalYear: 2026, collectedToDate: 1_000, vatToReserve: 500, irpfToReserve: 700 });
    expect(r.result.yours).toBe(-200);
    expect(r.warnings.join(" ")).toContain("faltan 200,00 €");
  });

  it("sin dinero registrado el porcentaje es 0 y no hay división por cero", () => {
    const r = calculateMoneySplit({ fiscalYear: 2026, collectedToDate: 0 });
    expect(r.result.haciendaSharePercent).toBe(0);
    expect(r.result.yours).toBe(0);
  });

  it("rechaza importes fuera de rango", () => {
    expect(() => calculateMoneySplit({ fiscalYear: 2026, collectedToDate: 1e12 })).toThrow();
    expect(() => calculateMoneySplit({ fiscalYear: 2026, collectedToDate: 1, vatToReserve: -5 })).toThrow();
  });
});

describe("Regularización de la cuota de autónomos (calculateRetaRegularization)", () => {
  // Tarifa 2026: 31,5 % total, 7 % de gastos genéricos.
  it("cotizas por debajo: habría que pagar la diferencia", () => {
    const r = calculateRetaRegularization({ fiscalYear: 2026, chosenMonthlyBase: 960.78, incomeToDate: 30_000, expensesToDate: 6_000, monthsElapsed: 6 });
    // (30.000 - 6.000) x 12/6 = 48.000; x 0,93 / 12 = 3.720 €/mes → tramo 13 (3.620-4.050), base mínima 1.601,31
    expect(r.result.projectedAnnualNetIncome).toBe(48_000);
    expect(r.result.expectedBracket).toBe(13);
    expect(r.result.expectedBaseMin).toBe(1_601.31);
    expect(r.result.outcome).toBe("a_pagar");
    expect(r.result.monthlyBaseGap).toBe(640.53); // 1.601,31 - 960,78
    expect(r.result.annualDifference).toBe(2_421.2); // 640,53 x 31,5 % x 12 = 2.421,2034
    expect(r.result.shouldReview).toBe(true);
    expect(r.result.lowConfidence).toBe(false);
  });

  it("cotizas por encima: te devolverían el exceso sobre la base máxima del tramo", () => {
    const r = calculateRetaRegularization({ fiscalYear: 2026, chosenMonthlyBase: 1_200, incomeToDate: 12_000, expensesToDate: 3_600, monthsElapsed: 12 });
    // 8.400 x 0,93 / 12 = 651 €/mes → tramo 1, base máxima 718,94
    expect(r.result.expectedBracket).toBe(1);
    expect(r.result.outcome).toBe("a_devolver");
    expect(r.result.annualDifference).toBe(-1_818.41); // (718,94 - 1.200) x 31,5 % x 12 = -1.818,4068
    expect(r.result.shouldReview).toBe(false); // el año ya ha terminado: no quedan meses para cambiar la base
  });

  it("dentro de la horquilla del tramo no hay diferencia", () => {
    const r = calculateRetaRegularization({ fiscalYear: 2026, chosenMonthlyBase: 700, incomeToDate: 12_000, expensesToDate: 3_600, monthsElapsed: 12 });
    expect(r.result.outcome).toBe("sin_diferencia");
    expect(r.result.annualDifference).toBe(0);
    expect(r.result.shouldReview).toBe(false);
  });

  it("las bases de tramos contiguos se solapan: una base más alta del tramo anterior sigue siendo válida", () => {
    // Rendimiento mensual 1.000 (tramo 3: base 849,67-1.166,70). La base 1.100 está dentro.
    const monthly = 1_000 / 0.93;
    const r = calculateRetaRegularization({ fiscalYear: 2026, chosenMonthlyBase: 1_100, incomeToDate: monthly * 12, expensesToDate: 0, monthsElapsed: 12 });
    expect(r.result.expectedBracket).toBe(3);
    expect(r.result.outcome).toBe("sin_diferencia");
  });

  it("con menos de tres meses de datos avisa de que la proyección es poco fiable", () => {
    const r = calculateRetaRegularization({ fiscalYear: 2026, chosenMonthlyBase: 960.78, incomeToDate: 3_000, expensesToDate: 0, monthsElapsed: 2 });
    expect(r.result.lowConfidence).toBe(true);
    expect(r.warnings.join(" ")).toContain("menos de tres meses");
  });

  it("coincide con la tabla de calculateReta para el mismo rendimiento", () => {
    const reg = calculateRetaRegularization({ fiscalYear: 2026, chosenMonthlyBase: 1_000, incomeToDate: 36_000, expensesToDate: 0, monthsElapsed: 12 });
    const reta = calculateReta({ fiscalYear: 2026, annualNetIncomeBeforeSocialSecurity: 36_000 });
    expect(reg.result.expectedBracket).toBe(reta.result.bracket);
    expect(reg.result.expectedBaseMin).toBe(reta.result.contributionBase);
  });

  it("societario: la base mínima específica (1.000 €) no invierte la horquilla del tramo", () => {
    // Rendimiento bajo (tramo 1, base máxima 718,94): para un societario la mínima es 1.000 y la horquilla es [1.000, 1.000].
    const ok = calculateRetaRegularization({ fiscalYear: 2026, chosenMonthlyBase: 1_000, incomeToDate: 12_000, expensesToDate: 3_600, monthsElapsed: 12, corporate: true });
    expect(ok.result.expectedBaseMin).toBe(1_000);
    expect(ok.result.expectedBaseMax).toBeGreaterThanOrEqual(ok.result.expectedBaseMin);
    expect(ok.result.outcome).toBe("sin_diferencia");
    const below = calculateRetaRegularization({ fiscalYear: 2026, chosenMonthlyBase: 900, incomeToDate: 12_000, expensesToDate: 3_600, monthsElapsed: 12, corporate: true });
    expect(below.result.outcome).toBe("a_pagar");
    expect(below.result.monthlyBaseGap).toBe(100);
  });

  it("valida la base elegida", () => {
    expect(() => calculateRetaRegularization({ fiscalYear: 2026, chosenMonthlyBase: 50, incomeToDate: 1, monthsElapsed: 1 })).toThrow();
    expect(() => calculateRetaRegularization({ fiscalYear: 2026, chosenMonthlyBase: 900, incomeToDate: 1, monthsElapsed: 13 })).toThrow();
  });
});

describe("Reserva fiscal: safeToSpend (corrección en 0.6.1)", () => {
  it("es el beneficio menos retenciones, 130 ya adelantados e IRPF por apartar (antes sumaba las retenciones)", () => {
    const r = calculateTaxReserve({ fiscalYear: 2026, region: "madrid", incomeToDate: 30_000, expensesToDate: 8_000, monthsElapsed: 9, withholdingsToDate: 1_500, modelo130PaidToDate: 200 });
    // Beneficio 22.000 - retenciones 1.500 - 130 pagado 200 - IRPF pendiente.
    expect(r.result.safeToSpend).toBeCloseTo(22_000 - 1_500 - 200 - r.result.irpfToReserve, 2);
    // Sin retenciones ni 130 es el beneficio menos el IRPF pendiente: nunca más que el beneficio.
    const plain = calculateTaxReserve({ fiscalYear: 2026, region: "madrid", incomeToDate: 30_000, expensesToDate: 8_000, monthsElapsed: 9 });
    expect(plain.result.safeToSpend).toBeCloseTo(22_000 - plain.result.irpfToReserve, 2);
    // Lo retenido y lo adelantado ya estaba descontado del IRPF por apartar: lo libre es el mismo, beneficio menos IRPF devengado (antes salía 2 x retenciones de más).
    expect(r.result.irpfToReserve).toBeLessThan(plain.result.irpfToReserve);
    expect(r.result.safeToSpend).toBeCloseTo(plain.result.safeToSpend, 2);
  });
});

describe("«¿Por qué esta cifra?» (explainResult)", () => {
  const calcs = () => {
    const m130 = calculateModelo130({ fiscalYear: 2026, quarter: 3, cumulativeIncome: 30_000, cumulativeExpenses: 8_000, previousPayments: 2_000, cumulativeWithholdings: 1_500, previousNegativeResults: 100, previousYearNetIncome: 9_000 });
    const m303 = calculateModelo303({
      fiscalYear: 2026,
      quarter: 3,
      sales: [{ base: 10_000, rate: 21 }, { base: 2_000, rate: 10 }],
      purchases: [{ base: 3_000, rate: 21 }],
      investmentVat: 50,
      previousCompensation: 40,
    });
    const reserve = calculateTaxReserve({ fiscalYear: 2026, region: "madrid", incomeToDate: 30_000, expensesToDate: 8_000, monthsElapsed: 9, vatCollectedPending: 2_000, vatPaidPending: 500, withholdingsToDate: 1_500 });
    const reta = calculateReta({ fiscalYear: 2026, annualNetIncomeBeforeSocialSecurity: 30_000 });
    const flat = calculateReta({ fiscalYear: 2026, annualNetIncomeBeforeSocialSecurity: 30_000, flatRate: true });
    const split = calculateMoneySplit({ fiscalYear: 2026, collectedToDate: 20_000, paidToDate: 2_000, vatSettledToDate: 100, modelo130PaidToDate: 200, vatToReserve: 500, irpfToReserve: 800, modelo130ThisQuarter: 300, socialSecurityMonthlyFee: 300 });
    const reg = calculateRetaRegularization({ fiscalYear: 2026, chosenMonthlyBase: 960.78, incomeToDate: 30_000, monthsElapsed: 6 });
    return { m130, m303, reserve, reta, flat, split, reg };
  };

  it("todas las cifras del 130, el 303, la reserva, la cuota y el panel tienen explicación con fórmula y fuente", () => {
    for (const [name, c] of Object.entries(calcs())) {
      const ex = explainResult(c);
      expect(ex).toHaveLength(c.breakdown.length);
      ex.forEach((e, i) => {
        expect(e, `${name}: ${c.breakdown[i].ruleId} sin explicación`).not.toBeNull();
        expect(e!.what.length).toBeGreaterThan(10);
        expect(e!.formula.length).toBeGreaterThan(5);
        expect(e!.sources.length).toBeGreaterThan(0);
        for (const s of e!.sources) expect(s.url).toMatch(/^https:\/\//);
      });
    }
  });

  it("la casilla 04 del 130 cita el artículo 110 del Reglamento y enlaza con la casilla 03", () => {
    const m130 = calculateModelo130({ fiscalYear: 2026, quarter: 1, cumulativeIncome: 10_000, cumulativeExpenses: 2_000 });
    const step = m130.breakdown.find((s) => s.ruleId === "M130.C04")!;
    const e = explainStep(m130, step)!;
    expect(e.formula).toContain("Casilla 03 × 20 %");
    expect(e.inputs.map((s) => s.ruleId)).toEqual(["M130.C03"]);
    expect(e.inputs[0].value).toBe(8_000);
    expect(e.sources.find((s) => s.id === "RIRPF")?.reference).toContain("110.1.a");
  });

  it("el IVA por tipo usa la explicación común y devuelve una fuente nueva por llamada (no comparte objetos)", () => {
    const m303 = calculateModelo303({ fiscalYear: 2026, quarter: 1, sales: [{ base: 1_000, rate: 21 }] });
    const e = explainStep(m303, m303.breakdown[0])!;
    expect(e.ruleId).toBe("M303.DEVENGADO.21");
    const again = explainStep(m303, m303.breakdown[0])!;
    e.sources[0].title = "alterado";
    expect(again.sources[0].title).not.toBe("alterado");
  });

  it("una regla desconocida devuelve null en lugar de inventar una explicación", () => {
    const m130 = calculateModelo130({ fiscalYear: 2026, quarter: 1, cumulativeIncome: 1 });
    expect(explainStep(m130, { ruleId: "X.DESCONOCIDA", label: "x", value: 1 })).toBeNull();
  });
});

describe("Avisos en el calendario .ics (VALARM)", () => {
  const cal = buildCalendar({ year: 2026, irpfRegime: "directa" });
  const stamp = "2026-11-30T10:00:00.000Z";

  it("sin opciones el .ics no cambia: no lleva avisos", () => {
    expect(toIcs(cal.deadlines, stamp)).not.toContain("VALARM");
  });

  it("añade un aviso a las 9:00 solo a los modelos elegidos", () => {
    const ics = toIcs(cal.deadlines, stamp, undefined, { alarmDaysByModel: { "303": 3 } });
    const events = ics.split("BEGIN:VEVENT").slice(1);
    const with303 = events.filter((e) => e.includes("SUMMARY:Modelo 303"));
    expect(with303.length).toBeGreaterThan(0);
    for (const e of with303) expect(e).toContain("BEGIN:VALARM\r\nACTION:DISPLAY");
    for (const e of with303) expect(e).toContain("TRIGGER:-P2DT15H");
    for (const e of events.filter((x) => !x.includes("SUMMARY:Modelo 303"))) expect(e).not.toContain("VALARM");
    // Cada VALARM va dentro de su VEVENT.
    expect(ics.split("BEGIN:VALARM").length - 1).toBe(with303.length);
    expect(ics.split("END:VALARM").length - 1).toBe(with303.length);
  });

  it("los disparadores son las 9:00 del día elegido", () => {
    expect(alarmTrigger(0)).toBe("PT9H");
    expect(alarmTrigger(1)).toBe("-PT15H");
    expect(alarmTrigger(2)).toBe("-P1DT15H");
    expect(alarmTrigger(7)).toBe("-P6DT15H");
    expect(() => alarmTrigger(-1)).toThrow();
    expect(() => alarmTrigger(61)).toThrow();
    expect(() => alarmTrigger(1.5)).toThrow();
  });
});
