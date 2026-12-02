import { describe, expect, it } from "vitest";
import {
  CALENDAR_VERSION,
  ENGINE_VERSION,
  SUPPORTED_YEARS,
  annualDueDate,
  buildCalendar,
  calculateAnnualWithholdings,
  calculateCorporateTax,
  calculateModelo111FromInvoices,
  calculateModelo303FromInvoices,
  calculateModelo390FromQuarters,
  calculateModelo347FromInvoices,
  getParams,
  isProvisionalYear,
  periodDeadlines,
  quarterDueDate,
} from "@cuadra/tax-engine";

/** Todas las cifras se han calculado a mano; los comentarios muestran la cuenta. */

describe("390: resumen anual del IVA como suma de los 303 del libro", () => {
  const line = (rate: 21 | 10 | 4 | 0, base: number, quota: number) => ({ rate, base, quota });
  const quarters = [
    { quarter: 1 as const, sales: [line(21, 10_000, 2100), line(10, 2000, 200)], purchases: [line(21, 3000, 630)] },
    { quarter: 2 as const, sales: [line(21, 12_000, 2520), line(0, 1500, 0)], purchases: [line(21, 4000, 840)] },
    { quarter: 3 as const, sales: [line(21, 8000, 1680), line(4, 1000, 40)], purchases: [line(21, 2000, 420)], investmentBase: 3500, investmentVat: 735 },
    { quarter: 4 as const, sales: [line(21, 10_000, 2100)], purchases: [line(21, 5000, 1050), line(10, 1000, 100)] },
  ];

  it("un año con cuatro trimestres: devengado, deducible, resultado y volumen de operaciones", () => {
    const r = calculateModelo390FromQuarters({ fiscalYear: 2026, quarters, compensationApplied: 500 });
    // 21 %: base 10.000+12.000+8.000+10.000 = 40.000; cuota 2.100+2.520+1.680+2.100 = 8.400. 10 %: 2.000 / 200. 4 %: 1.000 / 40.
    expect(r.result.outputVatByRate).toEqual([
      { rate: 21, base: 40_000, quota: 8400 },
      { rate: 10, base: 2000, quota: 200 },
      { rate: 4, base: 1000, quota: 40 },
      { rate: 0, base: 1500, quota: 0 },
    ]);
    const b = r.result.boxes;
    expect(b["33"]).toBe(43_000); // 40.000 + 2.000 + 1.000 (el 0 % no entra en el devengo)
    expect(b["34"]).toBe(8640); // 8.400 + 200 + 40
    expect(b["47"]).toBe(8640);
    // Gastos: 21 % base 3.000+4.000+2.000+5.000 = 14.000, cuota 630+840+420+1.050 = 2.940; 10 %: 1.000 / 100.
    expect(b["48"]).toBe(15_000);
    expect(b["49"]).toBe(3040);
    // Bienes de inversión: base 3.500, cuota 735.
    expect(b["50"]).toBe(3500);
    expect(b["51"]).toBe(735);
    expect(b["64"]).toBe(3775); // 3.040 + 735
    expect(b["65"]).toBe(4865); // 8.640 − 3.775
    expect(b["85"]).toBe(500);
    expect(b["86"]).toBe(4365); // 4.865 − 500
    expect(b["99"]).toBe(43_000);
    expect(b["108"]).toBe(44_500); // + 1.500 al 0 %
    expect(r.result.zeroRatedBase).toBe(1500);
    expect(r.warnings.join(" ")).toContain("0 %");
  });

  it("el resumen anual coincide con la suma de los resultados de los cuatro 303", () => {
    const r = calculateModelo390FromQuarters({ fiscalYear: 2026, quarters });
    // 303: 2.300−630 = 1.670; 2.520−840 = 1.680; 1.720−(420+735) = 565; 2.100−1.150 = 950; suma 4.865.
    expect(r.result.quarterly.map((q) => q.generalRegimeResult)).toEqual([1670, 1680, 565, 950]);
    expect(r.result.quarterly.reduce((a, q) => a + q.generalRegimeResult, 0)).toBe(r.result.boxes["65"]);
    expect(r.result.quarterly[2].totalOutputVat).toBe(calculateModelo303FromInvoices({ fiscalYear: 2026, quarter: 3, sales: quarters[2].sales, purchases: quarters[2].purchases, investmentBase: 3500, investmentVat: 735 }).result.totalOutputVat);
  });

  it("solo aplica a compensar lo que cabe y avisa si el año está incompleto", () => {
    const r = calculateModelo390FromQuarters({ fiscalYear: 2026, quarters: quarters.slice(0, 1), compensationApplied: 5000 });
    // Resultado del 1T: 2.300 − 630 = 1.670: no se puede compensar más.
    expect(r.result.boxes["85"]).toBe(1670);
    expect(r.result.boxes["86"]).toBe(0);
    expect(r.warnings.join(" ")).toContain("incompleto");
    expect(r.warnings.join(" ")).toContain("superan el resultado");
  });

  it("el plazo sale del calendario: 30 de enero salvo fin de semana o festivo", () => {
    expect(calculateModelo390FromQuarters({ fiscalYear: 2026, quarters: [] }).result.dueDate).toBe("2027-02-01"); // 30/01/2027 es sábado
    expect(calculateModelo390FromQuarters({ fiscalYear: 2025, quarters: [] }).result.dueDate).toBe("2026-01-30"); // viernes
  });
});

describe("347: contrapartes sobre el umbral de 3.005,06 €", () => {
  const e = (id: string, side: "sales" | "purchases", taxId: string | null, date: string, totalCents: number, extra: Record<string, unknown> = {}) => ({
    id,
    side,
    taxId,
    taxIdStatus: taxId ? ("valid" as const) : ("missing" as const),
    name: taxId ?? "Sin NIF SL",
    date,
    totalCents,
    ...extra,
  });
  const run = (entries: Parameters<typeof calculateModelo347FromInvoices>[0]["entries"]) => calculateModelo347FromInvoices({ fiscalYear: 2026, entries });
  const find = (r: ReturnType<typeof run>, taxId: string, side: "sales" | "purchases") => r.result.parties.find((p) => p.taxId === taxId && p.side === side)!;

  it("justo en 3.005,06 € no se declara y con un céntimo más sí (por trimestre natural, con IVA)", () => {
    const r = run([
      e("a1", "sales", "A1", "2026-02-10", 150_000), // 1.500,00 € en el 1T
      e("a2", "sales", "A1", "2026-05-10", 150_506), // 1.505,06 € en el 2T → total 3.005,06 €
      e("b1", "sales", "B2", "2026-02-10", 150_000),
      e("b2", "sales", "B2", "2026-11-10", 150_507), // total 3.005,07 €
    ]);
    const a = find(r, "A1", "sales");
    expect(a.annualCents).toBe(300_506);
    expect(a.quarterCents).toEqual([150_000, 150_506, 0, 0]);
    expect(a.overThreshold).toBe(false);
    expect(a.declarable).toBe(false);
    const b = find(r, "B2", "sales");
    expect(b.annualCents).toBe(300_507);
    expect(b.quarterCents).toEqual([150_000, 0, 0, 150_507]);
    expect(b.overThreshold).toBe(true);
    expect(b.declarable).toBe(true);
    expect(b.operationKey).toBe("B");
    expect(r.result.totals.declarableParties).toBe(1);
    expect(r.result.thresholdCents).toBe(300_506);
  });

  it("ventas y compras con el mismo NIF se cuentan por separado (claves B y A)", () => {
    const r = run([e("s", "sales", "C3", "2026-03-01", 200_000), e("p", "purchases", "C3", "2026-03-01", 200_000)]);
    // 2.000 € de ventas y 2.000 € de compras: ninguna supera el umbral aunque juntas sumen 4.000 €.
    expect(r.result.parties).toHaveLength(2);
    expect(r.result.totals.declarableParties).toBe(0);
    const r2 = run([e("s", "sales", "C3", "2026-03-01", 200_000), e("p", "purchases", "C3", "2026-03-01", 400_000)]);
    expect(find(r2, "C3", "purchases")).toMatchObject({ declarable: true, operationKey: "A" });
    expect(find(r2, "C3", "sales").declarable).toBe(false);
    expect(r2.result.totals.declarablePurchasesCents).toBe(400_000);
  });

  it("las facturas con retención se excluyen (ya van al 190 o al 180) y se avisa", () => {
    const r = run([e("w", "purchases", "D4", "2026-04-01", 500_000, { withheld: true }), e("x", "purchases", "E5", "2026-04-01", 310_000)]);
    expect(r.result.parties.map((p) => p.taxId)).toEqual(["E5"]);
    expect(r.result.excludedWithholding).toEqual({ count: 1, cents: 500_000 });
    expect(r.warnings.join(" ")).toContain("con retención");
  });

  it("sin NIF o con NIF inválido no se puede declarar aunque supere el umbral", () => {
    const r = run([
      e("m", "sales", null, "2026-06-01", 400_000, { name: "Cliente sin NIF" }),
      e("i", "sales", "12345678X", "2026-06-02", 400_000, { taxIdStatus: "invalid" as const }),
    ]);
    const missing = r.result.parties.find((p) => p.taxIdStatus === "missing")!;
    const invalid = r.result.parties.find((p) => p.taxIdStatus === "invalid")!;
    expect(missing).toMatchObject({ overThreshold: true, declarable: false });
    expect(invalid).toMatchObject({ overThreshold: true, declarable: false });
    expect(missing.issues.join(" ")).toContain("no tiene NIF");
    expect(invalid.issues.join(" ")).toContain("349");
    expect(r.result.totals.overWithoutValidTaxId).toBe(2);
  });

  it("los abonos restan, los de otro ejercicio no cuentan y se vigila lo que está cerca del umbral", () => {
    const r = run([
      e("1", "sales", "F6", "2026-01-10", 300_000),
      e("2", "sales", "F6", "2026-09-10", 10_000),
      e("3", "sales", "F6", "2026-10-10", -20_000), // 3.000 + 100 − 200 = 2.900
      e("4", "sales", "F6", "2025-12-31", 900_000), // otro ejercicio
      e("5", "sales", "G7", "2026-02-01", 280_000), // 2.800 € ≥ 90 % del umbral (2.704,55 €)
    ]);
    expect(find(r, "F6", "sales").annualCents).toBe(290_000);
    expect(find(r, "F6", "sales").nearThreshold).toBe(true);
    expect(find(r, "G7", "sales").nearThreshold).toBe(true);
    expect(r.warnings.join(" ")).toContain("otro ejercicio");
  });

  it("una contraparte con facturas con NIF y otras sin NIF se une por el nombre y suma para el umbral", () => {
    // «Cliente X SL»: 2.500 € con NIF y 1.000 € sin NIF → 3.500 € > 3.005,06 €. Por separado ninguna llegaría al umbral.
    const r = run([
      e("a", "sales", "B12345674", "2026-02-10", 250_000, { name: "Cliente X, S.L." }),
      e("b", "sales", null, "2026-08-10", 100_000, { name: "cliente x sl" }),
    ]);
    expect(r.result.parties).toHaveLength(1);
    const p = find(r, "B12345674", "sales");
    expect(p.annualCents).toBe(350_000);
    expect(p.quarterCents).toEqual([250_000, 0, 100_000, 0]);
    expect(p.invoiceCount).toBe(2);
    expect(p.declarable).toBe(true);
    expect(p.issues.join(" ")).toContain("sin NIF");
    expect(r.warnings.join(" ")).toContain("se ha unido por el nombre");
  });

  it("lo mismo con un NIF inválido, y las compras no se mezclan con las ventas del mismo nombre", () => {
    const r = run([
      e("a", "sales", "B12345674", "2026-02-10", 250_000, { name: "Cliente X SL" }),
      e("b", "sales", "B1234567", "2026-03-10", 100_000, { name: "Cliente X SL", taxIdStatus: "invalid" as const }),
      e("c", "purchases", null, "2026-03-10", 100_000, { name: "Cliente X SL" }),
    ]);
    expect(find(r, "B12345674", "sales")).toMatchObject({ annualCents: 350_000, declarable: true });
    // La compra sin NIF no se une a la venta: otro lado.
    const purchase = r.result.parties.find((p) => p.side === "purchases")!;
    expect(purchase).toMatchObject({ annualCents: 100_000, taxIdStatus: "missing" });
  });

  it("si el nombre coincide con dos NIF distintos no se adivina: se avisa y no se une", () => {
    const r = run([
      e("a", "sales", "B12345674", "2026-02-10", 250_000, { name: "Cliente X SL" }),
      e("b", "sales", "A58818501", "2026-02-11", 250_000, { name: "Cliente X SL" }),
      e("c", "sales", null, "2026-03-10", 100_000, { name: "Cliente X SL" }),
    ]);
    expect(r.result.parties).toHaveLength(3);
    expect(find(r, "B12345674", "sales").annualCents).toBe(250_000);
    expect(r.warnings.join(" ")).toContain("podrían ser de 2 contrapartes distintas");
    expect(r.result.parties.find((p) => p.taxIdStatus === "missing")!.issues.join(" ")).toContain("no se ha podido unir");
  });

  it("el plazo del 347 es el último día de febrero o el siguiente hábil", () => {
    expect(run([]).result.dueDate).toBe("2027-03-01"); // 28/02/2027 es domingo
    expect(calculateModelo347FromInvoices({ fiscalYear: 2027, entries: [] }).result.dueDate).toBe("2028-02-29"); // martes
  });
});

describe("190 y 180: resúmenes anuales por perceptor, con el criterio de fecha de pago del 111 y el 115", () => {
  const w = (id: string, taxId: string | null, quarter: 1 | 2 | 3 | 4, baseCents: number, withheldCents: number, rate: number, name = "Perceptor") => ({ id, taxId, taxIdStatus: taxId ? ("valid" as const) : ("missing" as const), name, quarter, baseCents, withheldCents, rate });

  it("190: suma por NIF las retenciones pagadas en distintos trimestres y asigna la clave G y la subclave por tipo", () => {
    const r = calculateAnnualWithholdings({
      model: "190",
      fiscalYear: 2026,
      entries: [
        w("1", "P1", 1, 100_000, 15_000, 15), // 1.000 € / 150 €
        w("2", "P1", 3, 200_000, 30_000, 15), // 2.000 € / 300 €
        w("3", "P2", 2, 100_000, 7000, 7), // 1.000 € / 70 €
        w("4", "P3", 4, 50_000, 7500, 15), // mezcla 15 % y 7 %: 500 / 75 y 500 / 35
        w("5", "P3", 4, 50_000, 3500, 7),
      ],
    });
    const byNif = (n: string) => r.result.payees.find((p) => p.taxId === n)!;
    expect(byNif("P1")).toMatchObject({ baseCents: 300_000, withheldCents: 45_000, clave: "G", subclave: "01", quarterWithheldCents: [15_000, 0, 30_000, 0] });
    expect(byNif("P2")).toMatchObject({ baseCents: 100_000, withheldCents: 7000, subclave: "03" });
    expect(byNif("P2").issues.join(" ")).toContain("G03 propuesta");
    expect(byNif("P3")).toMatchObject({ baseCents: 100_000, withheldCents: 11_000, subclave: null });
    expect(byNif("P3").issues.join(" ")).toContain("subclave");
    // Totales: base 3.000+1.000+1.000 = 5.000 €; retenciones 450+70+110 = 630 €.
    expect(r.result.totals).toMatchObject({ payees: 3, baseCents: 500_000, withheldCents: 63_000 });
    expect(r.result.totals.quarterly.map((q) => q.withheldCents)).toEqual([15_000, 7000, 30_000, 11_000]);
    expect(r.result.totals.quarterly.map((q) => q.baseCents)).toEqual([100_000, 100_000, 200_000, 100_000]);
  });

  it("190: coincide con la suma de los cuatro 111 calculados con el mismo motor", () => {
    const entries = [w("1", "P1", 1, 100_000, 15_000, 15), w("2", "P1", 3, 200_000, 30_000, 15), w("3", "P2", 2, 100_000, 7000, 7)];
    const annual = calculateAnnualWithholdings({ model: "190", fiscalYear: 2026, entries });
    const q111 = ([1, 2, 3, 4] as const).map((q) => {
      const inQ = entries.filter((x) => x.quarter === q);
      return calculateModelo111FromInvoices({ fiscalYear: 2026, quarter: q, professionalsCount: inQ.length, professionalsPaid: inQ.reduce((a, x) => a + x.baseCents, 0) / 100, professionalsWithheld: inQ.reduce((a, x) => a + x.withheldCents, 0) / 100 });
    });
    expect(q111.map((c) => c.result.boxes["09"])).toEqual(annual.result.totals.quarterly.map((q) => q.withheldCents / 100));
  });

  it("190: sin NIF o con NIF inválido se avisa", () => {
    const r = calculateAnnualWithholdings({ model: "190", fiscalYear: 2026, entries: [w("1", null, 1, 100_000, 15_000, 15, "Ana López"), { ...w("2", "ZZ", 1, 100_000, 15_000, 15), taxIdStatus: "invalid" as const }] });
    expect(r.warnings.join(" ")).toContain("2 perceptores no tienen un NIF válido");
  });

  it("180: arrendadores, modalidad dineraria y aviso de lo que falta del inmueble y del mínimo de 900 €", () => {
    const r = calculateAnnualWithholdings({
      model: "180",
      fiscalYear: 2026,
      entries: [
        w("1", "L1", 1, 80_000, 15_200, 19, "Casa SL"),
        w("2", "L1", 2, 80_000, 15_200, 19, "Casa SL"),
        w("3", "L1", 3, 80_000, 15_200, 19, "Casa SL"),
        w("4", "L1", 4, 80_000, 15_200, 19, "Casa SL"),
        w("5", "L2", 1, 90_000, 17_100, 19, "Pequeño arrendador"),
      ],
    });
    const l1 = r.result.payees.find((p) => p.taxId === "L1")!;
    expect(l1).toMatchObject({ baseCents: 320_000, withheldCents: 60_800, clave: null, modalidad: "1" });
    expect(l1.issues.join(" ")).toContain("referencia catastral");
    const l2 = r.result.payees.find((p) => p.taxId === "L2")!;
    expect(l2.issues.join(" ")).toContain("no hay obligación de retener");
    expect(r.result.totals).toMatchObject({ payees: 2, baseCents: 410_000, withheldCents: 77_900 });
  });
});

describe("cambio de año: 2027 provisional y calendario de 2027 y 2028", () => {
  it("2027 está soportado, es provisional y no inventa parámetros: parte de los de 2026", () => {
    expect(SUPPORTED_YEARS).toContain(2027);
    expect(isProvisionalYear(2027)).toBe(true);
    expect(isProvisionalYear(2026)).toBe(false);
    const p27 = getParams(2027);
    const p26 = getParams(2026);
    expect(p27.status).toBe("provisional");
    expect(p27.reta).toEqual(p26.reta);
    expect(p27.generalRegime.smiMonthly14).toBe(p26.generalRegime.smiMonthly14);
    expect(p27.modelo347.threshold).toBe(3005.06);
    // Lo que no se hereda: la DA 67.ª (difícil justificación) solo vale en 2026 y no hay real decreto-ley de La Palma para 2027.
    expect([p27.irpf.edsHardToJustifyRate, p27.irpf.edsHardToJustifyCap]).toEqual([5, 2000]);
    expect([p26.irpf.edsHardToJustifyRate, p26.irpf.edsHardToJustifyCap]).toEqual([10, 3000]);
    expect(p27.laPalma.fromQuarter).toBe(5);
  });

  it("todo cálculo de 2027 avisa de que es provisional", () => {
    const r = calculateModelo303FromInvoices({ fiscalYear: 2027, quarter: 1, sales: [{ rate: 21, base: 1000, quota: 210 }] });
    expect(r.parameterStatus).toBe("provisional");
    expect(r.rulesetVersion).toBe("2027@2027.0.0-provisional");
    expect(r.warnings.join(" ")).toContain("Parámetros de 2027 pendientes de publicación");
    expect(r.result.finalResult).toBe(210);
  });

  it("el 111 del 1T de 2027 ya no rompe al buscar el plazo del 190 de 2027 (vence en 2028)", () => {
    const r = calculateModelo111FromInvoices({ fiscalYear: 2027, quarter: 1, professionalsCount: 1, professionalsPaid: 1000, professionalsWithheld: 150 });
    expect(r.result.dueDate).toBe("2027-04-20");
    expect(r.result.annualSummaryDueDate).toBe("2028-01-31");
  });

  it("plazos de enero y marzo de 2027 con el traslado de fines de semana", () => {
    const cal = buildCalendar({ year: 2027, vat: true, employees: true, rentsPremises: true, operations3005: true });
    const due = (model: string, period: string) => cal.deadlines.find((d) => d.model === model && d.period === period)?.date;
    expect(due("390", "2026")).toBe("2027-02-01"); // 30/01 sábado
    expect(due("190", "2026")).toBe("2027-02-01"); // 31/01 domingo
    expect(due("180", "2026")).toBe("2027-02-01");
    expect(due("347", "2026")).toBe("2027-03-01"); // 28/02 domingo
    expect(due("111", "4T 2026")).toBe("2027-01-20");
    expect(due("303", "4T 2026")).toBe("2027-02-01");
    // 1T de 2027 (20/04, martes) y 4T de 2027 (20/01/2028, jueves; 303 el 31/01/2028, lunes).
    expect(quarterDueDate(2027, 1)).toBe("2027-04-20");
    expect(annualDueDate("390", 2027)).toBe("2028-01-31");
    expect(periodDeadlines(2027, { year: 2027, vat: true, employees: true }).find((x) => x.model === "190")?.date).toBe("2028-01-31");
  });

  it("Sociedades 2027 no es provisional: la DT 44.ª de la Ley 27/2014 ya fija los tipos", () => {
    // Entidad de reducida dimensión (art. 101), 22 % en 2027: 100.000 € × 22 % = 22.000 €.
    const small = calculateCorporateTax({ fiscalYear: 2027, taxableBase: 100_000, companyType: "small" });
    expect(small.result.quota).toBe(22_000);
    expect(small.parameterStatus).toBe("verified");
    expect(small.warnings.join(" ")).not.toContain("pendientes de publicación");
    // Microempresa, escala permanente del art. 29.1: 50.000 × 17 % + 50.000 × 20 % = 8.500 + 10.000 = 18.500 €.
    expect(calculateCorporateTax({ fiscalYear: 2027, taxableBase: 100_000, companyType: "micro" }).result.quota).toBe(18_500);
    expect(calculateCorporateTax({ fiscalYear: 2027, taxableBase: 100_000, companyType: "general" }).result.quota).toBe(25_000);
    // 2026 sigue con la escala transitoria (23 % y 19 %/21 %).
    expect(calculateCorporateTax({ fiscalYear: 2026, taxableBase: 100_000, companyType: "small" }).result.quota).toBe(23_000);
    expect(calculateCorporateTax({ fiscalYear: 2026, taxableBase: 100_000, companyType: "micro" }).result.quota).toBe(20_000); // 50.000 × 19 % + 50.000 × 21 %
    // El resto de 2027 (autónomos) sigue provisional.
    expect(calculateModelo303FromInvoices({ fiscalYear: 2027, quarter: 1, sales: [{ rate: 21, base: 1000, quota: 210 }] }).parameterStatus).toBe("provisional");
  });

  it("las versiones quedan registradas", () => {
    expect(ENGINE_VERSION).toBe("0.14.0");
    expect(CALENDAR_VERSION).toBe("2026.12-c4");
  });
});
