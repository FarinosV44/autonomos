import { buildLedger } from "@cuadra/tax-engine";
import { describe, expect, it } from "vitest";
import { GASTOS_HEADERS, INGRESOS_HEADERS, gastosCsv, ingresosCsv, invoiceType, type LedgerInvoice } from "@/lib/ledger-csv";
import { toLedgerEntry } from "@/lib/ledger-entry";
import { parseLedgerQuery } from "@/server/ledger";

let n = 0;
const inv = (over: Partial<LedgerInvoice> = {}): LedgerInvoice => ({
  id: `i${String(n++).padStart(2, "0")}`,
  direction: "issued",
  series: "A",
  number: "7",
  issue_date: "2026-02-10",
  counterparty_name: "Cliente SL",
  counterparty_tax_id: "B12345674",
  concept: "Consultoría",
  base_cents: 100_000,
  vat_rate: 21,
  vat_cents: 21_000,
  withholding_rate: 15,
  withholding_cents: 15_000,
  total_cents: 106_000,
  category: null,
  deductibility: "not_applicable",
  deductible_share: null,
  is_rectifying: false,
  ...over,
});
const ledgerOf = (invoices: LedgerInvoice[], quarter?: 1 | 2 | 3 | 4) =>
  buildLedger({
    year: 2026,
    quarter,
    entries: invoices.map(toLedgerEntry),
  });

describe("CSV del libro de ingresos", () => {
  it("usa los nombres de columna del diseño de la AEAT y los importes en formato español", () => {
    const invoices = [inv()];
    const [header, row] = ingresosCsv(2026, ledgerOf(invoices).issued, invoices).replace("﻿", "").split("\r\n");
    expect(header.split(";")).toEqual([...INGRESOS_HEADERS]);
    expect(header).toContain("Cuota IVA Repercutida");
    expect(header).toContain("Importe Retenido del IRPF");
    expect(row).toBe("2026;1T;F1;1000,00;10/02/2026;A;7;B12345674;Cliente SL;1060,00;1000,00;21,00;210,00;15,00;150,00;Consultoría");
  });

  it("neutraliza fórmulas en los campos de texto que escribe el cliente", () => {
    const invoices = [inv({ counterparty_name: '=HYPERLINK("http://evil")', concept: "@SUM(1)", number: "-1" })];
    const csv = ingresosCsv(2026, ledgerOf(invoices).issued, invoices);
    expect(csv).toContain("'=HYPERLINK");
    expect(csv).toContain(";'@SUM(1)");
    expect(csv).toContain(";'-1;");
    expect(csv).not.toMatch(/;=|;@|;\+/);
  });

  it("el abono conserva sus importes negativos sin prefijar", () => {
    const invoices = [inv({ base_cents: -5_000, vat_cents: -1_050, withholding_cents: 0, withholding_rate: 0, total_cents: -6_050 })];
    const row = ingresosCsv(2026, ledgerOf(invoices).issued, invoices).split("\r\n")[1];
    expect(row).toContain(";-50,00;");
    expect(row).toContain(";-60,50;");
    expect(row).toContain(";;;"); // sin retención
  });

  it("solo vuelca el trimestre pedido; libro vacío = solo cabecera", () => {
    const invoices = [inv({ issue_date: "2026-01-10" }), inv({ issue_date: "2026-05-10" })];
    expect(ingresosCsv(2026, ledgerOf(invoices, 2).issued, invoices).trim().split("\r\n")).toHaveLength(2);
    expect(ingresosCsv(2026, ledgerOf([]).issued, []).trim().split("\r\n")).toHaveLength(1);
  });

  it("sin NIF de cliente: F2; rectificativa: R4", () => {
    expect(invoiceType(inv({ counterparty_tax_id: null }))).toBe("F2");
    expect(invoiceType(inv({ is_rectifying: true }))).toBe("R4");
  });
});

describe("CSV del libro de gastos", () => {
  const g = (o: Partial<LedgerInvoice> = {}) =>
    inv({ direction: "received", series: null, number: "F-9", counterparty_name: "Proveedor SA", counterparty_tax_id: "A58818501", base_cents: 10_000, vat_cents: 2_100, total_cents: 12_100, withholding_rate: 0, withholding_cents: 0, deductibility: "deductible", ...o });

  it("columnas oficiales, gasto y cuota deducibles según la deducibilidad", () => {
    const invoices = [g(), g({ deductibility: "partial", deductible_share: 50 }), g({ deductibility: "pending_review" }), g({ deductibility: "not_deductible" })];
    const lines = gastosCsv(2026, ledgerOf(invoices).received, invoices).replace("﻿", "").trim().split("\r\n");
    expect(lines[0].split(";")).toEqual([...GASTOS_HEADERS]);
    const col = (l: string, h: (typeof GASTOS_HEADERS)[number]) => l.split(";")[GASTOS_HEADERS.indexOf(h)];
    expect(lines.slice(1).map((l) => col(l, "Gasto Deducible"))).toEqual(["100,00", "50,00", "0,00", "0,00"]);
    expect(lines.slice(1).map((l) => col(l, "Cuota Deducible"))).toEqual(["21,00", "10,50", "0,00", "0,00"]);
    expect(col(lines[1], "Serie-Número")).toBe("F-9");
  });

  it("la factura de un bien amortizable figura con gasto deducible 0 y la etiqueta de amortización (el IVA se deduce igual)", () => {
    const invoices = [g({ base_cents: 150_000, vat_cents: 31_500, total_cents: 181_500 })];
    const entries = invoices.map((i) => ({ ...toLedgerEntry(i), deductiblePercent: 0 }));
    const book = buildLedger({ year: 2026, entries }).received;
    const lines = gastosCsv(2026, book, invoices, new Set([invoices[0].id])).replace("﻿", "").trim().split("\r\n");
    const col = (l: string, h: (typeof GASTOS_HEADERS)[number]) => l.split(";")[GASTOS_HEADERS.indexOf(h)];
    expect(col(lines[1], "Gasto Deducible")).toBe("0,00");
    expect(col(lines[1], "Cuota Deducible")).toBe("315,00");
    expect(lines[1]).toContain("Bien amortizable");
  });

  it("neutraliza fórmulas también en gastos (proveedor, categoría)", () => {
    const invoices = [g({ counterparty_name: "+cmd", category: "=1+1" })];
    const csv = gastosCsv(2026, ledgerOf(invoices).received, invoices);
    expect(csv).toContain(";'+cmd;");
    expect(csv).toContain(";'=1+1;");
  });
});

describe("parámetros de consulta de los libros", () => {
  it("por defecto: ejercicio dado y todo el año", () => {
    expect(parseLedgerQuery(null, null, 2026)).toEqual({ year: 2026, quarter: null });
    expect(parseLedgerQuery("", "all", 2026)).toEqual({ year: 2026, quarter: null });
  });
  it("acepta ejercicio y trimestre válidos", () => {
    expect(parseLedgerQuery("2025", "3", 2026)).toEqual({ year: 2025, quarter: 3 });
  });
  it("rechaza todo lo demás", () => {
    for (const [y, q] of [["20x6", null], ["1999", null], ["2101", null], ["2026", "0"], ["2026", "5"], ["2026", "1; DROP"], ["2026", "01"], ["-2026", null]] as const) {
      expect(parseLedgerQuery(y, q, 2026), `${y} ${q}`).toBeNull();
    }
  });
});
