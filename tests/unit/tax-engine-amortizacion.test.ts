import { describe, expect, it } from "vitest";
import { ENGINE_VERSION, calculateAmortization, explainResult, SIMPLIFIED_TABLE, NORMAL_TABLE, type AssetInput } from "./engine-under-test";

/**
 * Cuadro de amortización por bien (#28). Todos los importes están calculados a mano en céntimos.
 * Fuentes: tabla simplificada de la Orden de 27/03/1998 (BOE-A-1998-7200), art. 12.1.a y 12.3.e LIS (BOE-A-2014-12328).
 */
const laptop = (o: Partial<AssetInput> = {}): AssetInput => ({ id: "pc", name: "Portátil", kind: "equipos_informaticos", inServiceDate: "2026-03-15", baseCents: 150_000, ...o });
const calc = (assets: AssetInput[], o: { mode?: "simplificada" | "normal"; fiscalYear?: 2025 | 2026 } = {}) => calculateAmortization({ fiscalYear: o.fiscalYear ?? 2026, mode: o.mode ?? "simplificada", assets });

describe("tabla de coeficientes", () => {
  it("la tabla simplificada reproduce la Orden de 27/03/1998", () => {
    expect(SIMPLIFIED_TABLE.equipos_informaticos).toMatchObject({ maxPercent: 26, maxYears: 10 });
    expect(SIMPLIFIED_TABLE.mobiliario).toMatchObject({ maxPercent: 10, maxYears: 20 });
    expect(SIMPLIFIED_TABLE.maquinaria).toMatchObject({ maxPercent: 12, maxYears: 18 });
    expect(SIMPLIFIED_TABLE.vehiculo).toMatchObject({ maxPercent: 16, maxYears: 14 });
    expect(SIMPLIFIED_TABLE.herramientas).toMatchObject({ maxPercent: 30, maxYears: 8 });
    expect(SIMPLIFIED_TABLE.edificio).toMatchObject({ maxPercent: 3, maxYears: 68 });
  });
  it("la tabla normal reproduce el art. 12.1.a de la Ley del IS", () => {
    expect(NORMAL_TABLE.equipos_informaticos).toMatchObject({ maxPercent: 25, maxYears: 8 });
    expect(NORMAL_TABLE.software).toMatchObject({ maxPercent: 33, maxYears: 6 });
    expect(NORMAL_TABLE.herramientas).toMatchObject({ maxPercent: 25, maxYears: 8 });
    expect(NORMAL_TABLE.edificio).toMatchObject({ maxPercent: 2, maxYears: 100 });
  });
});

describe("amortización lineal por días (simplificada)", () => {
  it("portátil de 1.500 € puesto en marcha el 15/03/2026: 292 de 365 días al 26 %", () => {
    // Días del 15/03 al 31/12 (ambos incluidos): 17 + 30 + 31 + 30 + 31 + 31 + 30 + 31 + 30 + 31 = 292.
    // 150.000 c × 26 % = 39.000 c al año; × 292/365 (= 0,8 exacto) = 31.200 c.
    const r = calc([laptop()]);
    const a = r.result.assets[0];
    expect(a.method).toBe("linear");
    expect(a.coefficientPercent).toBe(26);
    expect(a.yearGrossCents).toBe(31_200);
    expect(a.yearDeductibleCents).toBe(31_200);
    expect(r.result.totalDeductibleCents).toBe(31_200);
    expect(a.schedule[0]).toMatchObject({ year: 2026, days: 292, daysInYear: 365, grossCents: 31_200, accumulatedCents: 31_200, pendingCents: 118_800 });
  });

  it("calendario completo: 312 + 390 × 3 = 1.482 € hasta 2029 y los 18 € que faltan en 2030", () => {
    const a = calc([laptop()]).result.assets[0];
    expect(a.schedule.map((s) => [s.year, s.grossCents])).toEqual([[2026, 31_200], [2027, 39_000], [2028, 39_000], [2029, 39_000], [2030, 1_800]]);
    expect(a.schedule.at(-1)).toMatchObject({ accumulatedCents: 150_000, pendingCents: 0 });
  });

  it("acumulado por trimestre: por días hasta el cierre (17, 108, 200 y 292 días)", () => {
    // 39.000 × 17/365 = 1.816,44 → 1.816; × 108/365 = 11.539,73 → 11.540; × 200/365 = 21.369,86 → 21.370; × 292/365 = 31.200.
    const r = calc([laptop()]);
    expect(r.result.assets[0].quarterCumulativeDeductibleCents).toEqual([1_816, 11_540, 21_370, 31_200]);
    expect(r.result.quarterCumulativeDeductibleCents).toEqual([1_816, 11_540, 21_370, 31_200]);
    expect(r.result.quarterDeductibleCents).toEqual([1_816, 9_724, 9_830, 9_830]);
  });

  it("un bien de un año anterior amortiza el año completo y arrastra lo acumulado", () => {
    // Puesto en marcha el 15/03/2025: 2025 = 31.200 c; 2026 = 39.000 c (año completo); acumulado 70.200; pendiente 79.800.
    const a = calc([laptop({ inServiceDate: "2025-03-15" })]).result.assets[0];
    expect(a.yearGrossCents).toBe(39_000);
    expect(a.accumulatedCents).toBe(70_200);
    expect(a.pendingCents).toBe(79_800);
    // Trimestres de 2026 sobre año de 365 días: 90, 181, 273 y 365 días → 9.616, 19.340, 29.170 y 39.000.
    expect(a.quarterCumulativeDeductibleCents).toEqual([9_616, 19_340, 29_170, 39_000]);
  });

  it("el año 2025 del mismo bien da la parte proporcional", () => {
    const r = calc([laptop({ inServiceDate: "2025-03-15" })], { fiscalYear: 2025 });
    expect(r.result.totalDeductibleCents).toBe(31_200);
    expect(r.fiscalYear).toBe(2025);
  });

  it("un bien que empieza después del ejercicio no amortiza y lo avisa", () => {
    const r = calc([laptop({ inServiceDate: "2027-01-10" })]);
    expect(r.result.assets[0].notStarted).toBe(true);
    expect(r.result.totalDeductibleCents).toBe(0);
    expect(r.warnings.join(" ")).toContain("no amortiza este ejercicio");
  });

  it("cuenta el año bisiesto en el calendario: 2027 parcial sobre 365 y 2028 entero sobre 366", () => {
    // Puesto en marcha el 01/07/2027: 184 días; 39.000 × 184/365 = 19.660,27 → 19.660. 2028 (366/366) = 39.000.
    const a = calc([laptop({ inServiceDate: "2027-07-01" })]).result.assets[0];
    expect(a.schedule.slice(0, 2).map((s) => [s.year, s.days, s.daysInYear, s.grossCents])).toEqual([[2027, 184, 365, 19_660], [2028, 366, 366, 39_000]]);
  });

  it("edificio al 3 %: 100.000 € de construcción puesto en marcha el 01/07/2025", () => {
    // 10.000.000 c × 3 % = 300.000 c; 184/365 → 300.000 × 0,50411 = 151.232,88 → 151.233; 2026 año completo 300.000.
    const r = calc([{ id: "local", name: "Local", kind: "edificio", inServiceDate: "2025-07-01", baseCents: 10_000_000 }]);
    expect(r.result.assets[0].schedule[0].grossCents).toBe(151_233);
    expect(r.result.totalDeductibleCents).toBe(300_000);
    expect(r.warnings.join(" ")).toContain("el suelo no se amortiza");
  });
});

describe("base, uso parcial, estimación normal y coeficientes", () => {
  it("la base incluye el IVA que no se deduce: 1.000 € + 210 € de IVA no deducible = 1.210 €", () => {
    // 121.000 c × 26 % = 31.460 c al año; puesto en marcha el 01/01/2026 (365/365).
    const a = calc([laptop({ baseCents: 100_000, nonDeductibleVatCents: 21_000, inServiceDate: "2026-01-01" })]).result.assets[0];
    expect(a.costCents).toBe(121_000);
    expect(a.yearGrossCents).toBe(31_460);
  });

  it("uso parcial del 50 %: se deduce la mitad de la amortización y de cada trimestre", () => {
    // 31.200 × 50 % = 15.600; trimestres: 1.816 → 908; 11.540 → 5.770; 21.370 → 10.685; 31.200 → 15.600.
    const a = calc([laptop({ businessUsePercent: 50 })]).result.assets[0];
    expect(a.yearGrossCents).toBe(31_200);
    expect(a.yearDeductibleCents).toBe(15_600);
    expect(a.quarterCumulativeDeductibleCents).toEqual([908, 5_770, 10_685, 15_600]);
  });

  it("estimación directa normal: equipos para procesos de información al 25 %", () => {
    // 150.000 × 25 % = 37.500; × 292/365 (0,8) = 30.000 c.
    const r = calc([laptop()], { mode: "normal" });
    expect(r.result.totalDeductibleCents).toBe(30_000);
    expect(r.regime).toBe("IRPF estimación directa normal");
    expect(r.sources.map((s) => s.id)).toEqual(expect.arrayContaining(["LIS", "LIRPF"]));
    expect(r.sources.map((s) => s.id)).not.toContain("ORDEN_AMORT_1998");
  });

  it("coeficiente ×2 de elementos nuevos (art. 103 LIS): 52 % y la base se agota antes", () => {
    // 150.000 × 52 % = 78.000 c/año; 2026 (0,8) = 62.400; 2027 = 78.000; 2028 = lo que falta, 150.000 − 140.400 = 9.600.
    const a = calc([laptop({ doubleCoefficient: true })]).result.assets[0];
    expect(a.coefficientPercent).toBe(52);
    expect(a.schedule.map((s) => s.grossCents)).toEqual([62_400, 78_000, 9_600]);
  });

  it("el ×2 no se aplica a un bien usado", () => {
    const r = calc([laptop({ doubleCoefficient: true, isNew: false })]);
    expect(r.result.assets[0].coefficientPercent).toBe(26);
    expect(r.warnings.join(" ")).toContain("solo para elementos nuevos");
  });

  it("un coeficiente elegido menor que el máximo se respeta: 15 % → 22.500 c al año", () => {
    const a = calc([laptop({ coefficientPercent: 15, inServiceDate: "2026-01-01" })]).result.assets[0];
    expect(a.yearGrossCents).toBe(22_500);
  });

  it("rechaza un coeficiente por encima del máximo, por debajo del que agota el período máximo y un id repetido", () => {
    expect(() => calc([laptop({ coefficientPercent: 30 })])).toThrow();
    // 9 % × 10 años = 90 % < 100 %: superaría los 10 años máximos de la tabla.
    expect(() => calc([laptop({ coefficientPercent: 9 })])).toThrow();
    expect(() => calc([laptop(), laptop()])).toThrow();
  });

  it("un turismo avisa de la regla del art. 22.4 del Reglamento del IRPF", () => {
    const r = calc([{ id: "v", name: "Coche", kind: "vehiculo", inServiceDate: "2026-01-01", baseCents: 2_000_000 }]);
    // 2.000.000 × 16 % = 320.000 c/año (365/365).
    expect(r.result.totalDeductibleCents).toBe(320_000);
    expect(r.warnings.join(" ")).toContain("art. 22.4");
  });
});

describe("libertad de amortización (art. 12.3.e LIS)", () => {
  const silla = (o: Partial<AssetInput> = {}): AssetInput => ({ id: "silla", name: "Silla", kind: "mobiliario", inServiceDate: "2026-05-02", baseCents: 24_000, ...o });

  it("un bien nuevo de 240 € se deduce entero en el año, en el trimestre de la puesta en funcionamiento", () => {
    const a = calc([silla()]).result.assets[0];
    expect(a.method).toBe("free");
    expect(a.yearDeductibleCents).toBe(24_000);
    expect(a.quarterCumulativeDeductibleCents).toEqual([0, 24_000, 24_000, 24_000]);
    expect(a.pendingCents).toBe(0);
  });

  it("el valor es por unidad: 3 monitores por 840 € son 280 € cada uno (libres); 4 por 1.300 €, 325 € (por tabla)", () => {
    const libre = calc([silla({ id: "m3", kind: "equipos_informaticos", baseCents: 84_000, units: 3 })]).result.assets[0];
    expect(libre.unitCostCents).toBe(28_000);
    expect(libre.method).toBe("free");
    const tabla = calc([silla({ id: "m4", kind: "equipos_informaticos", baseCents: 130_000, units: 4 })]).result.assets[0];
    expect(tabla.unitCostCents).toBe(32_500);
    expect(tabla.method).toBe("linear");
  });

  it("el IVA no deducible suma al valor: 280 € + 58,80 € de IVA no deducible = 338,80 € > 300 €", () => {
    const a = calc([silla({ baseCents: 28_000, nonDeductibleVatCents: 5_880 })]).result.assets[0];
    expect(a.costCents).toBe(33_880);
    expect(a.method).toBe("linear");
  });

  it("300,00 € exactos entra; 300,01 € no", () => {
    expect(calc([silla({ baseCents: 30_000 })]).result.assets[0].method).toBe("free");
    expect(calc([silla({ baseCents: 30_001 })]).result.assets[0].method).toBe("linear");
  });

  it("el valor unitario no se redondea antes de comparar: 3 sillas por 900,01 € son 300,0033 € cada una (por tabla)", () => {
    // 90.001 c ÷ 3 = 30.000,33 c por unidad > 30.000 c. Redondeado a 30.000 c entraría; comparado con enteros (90.001 > 30.000 × 3) no.
    const a = calc([silla({ id: "s3", baseCents: 90_001, units: 3 })]).result.assets[0];
    expect(a.method).toBe("linear");
    // Justo en el límite (900,00 € entre 3 = 300,00 €) sí es libre.
    expect(calc([silla({ id: "s3", baseCents: 90_000, units: 3 })]).result.assets[0].method).toBe("free");
  });

  it("no se aplica a un bien usado, a un programa informático ni si se renuncia a ella", () => {
    const usado = calc([silla({ isNew: false })]);
    expect(usado.result.assets[0].method).toBe("linear");
    expect(usado.result.assets[0].freeDeniedReason).toContain("no es un elemento nuevo");
    const sw = calc([silla({ kind: "software" })]);
    expect(sw.result.assets[0].freeDeniedReason).toContain("intangible");
    const renuncia = calc([silla({ freeDepreciation: false })]);
    expect(renuncia.result.assets[0].method).toBe("linear");
    expect(renuncia.result.assets[0].freeDeniedReason).toBeNull();
  });

  it("límite de 25.000 € al año: caben 86 bienes de 290 € (24.940 €) y el 87.º pasa a la tabla", () => {
    // 86 × 29.000 c = 2.494.000 c ≤ 2.500.000; el 87.º suma 2.523.000 > 2.500.000. Los 14 restantes, mobiliario al 10 %
    // desde el 01/01/2026 (365/365): 2.900 c cada uno. Total deducible: 2.494.000 + 14 × 2.900 = 2.534.600.
    const assets = Array.from({ length: 100 }, (_, n) => silla({ id: `s${String(n).padStart(3, "0")}`, inServiceDate: "2026-01-01", baseCents: 29_000 }));
    const r = calc(assets);
    expect(r.result.assets.filter((a) => a.method === "free")).toHaveLength(86);
    expect(r.result.freeUsedCents).toBe(2_494_000);
    expect(r.result.freeLimitCents).toBe(2_500_000);
    expect(r.result.totalDeductibleCents).toBe(2_534_600);
    expect(r.result.assets[86].freeDeniedReason).toContain("25.000");
  });

  it("el límite se reparte por orden de fecha, no por orden de entrada", () => {
    const tarde = Array.from({ length: 86 }, (_, n) => silla({ id: `a${n}`, inServiceDate: "2026-02-01", baseCents: 29_000 }));
    const temprano = silla({ id: "zz", inServiceDate: "2026-01-02", baseCents: 29_000 });
    const r = calc([...tarde, temprano]);
    expect(r.result.assets.find((a) => a.id === "zz")!.method).toBe("free");
    expect(r.result.assets.filter((a) => a.method === "linear")).toHaveLength(1);
  });
});

describe("trazabilidad, fuentes y determinismo", () => {
  const mix = (): AssetInput[] => [laptop({ businessUsePercent: 50 }), { id: "silla", name: "Silla", kind: "mobiliario", inServiceDate: "2026-05-02", baseCents: 24_000 }];
  const r = calc(mix());

  it("cada paso del desglose tiene explicación y fuentes", () => {
    const ex = explainResult(r);
    expect(r.breakdown.length).toBeGreaterThan(8);
    ex.forEach((e, n) => {
      expect(e, r.breakdown[n].ruleId).not.toBeNull();
      expect(e!.sources.length).toBeGreaterThan(0);
    });
    expect(r.breakdown.map((s) => s.ruleId)).toEqual(expect.arrayContaining(["AMORT.COSTE", "AMORT.COEFICIENTE", "AMORT.LIBERTAD", "AMORT.DIAS", "AMORT.EJERCICIO", "AMORT.AFECTO", "AMORT.TOTAL"]));
  });

  it("cita la Orden de 1998, la tabla de la AEAT, el Reglamento del IRPF y la Ley del IS con artículo", () => {
    expect(r.sources.map((s) => s.id)).toEqual(expect.arrayContaining(["ORDEN_AMORT_1998", "AEAT_TABLA_AMORT", "RIRPF", "LIS"]));
    expect(r.sources.find((s) => s.id === "LIS")!.reference).toContain("12.3.e");
  });

  it("el total del desglose coincide con el resultado y es determinista", () => {
    // 15.600 (portátil al 50 %) + 24.000 (silla libre) = 39.600 c.
    expect(r.result.totalDeductibleCents).toBe(39_600);
    expect(r.breakdown.find((s) => s.ruleId === "AMORT.TOTAL")!.value).toBe(396);
    expect(calc(mix()).calculationId).toBe(r.calculationId);
    expect(r.engineVersion).toBe(ENGINE_VERSION);
    expect(ENGINE_VERSION).toBe("0.16.0");
  });

  it("el acumulado trimestral del total no pasa de lo del año y el cuarto trimestre lo iguala", () => {
    expect(r.result.quarterCumulativeDeductibleCents[3]).toBe(r.result.totalDeductibleCents);
    for (let q = 1; q < 4; q++) expect(r.result.quarterCumulativeDeductibleCents[q]).toBeGreaterThanOrEqual(r.result.quarterCumulativeDeductibleCents[q - 1]);
    expect(r.result.quarterDeductibleCents.reduce((a, b) => a + b, 0)).toBe(r.result.totalDeductibleCents);
  });

  it("sin bienes el resultado es cero", () => {
    expect(calc([]).result.totalDeductibleCents).toBe(0);
  });
});
