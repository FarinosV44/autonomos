import { describe, expect, it } from "vitest";
import { CALCULATORS, ENGINE_VERSION, calculateModelo111, calculateModelo115, calculateReta, checkFlatRate, getCalculator, getParams } from "./engine-under-test";

describe("Modelo 111: retenciones de trabajadores y profesionales", () => {
  const base = { fiscalYear: 2026 as const, quarter: 1 as const };

  it("suma retenciones de nóminas y de profesionales (15 % y 7 %) casilla a casilla", () => {
    const out = calculateModelo111({ ...base, employeesCount: 2, employeesPaid: 3000, employeesWithheld: 450, professionalsCount: 2, professionalsPaidGeneral: 2000, professionalsPaidNewActivity: 1000 });
    expect(out.result.boxes).toMatchObject({ "02": 3000, "03": 450, "08": 3000, "09": 370, "28": 820, "29": 0, "30": 820 });
    expect(out.result.amountToPay).toBe(820);
    expect(out.result.isNegative).toBe(false);
  });

  it("los tipos de las facturas de profesionales salen de los parámetros", () => {
    const p = getParams(2026);
    const out = calculateModelo111({ ...base, professionalsCount: 1, professionalsPaidGeneral: 1000 });
    expect(out.result.professionalWithholdingRate).toBe(p.irpf.professionalWithholdingRate);
    expect(out.result.professionalWithholdingNewRate).toBe(p.irpf.professionalWithholdingNewRate);
    expect(out.result.boxes["09"]).toBe((1000 * p.irpf.professionalWithholdingRate) / 100);
  });

  it("redondea a céntimos la retención de cada tipo", () => {
    const out = calculateModelo111({ ...base, professionalsCount: 1, professionalsPaidGeneral: 33.33, professionalsPaidNewActivity: 10.01 });
    // 33,33 × 15 % = 4,9995 → 5,00 ; 10,01 × 7 % = 0,7007 → 0,70
    expect(out.result.boxes["09"]).toBe(5.7);
  });

  it("el plazo de cada trimestre sale del calendario del motor (día 20, o el siguiente hábil)", () => {
    expect(calculateModelo111({ ...base, quarter: 1 }).result.dueDate).toBe("2026-04-20");
    expect(calculateModelo111({ ...base, quarter: 2 }).result.dueDate).toBe("2026-07-20");
    expect(calculateModelo111({ ...base, quarter: 3 }).result.dueDate).toBe("2026-10-20");
    expect(calculateModelo111({ ...base, quarter: 4 }).result.dueDate).toBe("2027-01-20");
  });

  it("el resumen anual 190 vence el 31 de enero, trasladado al siguiente hábil", () => {
    expect(calculateModelo111({ ...base }).result.annualSummaryDueDate).toBe("2027-02-01");
  });

  it("una complementaria resta el resultado anterior (casilla 29)", () => {
    const out = calculateModelo111({ ...base, employeesCount: 1, employeesPaid: 2000, employeesWithheld: 300, previousResult: 200 });
    expect(out.result.boxes).toMatchObject({ "28": 300, "29": 200, "30": 100 });
    expect(out.result.amountToPay).toBe(100);
  });

  it("avisa si no hay pagos sujetos a retención y si hay pagos sin retención", () => {
    expect(calculateModelo111({ ...base }).warnings.join(" ")).toContain("no tienes que presentar");
    const negative = calculateModelo111({ ...base, employeesCount: 1, employeesPaid: 1000, employeesWithheld: 0 });
    expect(negative.result.isNegative).toBe(true);
    expect(negative.result.amountToPay).toBe(0);
  });

  it("Ceuta y Melilla: los tipos del 15 % y del 7 % se reducen un 60 % (6 % y 2,8 %)", () => {
    const out = calculateModelo111({ ...base, professionalsCount: 2, professionalsPaidGeneral: 1000, professionalsPaidNewActivity: 1000, ceutaMelilla: true });
    expect(out.result.professionalWithholdingRate).toBe(6);
    expect(out.result.professionalWithholdingNewRate).toBe(2.8);
    expect(out.result.boxes["09"]).toBe(88);
    expect(out.assumptions.join(" ")).toContain("68.4");
    expect(out.breakdown.map((s) => s.label).join(" | ")).toContain("2,8 %");
    expect(out.breakdown.map((s) => s.label).join(" | ")).not.toContain("2.8");
  });

  it("el redondeo es sobre el total de las bases y se dice que la casilla 09 debe coincidir con las facturas reales", () => {
    const out = calculateModelo111({ ...base, professionalsCount: 1, professionalsPaidGeneral: 100 });
    expect(out.assumptions.join(" ")).toContain("suma de las retenciones realmente practicadas");
    expect(out.limitations.join(" ")).toContain("recaudadores municipales");
  });

  it("los tipos de alquiler salen de los parámetros versionados", () => {
    const p = getParams(2026);
    expect(p.retenciones).toEqual({ rentalRate: 19, rentalMinAnnual: 900, ceutaMelillaReduction: 60 });
  });

  it("la retención de una nómina no puede superar lo pagado", () => {
    expect(() => calculateModelo111({ ...base, employeesCount: 1, employeesPaid: 100, employeesWithheld: 200 })).toThrow();
  });

  it("cita el Reglamento del IRPF y las instrucciones de la AEAT", () => {
    const out = calculateModelo111({ ...base });
    expect(out.sources.map((s) => s.id)).toEqual(expect.arrayContaining(["AEAT_111", "RIRPF", "LIRPF"]));
    expect(out.sources.find((s) => s.id === "RIRPF")!.reference).toContain("95.1");
  });
});

describe("Modelo 115: retención del alquiler del local", () => {
  const base = { fiscalYear: 2026 as const, quarter: 2 as const };

  it("19 % sobre la renta del trimestre sin IVA", () => {
    const out = calculateModelo115({ ...base, monthlyRent: 1000 });
    expect(out.result.boxes).toMatchObject({ "02": 3000, "03": 570, "04": 0, "05": 570 });
    expect(out.result.withholdingRate).toBe(19);
    expect(out.result.amountToPay).toBe(570);
    expect(out.result.monthlyWithholding).toBe(190);
  });

  it("solo cuentan los meses pagados del trimestre", () => {
    expect(calculateModelo115({ ...base, monthlyRent: 1000, monthsInQuarter: 1 }).result.boxes["05"]).toBe(190);
  });

  it("no retiene si las rentas anuales por arrendador no superan 900 €", () => {
    const exempt = calculateModelo115({ ...base, monthlyRent: 75 });
    expect(exempt.result.withholdingApplies).toBe(false);
    expect(exempt.result.amountToPay).toBe(0);
    expect(exempt.result.exemptionReason).toContain("75.3.g.2");
    expect(calculateModelo115({ ...base, monthlyRent: 75.01 }).result.withholdingApplies).toBe(true);
  });

  it("el umbral de 900 € se mide por arrendador", () => {
    expect(calculateModelo115({ ...base, monthlyRent: 160, landlords: 2 }).result.withholdingApplies).toBe(true);
    expect(calculateModelo115({ ...base, monthlyRent: 160, landlords: 3 }).result.withholdingApplies).toBe(false);
  });

  it("no retiene con arrendador con epígrafe 861 acreditado ni en vivienda para empleados", () => {
    expect(calculateModelo115({ ...base, monthlyRent: 2000, exemption: "iae_861" }).result.exemptionReason).toContain("861");
    expect(calculateModelo115({ ...base, monthlyRent: 2000, exemption: "housing_employees" }).result.amountToPay).toBe(0);
  });

  it("Ceuta y Melilla: el tipo se reduce un 60 % (7,6 %)", () => {
    const out = calculateModelo115({ ...base, monthlyRent: 1000, ceutaMelilla: true });
    expect(out.result.withholdingRate).toBe(7.6);
    expect(out.result.boxes["03"]).toBe(228);
  });

  it("plazos del 115 y del 180 desde el calendario", () => {
    expect(calculateModelo115({ ...base, quarter: 4, monthlyRent: 1000 }).result.dueDate).toBe("2027-01-20");
    expect(calculateModelo115({ ...base, monthlyRent: 1000 }).result.dueDate).toBe("2026-07-20");
    expect(calculateModelo115({ ...base, monthlyRent: 1000 }).result.annualSummaryDueDate).toBe("2027-02-01");
  });

  it("complementaria: resta el resultado anterior (casilla 04)", () => {
    expect(calculateModelo115({ ...base, monthlyRent: 1000, previousResult: 500 }).result.boxes["05"]).toBe(70);
  });

  it("rechaza importes negativos y trimestres fuera de rango", () => {
    expect(() => calculateModelo115({ ...base, monthlyRent: -1 })).toThrow();
    expect(() => calculateModelo115({ ...base, quarter: 5 as unknown as 1, monthlyRent: 100 })).toThrow();
  });
});

describe("Tarifa plana: comprobador del art. 38 ter de la Ley 20/2007", () => {
  const p = getParams(2026);
  const smi = p.generalRegime.smiMonthly14 * 14;

  it("alta inicial: 12 meses de cuota reducida y ahorro frente a la cuota ordinaria de tus rendimientos, sin MEI", () => {
    const out = checkFlatRate({ fiscalYear: 2026, timeWithoutAlta: "never", expectedNetIncome: 30000 });
    expect(out.result.eligible).toBe(true);
    expect(out.result.firstPeriodMonths).toBe(p.reta.flatRateMonths);
    expect(out.result.firstPeriodMonthlyFee).toBe(p.reta.flatRateMonthly);
    expect(out.result.extensionEligible).toBe(false);
    expect(out.result.totalMonths).toBe(12);
  });

  it("la cuota ordinaria sale de calculateReta con los rendimientos previstos (14.000 € → 267,65 €) y se compara sin MEI (260,00 €)", () => {
    const reta = calculateReta({ fiscalYear: 2026, annualNetIncomeBeforeSocialSecurity: 14000 });
    expect(reta.result.monthlyFee).toBe(267.65);
    const out = checkFlatRate({ fiscalYear: 2026, expectedNetIncome: 14000 });
    // 849,67 € de base × 0,9 % de MEI = 7,65 € que no se bonifican: 267,65 − 7,65 = 260,00
    expect(out.result.ordinaryMonthlyFee).toBe(260);
    expect(out.result.firstPeriodSavings).toBe(2160);
    expect(out.result.totalSavings).toBe(4320);
    expect(out.assumptions.join(" ")).toContain("no está bonificado");
    expect(out.sources.some((s) => s.reference?.includes("127 bis"))).toBe(true);
  });

  it("segundo periodo de 12 meses solo si los rendimientos netos son inferiores al SMI anual de referencia", () => {
    const under = checkFlatRate({ fiscalYear: 2026, expectedNetIncome: smi - 0.01 });
    expect(under.result.annualMinimumWage).toBe(smi);
    expect(under.result.minimumWageYear).toBe(2026);
    expect(under.result.extensionEvaluated).toBe(true);
    expect(under.result.extensionEligible).toBe(true);
    expect(under.result.extensionMonths).toBe(12);
    expect(under.result.totalMonths).toBe(24);
    // El rendimiento se mide como en la cuota (art. 308.1.c LGSS): tras la deducción del 7 %. 18.380 × 0,93 = 17.093,40 < 17.094
    expect(checkFlatRate({ fiscalYear: 2026, expectedNetIncome: 18380 }).result.extensionEligible).toBe(true);
    expect(checkFlatRate({ fiscalYear: 2026, expectedNetIncome: 18381 }).result.extensionEligible).toBe(false);
  });

  it("18.000 € previstos son 16.740 € computables: inferiores al SMI de 2026 (17.094 €), así que puede pedir el segundo periodo", () => {
    const out = checkFlatRate({ fiscalYear: 2026, expectedNetIncome: 18000 });
    expect(out.result.extensionEligible).toBe(true);
    expect(out.result.reasons.join(' ')).toContain('16.740,00');
    expect(checkFlatRate({ fiscalYear: 2026, expectedNetIncome: 20000 }).result.extensionEligible).toBe(false);
  });

  it("alta de 2025: se compara con el SMI de 2026 (ya conocido) y no avisa de que no se conoce", () => {
    const out = checkFlatRate({ fiscalYear: 2025, expectedNetIncome: 16800 });
    expect(out.result.minimumWageYear).toBe(2026);
    expect(out.result.annualMinimumWage).toBe(17094);
    expect(out.result.extensionEligible).toBe(true);
    expect(out.warnings.join(' ')).not.toContain('no se conoce');
  });

  it("sin ordinaria no hay ahorro total, aunque cumplas los requisitos", () => {
    expect(checkFlatRate({ fiscalYear: 2026 }).result.totalSavings).toBeNull();
    expect(checkFlatRate({ fiscalYear: 2026, familyMember: true }).result.totalSavings).toBeNull();
  });

  it("avisa de que el SMI que cuenta es el de los años del segundo periodo, aún desconocido", () => {
    const w = checkFlatRate({ fiscalYear: 2026, expectedNetIncome: 10000 }).warnings.join(" ");
    expect(w).toContain("SMI de los años que abarca ese periodo");
    expect(w).toContain("2027");
  });

  it("sin rendimientos previstos no se evalúa el segundo periodo ni se calcula el ahorro", () => {
    const out = checkFlatRate({ fiscalYear: 2026 });
    expect(out.result.eligible).toBe(true);
    expect(out.result.extensionEvaluated).toBe(false);
    expect(out.result.extensionEligible).toBe(false);
    expect(out.result.ordinaryMonthlyFee).toBeNull();
    expect(out.result.totalSavings).toBeNull();
    expect(out.result.reasons.join(" ")).toContain("no evaluado");
    expect(() => checkFlatRate({ fiscalYear: 2026, expectedNetIncome: -1 })).toThrow();
  });

  it("los años sin alta se cuentan desde la baja hasta el nuevo alta: dos, o tres si ya disfrutaste de la tarifa plana", () => {
    expect(checkFlatRate({ timeWithoutAlta: "under_2y" }).result.eligible).toBe(false);
    expect(checkFlatRate({ timeWithoutAlta: "2_to_3y" }).result.eligible).toBe(true);
    const repeat = checkFlatRate({ timeWithoutAlta: "2_to_3y", previouslyEnjoyed: true });
    expect(repeat.result.eligible).toBe(false);
    expect(repeat.result.yearsWithoutAltaRequired).toBe(3);
    expect(repeat.result.reasons.join(" ")).toContain("última baja");
    expect(checkFlatRate({ timeWithoutAlta: "3y_or_more", previouslyEnjoyed: true }).result.eligible).toBe(true);
  });

  it("no se aplica a familiares de autónomos hasta el segundo grado que se incorporan al RETA", () => {
    const out = checkFlatRate({ familyMember: true, expectedNetIncome: 14000 });
    expect(out.result.eligible).toBe(false);
    expect(out.result.firstPeriodMonths).toBe(0);
    expect(out.result.firstPeriodMonthlyFee).toBeNull();
    expect(out.result.extensionMonthlyFee).toBeNull();
    expect(out.result.totalSavings).toBe(0);
  });

  it("discapacidad, violencia de género o terrorismo: 24 meses y 36 más a 160 €", () => {
    const out = checkFlatRate({ fiscalYear: 2026, specialGroup: true, expectedNetIncome: 10000 });
    expect(out.result.firstPeriodMonths).toBe(24);
    expect(out.result.extensionMonths).toBe(36);
    expect(out.result.extensionMonthlyFee).toBe(160);
    const ord = out.result.ordinaryMonthlyFee!;
    expect(out.result.totalSavings).toBeCloseTo((ord - 80) * 24 + (ord - 160) * 36, 2);
  });

  it("advierte de que la cuantía de 2026 (80 € y 160 €) no está confirmada en una norma publicada", () => {
    const w = checkFlatRate({ fiscalYear: 2026 }).warnings.join(" ");
    expect(w).toContain("no hemos podido confirmarlo");
    expect(w).toContain("160");
    expect(checkFlatRate({ fiscalYear: 2025 }).warnings.join(" ")).not.toContain("no hemos podido confirmarlo");
  });

  it("no afirma que el plazo del segundo periodo falte en la ley (art. 38 ter.3: antes de que empiece)", () => {
    const out = checkFlatRate({ expectedNetIncome: 10000 });
    expect(out.limitations.join(" ")).not.toContain("no figura en la ley");
    expect(out.warnings.join(" ")).toContain("antes de que empiece");
  });

  it("cita el art. 38 ter y la DT 5.ª del RDL 13/2022", () => {
    const out = checkFlatRate({});
    expect(out.sources.find((s) => s.id === "LETA")!.reference).toContain("38 ter");
    expect(out.sources.find((s) => s.id === "RDL_13_2022")!.reference).toContain("transitoria quinta");
  });
});

describe("Registro de calculadoras: 111, 115 y tarifa plana", () => {
  it("están disponibles para web, API y MCP", () => {
    const names = CALCULATORS.map((c) => c.mcpName);
    expect(names).toEqual(expect.arrayContaining(["calculate_model_111", "calculate_model_115", "check_flat_rate"]));
    for (const id of ["modelo-111", "modelo-115", "flat-rate"]) expect(getCalculator(id)).toBeTruthy();
  });
  it("la versión del motor sube con las nuevas reglas", () => {
    expect(ENGINE_VERSION).toBe("0.10.0");
    expect(calculateModelo115({ monthlyRent: 100, quarter: 1 }).engineVersion).toBe("0.10.0");
  });
});
