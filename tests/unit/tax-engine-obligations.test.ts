import { describe, expect, it } from "vitest";
import { CALENDAR_VERSION, ENGINE_VERSION, obligationsForProfile } from "./engine-under-test";

const model = (r: ReturnType<typeof obligationsForProfile>, key: string) => r.obligations.find((o) => o.key === key)!;

describe("obligationsForProfile · tu año fiscal", () => {
  it("autónomo básico en directa: 303/390, 130, 347 posible y renta; sin 111 ni 115", () => {
    const r = obligationsForProfile({ fiscalYear: 2026 });
    expect(r.engineVersion).toBe(ENGINE_VERSION);
    expect(r.calendarVersion).toBe(CALENDAR_VERSION);
    expect(model(r, "303").applies).toBe("yes");
    expect(model(r, "130").applies).toBe("yes");
    expect(model(r, "111").applies).toBe("no");
    expect(model(r, "115").applies).toBe("no");
    expect(model(r, "347").applies).toBe("maybe");
    expect(model(r, "100").applies).toBe("yes");
    expect(r.obligations.find((o) => o.key === "131")).toBeUndefined();
    expect(r.obligations.find((o) => o.key === "349")).toBeUndefined();
  });

  it("los plazos salen del calendario del motor (hechos a mano)", () => {
    const r = obligationsForProfile({ fiscalYear: 2026 });
    const d303 = model(r, "303").deadlines.filter((d) => d.model === "303").map((d) => d.date);
    // 20-abr-2026 (lunes), 20-jul-2026 (lunes), 20-oct-2026 (martes) y 30-ene-2027 (sábado) → lunes 1-feb-2027
    expect(d303).toEqual(["2026-04-20", "2026-07-20", "2026-10-20", "2027-02-01"]);
    expect(model(r, "303").deadlines.find((d) => d.model === "390")?.date).toBe("2027-02-01");
    expect(model(r, "100").deadlines.map((d) => d.date)).toEqual(["2027-06-30"]);
    expect(model(r, "347").deadlines.map((d) => d.date)).toEqual(["2027-03-01"]); // 28-feb-2027 es domingo
  });

  it("cada obligación cita regla y fuente", () => {
    const r = obligationsForProfile({ fiscalYear: 2026, hasEmployees: true, rentsPremises: true, intraEu: true });
    for (const o of r.obligations.filter((x) => x.applies !== "no")) {
      expect(o.rule.length).toBeGreaterThan(10);
      expect(o.why.length).toBeGreaterThan(20);
      expect(o.sources.length).toBeGreaterThan(0);
      expect(o.sources.every((s) => s.url.startsWith("https://"))).toBe(true);
    }
    expect(model(r, "111").applies).toBe("yes");
    expect(model(r, "115").applies).toBe("yes");
    expect(model(r, "349").applies).toBe("yes");
    expect(model(r, "111").deadlines.find((d) => d.model === "190")?.date).toBe("2027-02-01"); // 31-ene-2027 es domingo
    expect(model(r, "115").deadlines.find((d) => d.model === "115" && d.period === "4T 2026")?.date).toBe("2027-01-20");
  });

  it("módulos: 131 en lugar de 130", () => {
    const r = obligationsForProfile({ fiscalYear: 2026, estimation: "modulos" });
    expect(model(r, "131").applies).toBe("yes");
    expect(model(r, "131").deadlines).toHaveLength(4);
    expect(r.obligations.find((o) => o.key === "130")).toBeUndefined();
    expect(r.assumptions.join(" ")).toMatch(/régimen simplificado del IVA/);
  });

  it("más del 70 % con retención: no presenta el 130 (art. 110.3.a RIRPF) y lo explica", () => {
    const r = obligationsForProfile({ fiscalYear: 2026, invoicesToCompanies: true, withholdingOver70: true });
    const o = model(r, "130");
    expect(o.applies).toBe("no");
    expect(o.deadlines).toEqual([]);
    expect(o.rule).toMatch(/110\.3\.a/);
    // sin facturar a empresas la casilla no tiene efecto
    expect(model(obligationsForProfile({ fiscalYear: 2026, withholdingOver70: true }), "130").applies).toBe("yes");
  });

  it("IVA: recargo de equivalencia y exento no presentan 303; criterio de caja sí", () => {
    for (const vatRegime of ["recargo_equivalencia", "exento"] as const) {
      const o = model(obligationsForProfile({ fiscalYear: 2026, vatRegime }), "303");
      expect(o.applies).toBe("no");
      expect(o.deadlines).toEqual([]);
    }
    const caja = model(obligationsForProfile({ fiscalYear: 2026, vatRegime: "criterio_caja" }), "303");
    expect(caja.applies).toBe("yes");
    expect(caja.why).toMatch(/criterio de caja/);
  });

  it("347 pasa a «te toca» si se marca que superas 3.005,06 €", () => {
    expect(model(obligationsForProfile({ fiscalYear: 2026, operations3005: true }), "347").applies).toBe("yes");
  });

  it("sociedad: no hay renta ni 130; sí Sociedades", () => {
    const r = obligationsForProfile({ fiscalYear: 2026, entity: "sociedad" });
    expect(model(r, "100").applies).toBe("no");
    expect(r.obligations.find((o) => o.key === "130")).toBeUndefined();
    expect(model(r, "200").applies).toBe("yes");
    expect(r.reta).toBeNull();
  });

  describe("retención en las facturas", () => {
    it("profesional que factura a empresas dentro de sus tres primeros ejercicios: 7 %", () => {
      const w = obligationsForProfile({ fiscalYear: 2026, invoicesToCompanies: true, activityStartDate: "2025-03-01" }).withholding;
      expect(w.applies).toBe(true);
      expect(w.rate).toBe(7);
    });
    it("el tercer ejercicio aún cuenta (inicio + 2) y el cuarto no", () => {
      expect(obligationsForProfile({ fiscalYear: 2026, invoicesToCompanies: true, activityStartDate: "2024-12-31" }).withholding.rate).toBe(7);
      expect(obligationsForProfile({ fiscalYear: 2026, invoicesToCompanies: true, activityStartDate: "2023-12-31" }).withholding.rate).toBe(15);
    });
    it("sin fecha de alta: 15 %", () => {
      expect(obligationsForProfile({ fiscalYear: 2026, invoicesToCompanies: true }).withholding.rate).toBe(15);
    });
    it("a particulares o con actividad empresarial no hay retención", () => {
      expect(obligationsForProfile({ fiscalYear: 2026 }).withholding).toMatchObject({ applies: false, rate: null });
      expect(obligationsForProfile({ fiscalYear: 2026, invoicesToCompanies: true, activityKind: "empresarial" }).withholding).toMatchObject({ applies: false, rate: null });
    });
  });

  describe("base del RETA sugerida", () => {
    it("con rendimiento previsto de 1.000 €/mes: tramo 3 y base 849,67 → cuota 267,65 € (1.000×12×0,93/12 = 930 €/mes)", () => {
      const r = obligationsForProfile({ fiscalYear: 2026, expectedNetMonthly: 1000 }).reta!;
      expect(r.basis).toBe("expected_income");
      expect(r.monthlyComputableIncome).toBe(930);
      expect(r.bracket).toBe(3);
      expect(r.contributionBase).toBe(849.67);
      expect(r.monthlyFee).toBe(267.65);
      expect(r.annualFee).toBeCloseTo(267.65 * 12, 2);
    });
    it("sin previsión: base mínima de la tabla (653,59 € → 205,88 €)", () => {
      const r = obligationsForProfile({ fiscalYear: 2026 }).reta!;
      expect(r.basis).toBe("minimum");
      expect(r.contributionBase).toBe(653.59);
      expect(r.monthlyFee).toBe(205.88);
    });
    it("con tarifa plana la cuota es la fija de 80 € y avisa", () => {
      const o = obligationsForProfile({ fiscalYear: 2026, expectedNetMonthly: 1000, flatRate: true });
      expect(o.reta!.flatRateApplied).toBe(true);
      expect(o.reta!.monthlyFee).toBe(80);
      expect(o.warnings.join(" ")).toMatch(/tarifa plana/i);
    });
    it("cita el art. 308 LGSS", () => {
      expect(obligationsForProfile({ fiscalYear: 2026 }).reta!.sources.some((s) => s.id === "LGSS" && s.reference === "Art. 308")).toBe(true);
    });
  });

  it("rechaza entradas no válidas", () => {
    expect(() => obligationsForProfile({ fiscalYear: 2030 as 2026 })).toThrow();
    expect(() => obligationsForProfile({ fiscalYear: 2026, activityStartDate: "ayer" })).toThrow();
    expect(() => obligationsForProfile({ fiscalYear: 2026, expectedNetMonthly: -5 })).toThrow();
  });
});
