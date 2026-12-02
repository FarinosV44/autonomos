import { describe, expect, it } from "vitest";
import { CALCULATORS, calculateAmortization, getCalculator } from "@cuadra/tax-engine";
import { AMORT_DEFAULTS, AMORT_EXAMPLE, AMORT_FAQ, AMORT_FIELDS, AMORT_LINKS, AMORT_PAGE, AMORT_PATH, AMORT_SECTIONS, AMORT_SOURCES, type AmortValues, defaultVatNonDeductible, toAmortizationInput } from "@/content/amortizacion";
import { catalog } from "@/content/catalog";
import { inlineLinkPaths } from "@/lib/inline-links";
import { llmsTxt, pageMarkdown } from "@/server/agent-markdown";
import { PUBLIC_TOOLS, runPublicTool } from "@/server/public-tools";

/**
 * Calculadora pública de amortización: los casos se calcularon a mano (céntimos, redondeo half-up por ejercicio):
 *   coste × coeficiente × días / días del año, con el primer año por días desde la puesta en funcionamiento (inclusive).
 */
const run = (over: Partial<AmortValues>) => calculateAmortization(toAmortizationInput({ ...AMORT_DEFAULTS, ...over })).result.assets[0]!;
const ded = (a: ReturnType<typeof run>) => a.schedule.map((r) => [r.year, r.deductibleCents]);

describe("calculadora de amortización: casos a mano", () => {
  it("ordenador de 1.200 € el 15/12/2026 (simplificada, 26 %): 17/365 el primer año y el resto en cuatro años más", () => {
    // 120.000 × 26 % = 31.200 al año; 31.200 × 17/365 = 1.453,15 → 1.453; 2030: 120.000 − 1.453 − 3 × 31.200 = 24.947.
    const a = run({});
    expect(a.method).toBe("linear");
    expect(a.costCents).toBe(120000);
    expect(ded(a)).toEqual([[2026, 1453], [2027, 31200], [2028, 31200], [2029, 31200], [2030, 24947]]);
    expect(a.schedule[0]).toMatchObject({ days: 17, daysInYear: 365 });
    expect(a.yearDeductibleCents).toBe(1453);
    expect(a.schedule.reduce((s, r) => s + r.deductibleCents, 0)).toBe(120000);
    expect(a.schedule.at(-1)!.pendingCents).toBe(0);
  });

  it("con el coeficiente ×2 (52 %): 2.906 el primer año y tres ejercicios", () => {
    // 120.000 × 52 % = 62.400; × 17/365 = 2.906,30 → 2.906; 2028: 120.000 − 2.906 − 62.400 = 54.694.
    expect(ded(run({ doubleCoefficient: true }))).toEqual([[2026, 2906], [2027, 62400], [2028, 54694]]);
    expect(run({ doubleCoefficient: true }).coefficientPercent).toBe(52);
  });

  it("estimación directa normal: equipos al 25 % (tabla del Impuesto sobre Sociedades)", () => {
    // 120.000 × 25 % = 30.000; × 17/365 = 1.397,26 → 1.397.
    const a = run({ mode: "normal" });
    expect(a.coefficientPercent).toBe(25);
    expect(a.schedule[0]!.deductibleCents).toBe(1397);
    expect(a.schedule[1]!.deductibleCents).toBe(30000);
  });

  it("libertad de amortización: una silla de 280 € se deduce entera el año de la compra", () => {
    const a = run({ kind: "mobiliario", price: 280 });
    expect(a.method).toBe("free");
    expect(ded(a)).toEqual([[2026, 28000]]);
    expect(a.coefficientPercent).toBe(100);
  });

  it("un monitor de 320 € (mobiliario) ya no entra: 10 % por días", () => {
    // 32.000 × 10 % = 3.200; × 17/365 = 149,04 → 149.
    const a = run({ kind: "mobiliario", price: 320 });
    expect(a.method).toBe("linear");
    expect(a.schedule[0]!.deductibleCents).toBe(149);
  });

  it("la libertad se mide por unidad: 20 unidades de 250 € (5.000 €) entran enteras", () => {
    const a = run({ kind: "herramientas", price: 5000, units: 20 });
    expect(a.method).toBe("free");
    expect(ded(a)).toEqual([[2026, 500000]]);
  });

  it("si renuncias a la libertad o no es nuevo, se amortiza con la tabla y se explica por qué", () => {
    const usado = run({ kind: "mobiliario", price: 280, isNew: false });
    expect(usado.method).toBe("linear");
    expect(usado.freeDeniedReason).toBe("no es un elemento nuevo");
    expect(run({ kind: "mobiliario", price: 280, freeDepreciation: false }).method).toBe("linear");
  });

  it("un programa informático no tiene libertad de amortización (intangible)", () => {
    const a = run({ kind: "software", price: 250 });
    expect(a.method).toBe("linear");
    expect(a.freeDeniedReason).toMatch(/intangible/);
  });

  it("el motor admite una afectación parcial (parte separable, p. ej. un local): se deduce la mitad de cada amortización", () => {
    // Bruto 1.453 → 726,5 → 727 (half-up); 2027: 31.200 × 50 % = 15.600.
    const a = run({ businessUsePercent: 50 });
    expect(a.schedule[0]).toMatchObject({ grossCents: 1453, deductibleCents: 727 });
    expect(a.schedule[1]!.deductibleCents).toBe(15600);
  });

  it("vehículo de 20.000 € + IVA, uso exclusivo y 50 % de IVA no deducible: se amortiza 22.100 € al 16 %", () => {
    // IVA 4.200; 50 % no deducible = 2.100 → coste 2.210.000 céntimos. 16 % = 353.600 al año.
    // 1/12/2026: 31 días → 353.600 × 31/365 = 30.031,78 → 30.032; 2033: 2.210.000 − 30.032 − 6 × 353.600 = 58.368.
    expect(defaultVatNonDeductible("vehiculo")).toBe(50);
    const a = run({ kind: "vehiculo", inServiceDate: "2026-12-01", price: 20000, vatNonDeductiblePercent: 50, vehicleUse: "exclusive" });
    expect(a.costCents).toBe(2210000);
    expect(a.schedule).toHaveLength(8);
    expect(a.schedule[0]).toMatchObject({ year: 2026, days: 31, deductibleCents: 30032 });
    expect(a.schedule[1]).toMatchObject({ year: 2027, deductibleCents: 353600 });
    expect(a.schedule.at(-1)).toMatchObject({ year: 2033, deductibleCents: 58368 });
  });

  it("vehículo de uso mixto: no se amortiza nada en el IRPF y el aviso de turismo solo sale con uso exclusivo", () => {
    const r = calculateAmortization(toAmortizationInput({ ...AMORT_DEFAULTS, kind: "vehiculo", price: 20000, vatNonDeductiblePercent: 50, vehicleUse: "mixed", inServiceDate: "2026-12-01" }));
    const a = r.result.assets[0]!;
    expect(a.yearDeductibleCents).toBe(0);
    expect(a.schedule.every((x) => x.deductibleCents === 0)).toBe(true);
    expect(r.warnings.join(" ")).not.toMatch(/turismo/);
    const excl = calculateAmortization(toAmortizationInput({ ...AMORT_DEFAULTS, kind: "vehiculo", price: 20000, vehicleUse: "exclusive", inServiceDate: "2026-12-01" }));
    expect(excl.warnings.join(" ")).toMatch(/turismo solo es elemento afecto/);
  });

  it("puesta en funcionamiento el 2/1/2027: en 2026 no deduce nada y el primer año es 364/365", () => {
    // 31.200 × 364/365 = 31.114,52 → 31.115; 2030: 120.000 − 31.115 − 2 × 31.200 − 31.200 = 26.485.
    const a = run({ inServiceDate: "2027-01-02" });
    expect(a.notStarted).toBe(true);
    expect(a.yearDeductibleCents).toBe(0);
    expect(ded(a)).toEqual([[2027, 31115], [2028, 31200], [2029, 31200], [2030, 26485]]);
  });

  it("el IVA que no se deduce suma al coste; el que se deduce, no", () => {
    expect(run({ price: 1000, vatNonDeductiblePercent: 0 }).costCents).toBe(100000);
    expect(run({ price: 1000, vatNonDeductiblePercent: 100 }).costCents).toBe(121000);
    expect(run({ price: 1000, vatRate: 10, vatNonDeductiblePercent: 100 }).costCents).toBe(110000);
  });

  it("entradas no válidas se rechazan con un mensaje comprensible", () => {
    expect(() => toAmortizationInput({ ...AMORT_DEFAULTS, price: 0 })).toThrow(/precio/);
    expect(() => toAmortizationInput({ ...AMORT_DEFAULTS, inServiceDate: "15/12/2026" })).toThrow(/fecha/);
    expect(() => toAmortizationInput({ ...AMORT_DEFAULTS, inServiceDate: "2010-01-01" })).toThrow(/2025/);
  });

  it("el ejemplo del texto sale del motor y coincide con las cifras a mano", () => {
    expect(AMORT_EXAMPLE.DEC[0]!.deductibleCents).toBe(1453);
    expect(AMORT_EXAMPLE.JAN[0]).toMatchObject({ year: 2027, deductibleCents: 31115 });
    expect(AMORT_EXAMPLE.DOUBLE[0]!.deductibleCents).toBe(2906);
    const text = JSON.stringify(AMORT_SECTIONS);
    for (const s of ["14,53 €", "312,00 €", "311,15 €", "29,06 €"]) expect(text, s).toContain(s);
  });
});

describe("registro en CALCULATORS, REST y MCP", () => {
  it("la calculadora está registrada y da el mismo resultado que el motor", () => {
    const calc = getCalculator("amortization");
    expect(calc).toBeTruthy();
    expect(calc!.mcpName).toBe("calculate_amortization");
    expect(CALCULATORS.map((c) => c.mcpName)).toContain("calculate_amortization");
    const input = toAmortizationInput(AMORT_DEFAULTS);
    expect(calc!.run(input)).toEqual(calculateAmortization(input));
  });

  it("está en las herramientas públicas (REST /v1/tools/amortization y MCP) con esquema de entrada y salida", () => {
    const tool = PUBLIC_TOOLS.find((t) => t.restId === "amortization")!;
    expect(tool.name).toBe("calculate_amortization");
    expect(tool.outputSchema).toBeTruthy();
    const out = runPublicTool("amortization", toAmortizationInput(AMORT_DEFAULTS));
    expect(out.ok).toBe(true);
    const data = (out as { data: { calculation: string; engineVersion: string; sources: unknown[]; result: { assets: Array<{ yearDeductibleCents: number }> } } }).data;
    expect(data.calculation).toBe("amortization");
    expect(data.sources.length).toBeGreaterThan(0);
    expect(data.result.assets[0]!.yearDeductibleCents).toBe(1453);
    expect(runPublicTool("calculate_amortization", toAmortizationInput(AMORT_DEFAULTS)).ok).toBe(true);
  });

  it("la API rechaza entradas no válidas con 400 y sin detalles internos", () => {
    const out = runPublicTool("amortization", { fiscalYear: 2026, assets: [{ id: "x", kind: "coche", inServiceDate: "hoy", baseCents: -5 }] });
    expect(out.ok).toBe(false);
    expect((out as { status: number }).status).toBe(400);
  });
});

describe("página pública: catálogo, Markdown y requisitos de contenido", () => {
  const entry = catalog().find((e) => e.path === AMORT_PATH)!;
  const paths = new Set(catalog().map((e) => e.path));

  it("está en el catálogo (sitemap, llms.txt y Markdown) con título ≤ 60 y descripción entre 80 y 155", () => {
    expect(entry.kind).toBe("herramienta");
    expect(entry.title.length).toBeLessThanOrEqual(60);
    expect(entry.description.length).toBeGreaterThanOrEqual(80);
    expect(entry.description.length).toBeLessThanOrEqual(155);
    expect(llmsTxt()).toContain(`${AMORT_PATH})`);
    const md = pageMarkdown(AMORT_PATH)!;
    expect(md).toContain(`# ${AMORT_PAGE.h1}`);
    expect(md).toContain("calculate_amortization");
    expect(md).toContain("## Fuentes oficiales");
  });

  it("enlaces internos a páginas del catálogo, sin /precios/, con la entrada del cierre y la de gastos", () => {
    const all = [...AMORT_SECTIONS.flatMap((s) => [...s.body, ...(s.bullets ?? [])]), ...AMORT_FAQ.map((f) => f.a)].flatMap(inlineLinkPaths).concat(AMORT_LINKS.map((l) => l.href));
    for (const l of all) expect(paths.has(l), l).toBe(true);
    expect(all.some((l) => l.startsWith("/precios"))).toBe(false);
    expect(all).toContain("/blog/gastos-antes-fin-de-ano-autonomos/");
    expect(all).toContain("/blog/cierre-ano-fiscal-autonomos/");
  });

  it("fuentes oficiales y nada de Amazon, marketplaces ni IVA internacional", () => {
    for (const s of AMORT_SOURCES) expect(s.url).toMatch(/^https:\/\/(www\.boe\.es|sede\.agenciatributaria\.gob\.es)\//);
    const t = JSON.stringify([AMORT_PAGE, AMORT_SECTIONS, AMORT_FAQ]).toLowerCase();
    for (const banned of ["amazon", "marketplace", "ioss", "gpsr"]) expect(t).not.toContain(banned);
  });

  it("el vehículo solo ofrece uso exclusivo o mixto y cita el art. 22.4 del Reglamento del IRPF y el art. 95 de la Ley del IVA", () => {
    const t = JSON.stringify([AMORT_SECTIONS, AMORT_FAQ]);
    expect(t).toContain("art. 22.4 del Reglamento del IRPF");
    expect(t).toContain("art. 95.tres.2.ª de la Ley del IVA");
    expect(t).toContain("50 %");
    expect(AMORT_FIELDS.some((f) => f.name === "vehicleUse")).toBe(false);
  });

  it("la tabla de coeficientes sale del motor", () => {
    const table = AMORT_SECTIONS.find((s) => s.table)!.table!;
    const row = table.rows.find((r) => r[0].startsWith("Ordenadores"))!;
    expect(row[1]).toBe("26 % (hasta 10 años)");
    expect(row[2]).toBe("25 % (hasta 8 años)");
  });
});
