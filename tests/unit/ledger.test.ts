import { describe, expect, it } from "vitest";
import { ENGINE_VERSION, buildLedger, calculateModelo303, calculateModelo303FromInvoices, Modelo303InputSchema, ledgerQuarterOf, type LedgerEntryInput } from "./engine-under-test";

let n = 0;
const e = (date: string, direction: "issued" | "received", base: number, extra: Partial<LedgerEntryInput> = {}): LedgerEntryInput => {
  const vat = Math.round(base * 0.21);
  return { id: `e${String(n++).padStart(3, "0")}`, direction, date, baseCents: base, vatCents: vat, withholdingCents: 0, totalCents: base + vat, deductiblePercent: direction === "received" ? 100 : 0, ...extra };
};

describe("buildLedger (libros registro por trimestre)", () => {
  it("la versión del motor refleja la nueva función", () => {
    expect(ENGINE_VERSION).toBe("0.16.0");
  });

  it("asigna el trimestre natural por fecha, incluidos los límites", () => {
    expect(["2026-01-01", "2026-03-31", "2026-04-01", "2026-06-30", "2026-07-01", "2026-09-30", "2026-10-01", "2026-12-31"].map(ledgerQuarterOf)).toEqual([1, 1, 2, 2, 3, 3, 4, 4]);
  });

  it("suma base, IVA, retención y total por trimestre y en el ejercicio", () => {
    const r = buildLedger({
      year: 2026,
      entries: [
        e("2026-01-15", "issued", 100_000, { withholdingCents: 15_000, totalCents: 106_000 }),
        e("2026-03-31", "issued", 50_000),
        e("2026-04-02", "issued", 20_000),
        e("2026-02-01", "received", 10_000),
      ],
    });
    expect(r.issued.quarters[1]).toMatchObject({ count: 2, baseCents: 150_000, vatCents: 31_500, withholdingCents: 15_000, totalCents: 106_000 + 60_500 });
    expect(r.issued.quarters[2]).toMatchObject({ count: 1, baseCents: 20_000 });
    expect(r.issued.quarters[3].count).toBe(0);
    expect(r.issued.year).toMatchObject({ count: 3, baseCents: 170_000 });
    expect(r.received.quarters[1]).toMatchObject({ count: 1, baseCents: 10_000, deductibleBaseCents: 10_000, deductibleVatCents: 2_100 });
    expect(r.issued.year.deductibleBaseCents).toBe(0); // en los emitidos no hay parte deducible
  });

  it("el uso mixto deduce su porcentaje, redondeado a céntimos half-up", () => {
    const r = buildLedger({
      year: 2026,
      entries: [e("2026-05-05", "received", 1_001, { vatCents: 210, deductiblePercent: 50 }), e("2026-05-06", "received", 999, { vatCents: 0, deductiblePercent: 0 })],
    });
    expect(r.received.quarters[2].deductibleBaseCents).toBe(501); // 500,5 → 501
    expect(r.received.quarters[2].deductibleVatCents).toBe(105);
    expect(r.received.quarters[2].baseCents).toBe(2_000);
  });

  it("el redondeo half-up es simétrico en abonos: -5,005 € de parte deducible → -5,01 €", () => {
    const r = buildLedger({ year: 2026, entries: [e("2026-05-05", "received", -1_001, { vatCents: -210, deductiblePercent: 50 })] });
    expect(r.received.quarters[2].deductibleBaseCents).toBe(-501); // -500,5 → -501 (se aleja de cero, como +500,5 → +501)
    expect(r.received.quarters[2].deductibleVatCents).toBe(-105);
  });

  it("desglosa cada trimestre por tipo de IVA con las cuotas registradas, del tipo más alto al más bajo", () => {
    const r = buildLedger({
      year: 2026,
      entries: [
        e("2026-01-10", "issued", 1_235, { vatRate: 21, vatCents: 259 }),
        e("2026-01-11", "issued", 1_235, { vatRate: 21, vatCents: 259 }),
        e("2026-01-12", "issued", 1_000, { vatRate: 10, vatCents: 100 }),
        e("2026-01-13", "issued", 500, { vatRate: 0, vatCents: 0 }),
      ],
    });
    expect(r.issued.byRate[1].map((g) => [g.rate, g.baseCents, g.vatCents])).toEqual([[21, 2_470, 518], [10, 1_000, 100], [0, 500, 0]]);
    expect(r.issued.byRate[2]).toEqual([]);
    // la suma del desglose es el total del trimestre
    expect(r.issued.byRate[1].reduce((a, g) => a + g.vatCents, 0)).toBe(r.issued.quarters[1].vatCents);
  });

  it("devuelve la versión del motor y la fuente del formato (como el resto de cálculos)", () => {
    const r = buildLedger({ year: 2026, entries: [] });
    expect(r.engineVersion).toBe(ENGINE_VERSION);
    expect(r.sources.map((x) => x.id)).toEqual(["AEAT_LIBROS"]);
  });

  it("el tope por asiento es el de las líneas del 303 (10^10 céntimos)", () => {
    expect(() => buildLedger({ year: 2026, entries: [e("2026-02-01", "issued", 1e10, { vatCents: 0, totalCents: 1e10 })] })).not.toThrow();
    expect(() => buildLedger({ year: 2026, entries: [e("2026-02-01", "issued", 1e10 + 1, { vatCents: 0, totalCents: 0 })] })).toThrow();
  });

  it("un abono resta de los totales y mantiene el signo", () => {
    const r = buildLedger({ year: 2026, entries: [e("2026-02-01", "issued", 10_000), e("2026-02-10", "issued", -4_000, { vatCents: -840, totalCents: -4_840 })] });
    expect(r.issued.quarters[1]).toMatchObject({ baseCents: 6_000, vatCents: 1_260, totalCents: 7_260 });
  });

  it("con trimestre: filas solo de ese trimestre, totales completos y selección = trimestre", () => {
    const r = buildLedger({ year: 2026, quarter: 2, entries: [e("2026-01-10", "issued", 100), e("2026-05-10", "issued", 200), e("2026-05-11", "issued", 300)] });
    expect(r.quarter).toBe(2);
    expect(r.issued.rows.map((x) => x.baseCents)).toEqual([200, 300]);
    expect(r.issued.selection.baseCents).toBe(500);
    expect(r.issued.quarters[1].baseCents).toBe(100);
    expect(r.issued.year.baseCents).toBe(600);
  });

  it("sin trimestre la selección es el ejercicio completo", () => {
    const r = buildLedger({ year: 2026, entries: [e("2026-01-10", "issued", 100), e("2026-11-10", "issued", 200)] });
    expect(r.quarter).toBeNull();
    expect(r.issued.rows).toHaveLength(2);
    expect(r.issued.selection.baseCents).toBe(300);
  });

  it("ordena por fecha y luego por id, con independencia del orden de entrada", () => {
    const a = e("2026-03-01", "issued", 1, { id: "b" });
    const b = e("2026-03-01", "issued", 2, { id: "a" });
    const c = e("2026-01-05", "issued", 3, { id: "z" });
    expect(buildLedger({ year: 2026, entries: [a, b, c] }).issued.rows.map((x) => x.id)).toEqual(["z", "a", "b"]);
    expect(buildLedger({ year: 2026, entries: [c, b, a] }).issued.rows.map((x) => x.id)).toEqual(["z", "a", "b"]);
  });

  it("ignora y cuenta los asientos de otro ejercicio", () => {
    const r = buildLedger({ year: 2026, entries: [e("2025-12-31", "issued", 100), e("2026-01-01", "issued", 100), e("2027-01-01", "received", 100)] });
    expect(r.ignoredOutOfYear).toBe(2);
    expect(r.issued.year.count).toBe(1);
    expect(r.received.year.count).toBe(0);
  });

  it("libros vacíos: todo a cero", () => {
    const r = buildLedger({ year: 2026, entries: [] });
    for (const q of [1, 2, 3, 4] as const) expect(r.issued.quarters[q]).toMatchObject({ count: 0, baseCents: 0, totalCents: 0 });
    expect(r.received.rows).toEqual([]);
  });

  it("es determinista y no modifica la entrada", () => {
    const entries = [e("2026-02-01", "issued", 100), e("2026-01-01", "issued", 50)];
    const copy = JSON.parse(JSON.stringify(entries));
    expect(buildLedger({ year: 2026, entries })).toEqual(buildLedger({ year: 2026, entries }));
    expect(entries).toEqual(copy);
  });

  it("rechaza entradas no válidas: fecha, céntimos no enteros y porcentaje fuera de rango", () => {
    expect(() => buildLedger({ year: 2026, entries: [e("2026-13-01", "issued", 1)] })).toThrow();
    expect(() => buildLedger({ year: 2026, entries: [e("2026-1-1", "issued", 1)] })).toThrow();
    expect(() => buildLedger({ year: 2026, entries: [e("2026-02-01", "issued", 1.5)] })).toThrow();
    expect(() => buildLedger({ year: 2026, entries: [e("2026-02-01", "received", 100, { deductiblePercent: 101 })] })).toThrow();
    expect(() => buildLedger({ year: 1999, entries: [] })).toThrow();
    expect(() => buildLedger({ year: 2026, quarter: 5 as 1, entries: [] })).toThrow();
  });
});
describe("303 del panel con cuotas registradas (entrada interna)", () => {
  const base = { fiscalYear: 2026 as const, quarter: 1 as const };
  it("la entrada pública no cambia: sin cuotas, tipo × suma de bases; una cuota enviada se ignora", () => {
    const lines = [12.35, 12.35, 12.35].map((b) => ({ base: b, rate: 21 as const }));
    expect(calculateModelo303({ ...base, sales: lines }).result.totalOutputVat).toBe(7.78);
    const withQuota = lines.map((l) => ({ ...l, quota: 2.59 }));
    expect(calculateModelo303({ ...base, sales: withQuota as never }).result.totalOutputVat).toBe(7.78);
    expect("quota" in Modelo303InputSchema.shape.sales.unwrap().element.shape).toBe(false);
  });
  it("la entrada interna suma las cuotas registradas tal cual", () => {
    const r = calculateModelo303FromInvoices({ ...base, sales: [{ base: 37.05, rate: 21, quota: 7.77 }] });
    expect(r.result.totalOutputVat).toBe(7.77);
    expect(r.assumptions.some((a) => a.includes("registradas"))).toBe(true);
  });
  it("rechaza una línea al 0 % con cuota distinta de cero (no se esconde un dato inconsistente)", () => {
    expect(() => calculateModelo303FromInvoices({ ...base, sales: [{ base: 100, rate: 0, quota: 5 }] })).toThrow();
    expect(() => calculateModelo303FromInvoices({ ...base, purchases: [{ base: 100, rate: 0, quota: 0.01 }] })).toThrow();
    expect(() => calculateModelo303FromInvoices({ ...base, sales: [{ base: 100, rate: 0, quota: 0 }] })).not.toThrow();
  });
  it("acepta sumas grandes de un periodo (más de 100 M€ en una línea) sin romper", () => {
    expect(() => calculateModelo303FromInvoices({ ...base, sales: [{ base: 5e8, rate: 21, quota: 1.05e8 }] })).not.toThrow();
  });
});
