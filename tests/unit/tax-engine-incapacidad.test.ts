import { describe, expect, it } from "vitest";
import {
  CALCULATORS,
  ENGINE_VERSION,
  TEMPORARY_DISABILITY_RULES,
  TemporaryDisabilityInputSchema,
  calculateTemporaryDisability,
  getCalculator,
  getParams,
} from "./engine-under-test";

const base = { fiscalYear: 2026 as const, contributionBase: 1000 };

describe("Incapacidad temporal del autónomo: base reguladora (art. 318.h LGSS)", () => {
  it("base de 1.000 € al mes → 33,33 € al día; el 75 % son 25 € y el 60 %, 20 €", () => {
    const r = calculateTemporaryDisability({ ...base, leaveDays: 30 }).result;
    expect(r.dailyRegulatoryBase).toBe(33.33);
    const at75 = r.segments.find((s) => s.rate === 75)!;
    const at60 = r.segments.find((s) => s.rate === 60)!;
    expect(at75.dailyAmount).toBe(25);
    expect(at60.dailyAmount).toBe(20);
  });

  it("la base mínima del RETA de 2026 (653,59 €) da 21,79 € al día", () => {
    const r = calculateTemporaryDisability({ ...base, contributionBase: 653.59, leaveDays: 10 }).result;
    expect(r.dailyRegulatoryBase).toBe(21.79);
  });

  it("baja en diciembre de 2026: la base es la de octubre; alta el mes anterior → noviembre; el mismo mes → diciembre", () => {
    const at = (registrationTiming: "earlier" | "previous_month" | "same_month") =>
      calculateTemporaryDisability({ ...base, startDate: "2026-12-10", leaveDays: 5, registrationTiming }).result.baseReferenceMonth;
    expect(at("earlier")).toBe("2026-10");
    expect(at("previous_month")).toBe("2026-11");
    expect(at("same_month")).toBe("2026-12");
    expect(calculateTemporaryDisability({ ...base, startDate: "2027-01-15", leaveDays: 5 }).result.baseReferenceMonth).toBe("2026-11");
  });

  it("bajas anteriores al 21/10/2026 (antes del RDL 31/2026): no indica el mes y lo avisa", () => {
    const out = calculateTemporaryDisability({ ...base, startDate: "2026-10-20", leaveDays: 5 });
    expect(out.result.baseReferenceMonth).toBeNull();
    expect(out.warnings.join(" ")).toContain("318.h");
    expect(calculateTemporaryDisability({ ...base, startDate: "2026-10-21", leaveDays: 5 }).result.baseReferenceMonth).toBe("2026-08");
  });
});

describe("Tramos de la prestación (RD 1273/2003, arts. 10 y 11)", () => {
  it("enfermedad común, 30 días con base 1.000 €: 3 sin cobrar, 17 × 20 € y 10 × 25 € = 590 €", () => {
    const r = calculateTemporaryDisability({ ...base, leaveDays: 30 }).result;
    expect(r.segments).toEqual([
      { fromDay: 1, toDay: 3, days: 3, rate: 0, dailyAmount: 0, amount: 0 },
      { fromDay: 4, toDay: 20, days: 17, rate: 60, dailyAmount: 20, amount: 340 },
      { fromDay: 21, toDay: 30, days: 10, rate: 75, dailyAmount: 25, amount: 250 },
    ]);
    expect(r.totalGross).toBe(590);
    expect(r.unpaidDays).toBe(3);
    expect(r.averageMonthly).toBe(590);
    expect(r.segmentLines[1]).toBe("Días 4 a 20 (17 días) al 60 %: 20,00 € al día, 340,00 €");
  });

  it("accidente no laboral: mismos tramos que la enfermedad común y sin carencia", () => {
    const r = calculateTemporaryDisability({ ...base, contingency: "accidente_no_laboral", leaveDays: 30, contributionPeriodMet: false }).result;
    expect(r.eligible).toBe(true);
    expect(r.totalGross).toBe(590);
  });

  it("accidente de trabajo o enfermedad profesional: 75 % desde el día siguiente al de la baja (29 × 25 € = 725 €)", () => {
    const r = calculateTemporaryDisability({ ...base, contingency: "profesional", leaveDays: 30 }).result;
    expect(r.segments).toEqual([
      { fromDay: 1, toDay: 1, days: 1, rate: 0, dailyAmount: 0, amount: 0 },
      { fromDay: 2, toDay: 30, days: 29, rate: 75, dailyAmount: 25, amount: 725 },
    ]);
    expect(r.totalGross).toBe(725);
  });

  it("bajas cortas: 3 días de enfermedad común no se cobran; 10 días, 7 × 60 %", () => {
    expect(calculateTemporaryDisability({ ...base, leaveDays: 3 }).result.totalGross).toBe(0);
    const r = calculateTemporaryDisability({ ...base, leaveDays: 10 }).result;
    expect(r.segments.map((s) => s.days)).toEqual([3, 7]);
    expect(r.totalGross).toBe(140);
  });

  it("sin los 180 días cotizados, la enfermedad común no da prestación", () => {
    const out = calculateTemporaryDisability({ ...base, leaveDays: 30, contributionPeriodMet: false });
    expect(out.result.eligible).toBe(false);
    expect(out.result.totalGross).toBe(0);
    expect(out.result.unpaidDays).toBe(30);
    expect(out.result.reasons.join(" ")).toContain("180 días");
  });
});

describe("Cuota de autónomos durante la baja (art. 309.2 LGSS)", () => {
  it("hasta el día 60 la paga el autónomo; desde el 61, la mutua", () => {
    const p = getParams(2026);
    const r = calculateTemporaryDisability({ ...base, leaveDays: 90 }).result;
    expect(r.selfPaidContributionDays).toBe(60);
    expect(r.contributionPaidByMutuaDays).toBe(30);
    expect(r.monthlyFee).toBe(Math.round(1000 * p.reta.totalRate) / 100);
    expect(r.estimatedSelfPaidContribution).toBe(Math.round(r.monthlyFee * 2 * 100) / 100);
    expect(r.contributionNote).toContain("día 61");
    expect(r.grossMinusContribution).toBe(Math.round((r.totalGross - r.estimatedSelfPaidContribution) * 100) / 100);
  });

  it("sin derecho a prestación (enfermedad común sin carencia) el art. 309.2 no aplica: paga toda la cuota", () => {
    const r = calculateTemporaryDisability({ ...base, leaveDays: 90, contributionPeriodMet: false }).result;
    expect(r.selfPaidContributionDays).toBe(90);
    expect(r.contributionPaidByMutuaDays).toBe(0);
    expect(r.estimatedSelfPaidContribution).toBe(Math.round(r.monthlyFee * 3 * 100) / 100);
    expect(r.contributionNote).not.toContain("la paga la mutua");
    expect(r.contributionNote).toContain("sin derecho a la prestación");
  });

  it("profesional con 1 día de baja: sin prestación y la cuota de ese día a su cargo", () => {
    const r = calculateTemporaryDisability({ ...base, contingency: "profesional", leaveDays: 1 }).result;
    expect(r.segments).toEqual([{ fromDay: 1, toDay: 1, days: 1, rate: 0, dailyAmount: 0, amount: 0 }]);
    expect(r.totalGross).toBe(0);
    expect(r.unpaidDays).toBe(1);
    expect(r.selfPaidContributionDays).toBe(1);
    expect(r.contributionPaidByMutuaDays).toBe(0);
  });

  it("con tarifa plana, la cuota a su cargo es la reducida", () => {
    const r = calculateTemporaryDisability({ ...base, leaveDays: 30, flatRate: true }).result;
    expect(r.monthlyFee).toBe(getParams(2026).reta.flatRateMonthly);
    expect(r.contributionPaidByMutuaDays).toBe(0);
  });

  it("la nota del IRPF dice que es rendimiento del trabajo y cita el art. 17.2.a LIRPF", () => {
    const out = calculateTemporaryDisability({ ...base, leaveDays: 30 });
    expect(out.result.irpfNote).toContain("rendimiento del trabajo");
    expect(out.result.irpfNote).toContain("17.2.a");
    expect(out.sources.map((s) => s.id)).toEqual(["LGSS_IT", "RDL_31_2026", "RD_1273_2003", "LIRPF_PRESTACIONES"]);
    for (const s of out.sources) expect(s.url).toMatch(/^https:\/\/www\.boe\.es\//);
  });
});

describe("Validación de entradas", () => {
  it("la base tiene que estar entre la mínima y la máxima del RETA del ejercicio", () => {
    const p = getParams(2026);
    const min = Math.min(...p.reta.brackets.map((b) => b.baseMin));
    const max = Math.max(...p.reta.brackets.map((b) => b.baseMax));
    expect(() => calculateTemporaryDisability({ ...base, contributionBase: min - 0.01, leaveDays: 10 })).toThrow(/base de cotización/);
    expect(() => calculateTemporaryDisability({ ...base, contributionBase: max + 0.01, leaveDays: 10 })).toThrow();
    expect(() => calculateTemporaryDisability({ ...base, contributionBase: max, leaveDays: 10 })).not.toThrow();
  });

  it("máximo 545 días (365 + 180 de prórroga); más de 365 lleva aviso", () => {
    expect(TEMPORARY_DISABILITY_RULES.maxDays).toBe(545);
    expect(() => calculateTemporaryDisability({ ...base, leaveDays: 546 })).toThrow();
    expect(() => calculateTemporaryDisability({ ...base, leaveDays: 0 })).toThrow();
    const out = calculateTemporaryDisability({ ...base, leaveDays: 545 });
    expect(out.result.segments.at(-1)!.toDay).toBe(545);
    expect(out.warnings.join(" ")).toContain("prorroga");
  });

  it("con fechas: cuenta los días inclusive y rechaza fechas incoherentes", () => {
    const r = calculateTemporaryDisability({ ...base, startDate: "2026-12-01", endDate: "2026-12-30" }).result;
    expect(r.leaveDays).toBe(30);
    expect(r.totalGross).toBe(590);
    expect(calculateTemporaryDisability({ ...base, startDate: "2026-12-01", leaveDays: 31 }).result.endDate).toBe("2026-12-31");
    expect(() => calculateTemporaryDisability({ ...base, startDate: "2026-12-10", endDate: "2026-12-01" })).toThrow();
    expect(() => calculateTemporaryDisability({ ...base, startDate: "2026-02-30", leaveDays: 3 })).toThrow();
    expect(() => calculateTemporaryDisability({ ...base, startDate: "2026-12-01", endDate: "2026-12-30", leaveDays: 29 })).toThrow(/30 días/);
    expect(() => calculateTemporaryDisability({ ...base })).toThrow(/días de baja/);
    expect(() => calculateTemporaryDisability({ ...base, endDate: "2026-12-30", leaveDays: 5 })).toThrow();
  });

  it("rechaza contingencias desconocidas", () => {
    expect(TemporaryDisabilityInputSchema.safeParse({ ...base, leaveDays: 5, contingency: "gripe" }).success).toBe(false);
  });
});

describe("Registro en el catálogo de calculadoras (REST y MCP)", () => {
  it("está registrada con id y nombre MCP estables y el mismo resultado que la función", () => {
    const calc = getCalculator("temporary-disability")!;
    expect(calc.mcpName).toBe("calculate_temporary_disability_benefit");
    expect(CALCULATORS.map((c) => c.mcpName)).toContain("calculate_temporary_disability_benefit");
    const input = { ...base, leaveDays: 45 };
    expect(calc.run(input)).toEqual(calculateTemporaryDisability(input));
  });

  it("determinista y con versión del motor", () => {
    const a = calculateTemporaryDisability({ ...base, leaveDays: 45 });
    const b = calculateTemporaryDisability({ ...base, leaveDays: 45 });
    expect(a.calculationId).toBe(b.calculationId);
    expect(a.engineVersion).toBe(ENGINE_VERSION);
    expect(ENGINE_VERSION).toBe("0.16.0");
  });
});
