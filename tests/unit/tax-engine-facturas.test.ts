/**
 * Motor 0.8.0: casillas del 303, 111 y 115 a partir de facturas, sugerencia de deducibilidad, cobros pendientes,
 * numeración por serie y dinero frente a Hacienda con IVA de facturas no cobradas. Valores calculados a mano.
 */
import { describe, expect, it } from "vitest";
import {
  ENGINE_VERSION,
  analyzeInvoiceNumbering,
  analyzeReceivables,
  calculateModelo111FromInvoices,
  calculateModelo115FromInvoices,
  calculateModelo303,
  calculateMoneySplit,
  explainResult,
  suggestDeductibility,
} from "@cuadra/tax-engine";

describe("modelo 303: casillas", () => {
  it("rellena 01-09, 27, 28-31, 45, 46, 64-71 con las cuotas calculadas a mano", () => {
    const r = calculateModelo303({
      fiscalYear: 2026,
      quarter: 2,
      sales: [
        { base: 1000, rate: 21 },
        { base: 500, rate: 10 },
        { base: 200, rate: 4 },
      ],
      purchases: [{ base: 400, rate: 21 }],
      investmentVat: 10,
      previousCompensation: 5,
    });
    // 21 % de 1.000 = 210; 10 % de 500 = 50; 4 % de 200 = 8 → 268. Soportado: 21 % de 400 = 84 + 10 de inversión = 94.
    // Resultado 268 − 94 = 174; compensación 5 → 169.
    expect(r.result.boxes).toEqual({
      "01": 200, "02": 4, "03": 8,
      "04": 500, "05": 10, "06": 50,
      "07": 1000, "08": 21, "09": 210,
      "27": 268,
      "28": 400, "29": 84, "31": 10,
      "45": 94, "46": 174, "64": 174, "65": 100, "66": 174,
      "78": 5, "69": 169, "71": 169, "30": 0, "110": 5, "87": 0,
    });
    expect(r.result.finalResult).toBe(169);
  });

  it("sin operaciones: todas las casillas de importe a cero y los tipos siguen indicados", () => {
    const r = calculateModelo303({ fiscalYear: 2026, quarter: 1 });
    expect(r.result.boxes["27"]).toBe(0);
    expect(r.result.boxes["71"]).toBe(0);
    expect(r.result.boxes["08"]).toBe(21);
  });

  it("un resultado negativo (a compensar) sale con signo en 46, 69 y 71", () => {
    const r = calculateModelo303({ fiscalYear: 2026, quarter: 3, sales: [{ base: 100, rate: 21 }], purchases: [{ base: 1000, rate: 21 }] });
    // 21 − 210 = −189
    expect(r.result.boxes["46"]).toBe(-189);
    expect(r.result.boxes["71"]).toBe(-189);
  });
});

describe("modelos 111 y 115 desde facturas", () => {
  it("111: suma las retenciones registradas (no las recalcula)", () => {
    const r = calculateModelo111FromInvoices({ fiscalYear: 2026, quarter: 2, professionalsCount: 2, professionalsPaid: 3000, professionalsWithheld: 450, ratesSeen: [15] });
    expect(r.result.boxes).toMatchObject({ "07": 2, "08": 3000, "09": 450, "28": 450, "30": 450 });
    expect(r.result.amountToPay).toBe(450);
    expect(r.result.dueDate).toBe("2026-07-20");
    expect(r.warnings.filter((w) => w.includes("tipo habitual"))).toEqual([]);
    expect(r.engineVersion).toBe(ENGINE_VERSION);
  });

  it("111: con nóminas y una complementaria 28 = 03 + 09 y 30 = 28 − 29", () => {
    const r = calculateModelo111FromInvoices({ fiscalYear: 2026, quarter: 1, professionalsCount: 1, professionalsPaid: 1000, professionalsWithheld: 150, employeesCount: 1, employeesPaid: 2000, employeesWithheld: 300, previousResult: 100 });
    expect(r.result.boxes["28"]).toBe(450);
    expect(r.result.boxes["30"]).toBe(350);
    expect(r.result.amountToPay).toBe(350);
  });

  it("111: avisa de un tipo poco habitual (12 %) y de que no hay pagos", () => {
    const odd = calculateModelo111FromInvoices({ fiscalYear: 2026, quarter: 1, professionalsCount: 1, professionalsPaid: 1000, professionalsWithheld: 120, ratesSeen: [12] });
    expect(odd.warnings.some((w) => w.includes("12 %") && w.includes("tipo habitual"))).toBe(true);
    const empty = calculateModelo111FromInvoices({ fiscalYear: 2026, quarter: 1 });
    expect(empty.result.amountToPay).toBe(0);
    expect(empty.warnings.some((w) => w.includes("no tienes que presentar"))).toBe(true);
  });

  it("111: la retención no puede superar la base", () => {
    expect(() => calculateModelo111FromInvoices({ fiscalYear: 2026, quarter: 1, professionalsPaid: 100, professionalsWithheld: 101 })).toThrow();
  });

  it("115: 19 % de 1.500 € de alquiler = 285 € en las casillas 02, 03 y 05", () => {
    const r = calculateModelo115FromInvoices({ fiscalYear: 2026, quarter: 1, landlords: 1, rentBase: 1500, withheld: 285, ratesSeen: [19] });
    expect(r.result.boxes).toEqual({ "01": 1, "02": 1500, "03": 285, "04": 0, "05": 285 });
    expect(r.result.dueDate).toBe("2026-04-20");
    expect(r.warnings).toEqual(expect.not.arrayContaining([expect.stringContaining("no es el tipo")]));
  });

  it("115: acepta el 7,6 % reducido y avisa de otro tipo", () => {
    expect(calculateModelo115FromInvoices({ fiscalYear: 2026, quarter: 4, landlords: 1, rentBase: 1000, withheld: 76, ratesSeen: [7.6] }).warnings.some((w) => w.includes("no es el tipo"))).toBe(false);
    expect(calculateModelo115FromInvoices({ fiscalYear: 2026, quarter: 4, landlords: 1, rentBase: 1000, withheld: 150, ratesSeen: [15] }).warnings.some((w) => w.includes("15 %"))).toBe(true);
  });
});

describe("sugerencia de deducibilidad", () => {
  it("suministros de la vivienda: 30 % × 20 % de la vivienda = 6 %; 12,5 % → 3,75 %", () => {
    const a = suggestDeductibility({ category: "suministros_vivienda", homeOfficePercent: 20 });
    expect(a).toMatchObject({ status: "partial", percentage: 6, basis: "norma" });
    expect(a.citations[0].reference).toContain("30.2.5.ª b)");
    expect(suggestDeductibility({ category: "suministros_vivienda", homeOfficePercent: 12.5 }).percentage).toBe(3.75);
  });

  it("suministros de la vivienda sin metros: no sugiere porcentaje y lo pide", () => {
    const s = suggestDeductibility({ category: "suministros_vivienda" });
    expect(s.status).toBe("review");
    expect(s.percentage).toBeNull();
    expect(s.reason).toContain("porcentaje de tu vivienda");
  });

  it("vehículo: 50 % con uso mixto (presunción del IVA) y 100 % si es exclusivo", () => {
    const mixed = suggestDeductibility({ category: "vehiculo" });
    // IRPF y IVA por separado: un turismo de uso mixto no deduce IRPF (art. 22.4 RIRPF) pero sí el 50 % del IVA (art. 95.Tres.2.ª LIVA).
    expect(mixed).toMatchObject({ status: "not_deductible", irpfPercentage: 0, ivaPercentage: 50, percentage: 0, basis: "presuncion", requiresIndividualConfirmation: true });
    expect(mixed.caution).toContain("0 % de IRPF");
    expect(mixed.citations.map((c) => c.reference).join(" ")).toContain("95.Tres.2.ª");
    expect(mixed.citations.map((c) => c.reference).join(" ")).toContain("22.4");
    expect(suggestDeductibility({ category: "vehiculo", vehicleExclusive: true })).toMatchObject({ status: "deductible", irpfPercentage: 100, ivaPercentage: 100, requiresIndividualConfirmation: true });
  });

  it("móvil e internet: 50 % como criterio prudente, no como norma", () => {
    expect(suggestDeductibility({ category: "telefono" })).toMatchObject({ percentage: 50, basis: "criterio" });
  });

  it("dietas: 100 % hasta el límite diario, con los importes del art. 9.A.3.a RIRPF", () => {
    const s = suggestDeductibility({ category: "dietas" });
    expect(s.percentage).toBe(100);
    expect(s.conditions.join(" ")).toContain("26.67");
    expect(s.citations.map((c) => c.reference).join(" ")).toContain("30.2.5.ª c)");
  });

  it("categorías generales al 100 %, «otros» y vacío sin sugerencia", () => {
    for (const c of ["material", "software", "gestoria", "alquiler", "suministros", "formacion", "publicidad", "cuota_autonomos"]) {
      expect(suggestDeductibility({ category: c })).toMatchObject({ status: "deductible", percentage: 100 });
      expect(suggestDeductibility({ category: c }).citations.length).toBeGreaterThan(0);
    }
    expect(suggestDeductibility({ category: "otros" })).toMatchObject({ status: "review", percentage: null });
    expect(suggestDeductibility({ category: null })).toMatchObject({ status: "review", percentage: null });
    expect(suggestDeductibility({ category: "inventada" }).percentage).toBeNull();
  });
});

describe("cobros pendientes", () => {
  const entries = [
    { id: "A", issueDate: "2026-10-01", dueDate: "2026-11-20", paymentStatus: "pending" as const, vatCents: 2100, totalCents: 12100 },
    { id: "B", issueDate: "2026-10-05", dueDate: null, paymentStatus: "pending" as const, vatCents: 420, totalCents: 2420 },
    { id: "C", issueDate: "2026-10-06", dueDate: "2026-10-30", paymentStatus: "paid" as const, vatCents: 999, totalCents: 9999 },
    { id: "D", issueDate: "2026-10-07", dueDate: "2026-10-30", paymentStatus: "unknown" as const, vatCents: 999, totalCents: 9999 },
    { id: "E", issueDate: "2026-11-25", dueDate: "2026-12-05", paymentStatus: "pending" as const, vatCents: 210, totalCents: 1210 },
  ];
  it("suma solo lo pendiente y su IVA; vencida solo con vencimiento anterior a hoy", () => {
    const r = analyzeReceivables({ entries, today: "2026-12-01" });
    expect(r.pendingCount).toBe(3);
    expect(r.pendingTotalCents).toBe(12100 + 2420 + 1210);
    expect(r.pendingVatCents).toBe(2100 + 420 + 210);
    expect(r.overdueIds).toEqual(["A"]);
    expect(r.overdueDays.A).toBe(11);
    expect(r.overdueTotalCents).toBe(12100);
  });
  it("el día del vencimiento aún no está vencida", () => {
    expect(analyzeReceivables({ entries, today: "2026-11-20" }).overdueCount).toBe(0);
    expect(analyzeReceivables({ entries, today: "2026-11-21" }).overdueDays.A).toBe(1);
  });
});

describe("numeración por serie", () => {
  const e = (id: string, number: string | null, issueDate: string, extra: Record<string, unknown> = {}) => ({ id, series: "A", number, issueDate, ...extra });
  it("detecta saltos y repetidos: 1, 2, 4, 4, 7 → faltan el 3 y del 5 al 6; 4 repetido", () => {
    const r = analyzeInvoiceNumbering({
      entries: [e("1", "A-001", "2026-01-10"), e("2", "A-002", "2026-01-11"), e("4a", "A-004", "2026-01-12"), e("4b", "A-004", "2026-01-13"), e("7", "A-007", "2026-01-14")],
    });
    expect(r.reports).toHaveLength(1);
    const g = r.reports[0];
    expect(g.gaps.map((x) => [x.fromLabel, x.toLabel, x.count])).toEqual([["A-003", "A-003", 1], ["A-005", "A-006", 2]]);
    expect(g.duplicates).toEqual([{ label: "A-004", ids: ["4a", "4b"] }]);
    expect(g.firstLabel).toBe("A-001");
    expect(g.lastLabel).toBe("A-007");
    expect(r.hasIssues).toBe(true);
    expect(r.flaggedIds).toEqual(expect.arrayContaining(["4a", "4b", "2", "7"]));
  });
  it("una factura anulada ocupa su número: no es un salto ni un repetido", () => {
    const r = analyzeInvoiceNumbering({
      entries: [e("1", "A-001", "2026-01-10"), e("2", "A-002", "2026-01-11", { voided: true }), e("2b", "A-002", "2026-01-12"), e("3", "A-003", "2026-01-13")],
    });
    expect(r.hasIssues).toBe(false);
    expect(r.reports[0].gaps).toEqual([]);
    expect(r.reports[0].duplicates).toEqual([]);
  });
  it("series y ejercicios distintos no se mezclan; sin número no se puede comprobar", () => {
    const r = analyzeInvoiceNumbering({
      entries: [
        { id: "a1", series: "A", number: "1", issueDate: "2026-01-01" },
        { id: "b1", series: "B", number: "1", issueDate: "2026-01-01" },
        { id: "a2", series: "A", number: "1", issueDate: "2027-01-01" },
        { id: "x", series: null, number: null, issueDate: "2026-01-02" },
        { id: "y", series: "A", number: "sin-numero", issueDate: "2026-01-02" },
      ],
    });
    expect(r.hasIssues).toBe(false);
    expect(r.reports).toHaveLength(3);
    expect(r.unnumberedIds.sort()).toEqual(["x", "y"]);
  });
  it("numeración desordenada en el tiempo (el 5 es anterior al 4)", () => {
    const r = analyzeInvoiceNumbering({ entries: [e("4", "A-004", "2026-03-10"), e("5", "A-005", "2026-03-01")] });
    expect(r.reports[0].outOfOrderIds).toEqual(["5"]);
  });
  it("cuenta con ceros a la izquierda y prefijo de año (2026/009 → 2026/010 sin salto)", () => {
    const r = analyzeInvoiceNumbering({ entries: [{ id: "1", number: "2026/009", issueDate: "2026-05-01" }, { id: "2", number: "2026/010", issueDate: "2026-05-02" }] });
    expect(r.hasIssues).toBe(false);
    expect(r.reports[0].firstLabel).toBe("2026/009");
  });
});

describe("dinero frente a Hacienda: IVA de facturas no cobradas", () => {
  const base = { fiscalYear: 2026 as const, collectedToDate: 10_000, paidToDate: 1_000, vatToReserve: 1_500, irpfToReserve: 2_000 };
  it("resta lo pendiente de cobro del dinero y muestra su IVA aparte (sigue siendo de Hacienda)", () => {
    const with_ = calculateMoneySplit({ ...base, pendingCollectionToDate: 2_420, pendingCollectionVat: 420 });
    const without = calculateMoneySplit(base);
    // 10.000 − 2.420 − 1.000 = 6.580
    expect(with_.result.cashEstimate).toBe(6_580);
    expect(without.result.cashEstimate).toBe(9_000);
    expect(with_.result.pendingCollection).toBe(2_420);
    expect(with_.result.unpaidVat).toBe(420);
    // El IVA que es de Hacienda NO baja por no haber cobrado.
    expect(with_.result.vat).toBe(1_500);
    expect(with_.result.haciendaTotal).toBe(without.result.haciendaTotal);
    expect(with_.result.yours).toBe(6_580 - 1_500 - 2_000);
    expect(with_.breakdown.some((s) => s.ruleId === "SPLIT.IVA_NO_COBRADO" && s.value === 420)).toBe(true);
  });
  it("sin facturas pendientes el resultado es el de siempre y todos los pasos tienen explicación", () => {
    const r = calculateMoneySplit({ ...base, pendingCollectionToDate: 2_420, pendingCollectionVat: 420 });
    expect(calculateMoneySplit(base).result.pendingCollection).toBe(0);
    expect(explainResult(r).every((x) => x !== null)).toBe(true);
  });
});
