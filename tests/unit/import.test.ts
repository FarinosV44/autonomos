import { buildLedger } from "@cuadra/tax-engine";
import { describe, expect, it } from "vitest";
import { gastosCsv, ingresosCsv, type LedgerInvoice } from "@/lib/ledger-csv";
import { toLedgerEntry } from "@/lib/ledger-entry";
import { analyseImport, dateRange, importCounts, invoiceKey, markDuplicates } from "@/lib/import";
import { decodeCsvBytes, IMPORT_LIMITS, neutraliseFormula, parseCsv } from "@/lib/import/csv-parse";
import { detectMapping, getPreset, IMPORT_PRESETS, normaliseHeader } from "@/lib/import/presets";
import { parseAmountCents, parseImportDate } from "@/lib/import/rows";
import { buildInvoiceRow } from "@/lib/invoice-row";

const run = (text: string, extra: Partial<Parameters<typeof analyseImport>[0]> = {}) => analyseImport({ text, preset: "generic", direction: "issued", ...extra });
const okRun = (text: string, extra: Partial<Parameters<typeof analyseImport>[0]> = {}) => {
  const a = run(text, extra);
  if (!a.ok) throw new Error(a.error);
  return a;
};

describe("importador: lector CSV", () => {
  it("detecta el separador y respeta comillas con separadores, comillas dobles y saltos de línea", () => {
    const p = parseCsv('Fecha;Concepto;Total\r\n01/02/2026;"Diseño; logo ""v2""\nsegunda línea";"1.210,00"\r\n');
    expect(p.ok && p.delimiter).toBe(";");
    expect(p.ok && p.rows).toEqual([["01/02/2026", 'Diseño; logo "v2"\nsegunda línea', "1.210,00"]]);
    const c = parseCsv("a,b\n1,2\n");
    expect(c.ok && c.delimiter).toBe(",");
    const t = parseCsv("a\tb\n1\t2");
    expect(t.ok && t.delimiter).toBe("\t");
  });

  it("ignora el BOM y las líneas en blanco, y acepta CR solo", () => {
    const p = parseCsv("﻿a;b\r\r1;2\r\n\r\n3;4");
    expect(p.ok && p.headers).toEqual(["a", "b"]);
    expect(p.ok && p.rows).toEqual([["1", "2"], ["3", "4"]]);
  });

  it("rechaza vacío, solo cabecera, comillas sin cerrar, binario, celdas enormes y demasiadas filas", () => {
    expect(parseCsv("   ").ok).toBe(false);
    expect(parseCsv("a;b\n").ok).toBe(false);
    expect(parseCsv('a;b\n"1;2').ok).toBe(false);
    expect(parseCsv("a;b\n1\0;2").ok).toBe(false);
    expect(parseCsv(`a;b\n${"x".repeat(IMPORT_LIMITS.maxCell + 1)};2`).ok).toBe(false);
    const many = "a;b\n" + Array.from({ length: IMPORT_LIMITS.maxRows + 1 }, () => "1;2").join("\n");
    const r = parseCsv(many);
    expect(r.ok).toBe(false);
    expect(parseCsv("a;b\n" + Array.from({ length: IMPORT_LIMITS.maxRows }, () => "1;2").join("\n")).ok).toBe(true);
    expect(parseCsv(Array.from({ length: IMPORT_LIMITS.maxColumns + 1 }, (_, i) => `c${i}`).join(";") + "\n1").ok).toBe(false);
  });

  it("decodifica Windows-1252 cuando no es UTF-8 válido", () => {
    const bytes = new Uint8Array([0x44, 0x65, 0x73, 0x63, 0x72, 0x69, 0x70, 0x63, 0x69, 0xf3, 0x6e]); // «Descripción» en Windows-1252
    expect(decodeCsvBytes(bytes.buffer)).toBe("Descripción");
    expect(decodeCsvBytes(new TextEncoder().encode("Descripción").buffer as ArrayBuffer)).toBe("Descripción");
  });
});

describe("importador: fechas e importes", () => {
  it("fechas en los formatos habituales y rechazo de las imposibles", () => {
    expect(parseImportDate("2026-02-03")).toBe("2026-02-03");
    expect(parseImportDate("03/02/2026")).toBe("2026-02-03");
    expect(parseImportDate("3-2-2026")).toBe("2026-02-03");
    expect(parseImportDate("03.02.2026")).toBe("2026-02-03");
    expect(parseImportDate("2026/02/03 10:15:00")).toBe("2026-02-03");
    expect(parseImportDate("31/02/2026")).toBeNull();
    expect(parseImportDate("03/02/26")).toBeNull();
    expect(parseImportDate("1/1/1999")).toBeNull();
    expect(parseImportDate("hoy")).toBeNull();
  });

  it("importes en formato español e inglés, con abonos negativos, y rechazo de lo ambiguo", () => {
    expect(parseAmountCents("1.234,56")).toEqual({ cents: 123456 });
    expect(parseAmountCents("1234.56")).toEqual({ cents: 123456 });
    expect(parseAmountCents("-50,00 €")).toEqual({ cents: -5000 });
    expect(parseAmountCents("12.345")).toEqual({ cents: 1234500 }); // punto de miles
    expect(parseAmountCents("10,005")).toHaveProperty("error");
    expect(parseAmountCents("abc")).toHaveProperty("error");
    expect(parseAmountCents("99999999999")).toHaveProperty("error");
  });
});

describe("importador: plantillas y mapeo", () => {
  it("normaliza cabeceras sin tildes ni signos", () => {
    expect(normaliseHeader("  Fecha Expedición ")).toBe("fecha expedicion");
    expect(normaliseHeader("Concepto (no AEAT)")).toBe("concepto no aeat");
    expect(normaliseHeader("% IVA")).toBe("% iva");
    expect(normaliseHeader("Nº Factura")).toBe("n factura");
  });

  it("todas las plantillas existen, son únicas y las no contrastadas lo declaran", () => {
    expect(new Set(IMPORT_PRESETS.map((p) => p.id)).size).toBe(IMPORT_PRESETS.length);
    for (const id of ["quipu", "holded", "cuentica", "billin"]) {
      const p = getPreset(id)!;
      expect(p.verified).toBe(false);
      expect(p.note).toContain("No hemos podido contrastar");
    }
    expect(getPreset("aeat")!.verified).toBe(true);
  });

  it("una columna no alimenta dos campos", () => {
    const m = detectMapping(["Fecha", "IVA", "Base"], getPreset("generic")!);
    const used = Object.values(m).filter((v) => v !== null);
    expect(new Set(used).size).toBe(used.length);
  });

  // Cabeceras HIPOTÉTICAS (habituales en el sector, no contrastadas con una exportación real): comprueban que cada plantilla lee lo que dice leer.
  const SAMPLES: Record<string, { header: string; row: string }> = {
    holded: { header: "Num;Fecha;Contacto;NIF;Descripción;Subtotal;IVA;Retención;Total", row: "F-001;15/03/2026;Cliente SL;B12345678;Diseño web;1000,00;210,00;150,00;1060,00" },
    cuentica: { header: "Fecha de emisión;Número;Cliente/Proveedor;NIF;Base imponible;Tipo de IVA;IRPF %;Total", row: "2026-03-15;2026-001;Cliente SL;B12345678;1000,00;21;15;1060,00" },
    billin: { header: "Nº Factura;Fecha;Cliente;CIF;Concepto;Base imponible;IVA;IRPF;Total", row: "A-12;15-03-2026;Cliente SL;B12345678;Diseño web;1000;210;150;1060" },
    generic: { header: "Fecha;Número;Cliente;NIF;Concepto;Base;% IVA;% IRPF;Total", row: "15/03/2026;1;Cliente SL;B12345678;Diseño web;1.000,00;21;15;1.060,00" },
  };
  for (const [id, s] of Object.entries(SAMPLES)) {
    it(`plantilla ${id}: importa una factura emitida con IVA y retención`, () => {
      const a = okRun(`${s.header}\n${s.row}`, { preset: id });
      expect(a.results).toHaveLength(1);
      const r = a.results[0];
      expect(r.errors).toEqual([]);
      expect(r.status).toBe("ok");
      expect(r.invoice).toMatchObject({ direction: "issued", issue_date: "2026-03-15", base_cents: 100000, vat_rate: 21, withholding_rate: 15, counterparty_name: "Cliente SL", counterparty_tax_id: "B12345678", deductibility: "not_applicable" });
      expect(r.preview.totalCents).toBe(106000); // 1.000 + 210 - 150
      expect(r.warnings).toEqual([]);
    });
  }
});

describe("importador: formato AEAT de los libros (ida y vuelta con nuestra exportación)", () => {
  const inv = (over: Partial<LedgerInvoice>): LedgerInvoice => ({
    id: "x", direction: "issued", series: null, number: "F-1", issue_date: "2026-02-10", counterparty_name: "Cliente, S.L.", counterparty_tax_id: "B12345678", concept: "Servicios", base_cents: 100000, vat_rate: 21, vat_cents: 21000,
    withholding_rate: 15, withholding_cents: 15000, total_cents: 106000, category: null, deductibility: "not_applicable", deductible_share: null, is_rectifying: false, ...over,
  });
  const book = (direction: "issued" | "received", invoices: LedgerInvoice[]) => {
    const ledger = buildLedger({ year: 2026, entries: invoices.map((i) => toLedgerEntry({ ...i, id: i.id })) });
    return direction === "issued" ? ingresosCsv(2026, ledger.issued, invoices) : gastosCsv(2026, ledger.received, invoices);
  };

  it("el libro de ingresos exportado se importa tal cual (sentido detectado)", () => {
    const csv = book("issued", [inv({ id: "a" }), inv({ id: "b", number: "F-2", base_cents: 5000, vat_cents: 1050, withholding_rate: 0, withholding_cents: 0, total_cents: 6050 })]);
    const a = okRun(csv, { preset: "aeat", direction: "auto" });
    expect(a.direction).toBe("issued");
    expect(a.results.map((r) => r.status)).toEqual(["ok", "ok"]);
    expect(a.results[0].invoice).toMatchObject({ number: "F-1", base_cents: 100000, vat_rate: 21, withholding_rate: 15, counterparty_name: "Cliente, S.L." });
    expect(a.results[0].preview.totalCents).toBe(106000);
    expect(a.results[1].preview.totalCents).toBe(6050);
    expect(a.results.every((r) => r.warnings.length === 0)).toBe(true);
  });

  it("el libro de gastos exportado se importa como gastos pendientes de revisar", () => {
    const csv = book("received", [inv({ id: "g", direction: "received", number: "P-9", counterparty_name: "Proveedor", withholding_rate: 0, withholding_cents: 0, total_cents: 121000, deductibility: "deductible", category: "Suministros" })]);
    const a = okRun(csv, { preset: "aeat", direction: "auto" });
    expect(a.direction).toBe("received");
    expect(a.results[0].invoice).toMatchObject({ direction: "received", number: "P-9", category: "Suministros", deductibility: "pending_review", withholding_rate: 0 });
  });

  it("al reimportar lo que ya está registrado todo se detecta como duplicado", () => {
    const invoices = [inv({ id: "a" })];
    const a = okRun(book("issued", invoices), { preset: "aeat", direction: "auto" });
    const existing = new Set(invoices.map((i) => invoiceKey({ ...i, base_cents: i.base_cents })));
    markDuplicates(a.results, existing);
    expect(a.results[0].status).toBe("duplicate");
    expect(importCounts(a.results)).toMatchObject({ ok: 0, duplicates: 1 });
  });

  it("sin pista de sentido, 'auto' pide indicarlo", () => {
    const a = run("Fecha;Base;% IVA\n01/01/2026;10;21", { direction: "auto" });
    expect(a.ok).toBe(false);
  });
});

describe("importador: filas mal formadas", () => {
  const H = "Fecha;Número;Cliente;Base;% IVA";
  const one = (row: string, header = H) => okRun(`${header}\n${row}`).results[0];

  it("fecha inválida, importe inválido y tipo de IVA no válido: errores por fila con su motivo", () => {
    expect(one("31/02/2026;1;A;100;21").errors.join(" ")).toContain("fecha");
    expect(one("01/02/2026;1;A;cien;21").errors.join(" ")).toContain("no es un importe válido");
    expect(one("01/02/2026;1;A;100;5").errors.join(" ")).toContain("Tipo de IVA no válido");
    expect(one("01/02/2026;1;A;100;0,21").errors.join(" ")).toContain("ambiguo");
    expect(one("01/02/2026;1;A;100;").errors.join(" ")).toContain("Falta el tipo de IVA");
    expect(one(";1;A;100;21").errors.join(" ")).toContain("Falta la fecha");
    for (const r of [one("31/02/2026;1;A;100;21"), one("01/02/2026;1;A;100;5")]) {
      expect(r.status).toBe("error");
      expect(r.invoice).toBeNull();
    }
  });

  it("filas con más columnas que la cabecera y textos demasiado largos", () => {
    expect(one("01/02/2026;1;A;100;21;sobrante").errors.join(" ")).toContain("más columnas");
    expect(one(`01/02/2026;${"9".repeat(61)};A;100;21`).errors.join(" ")).toContain("60 caracteres");
    expect(one(`01/02/2026;1;${"n".repeat(201)};100;21`).errors.join(" ")).toContain("200 caracteres");
  });

  it("una fila mala no impide importar las buenas", () => {
    const a = okRun(`${H}\n01/02/2026;1;A;100;21\n99/99/2026;2;B;100;21\n03/02/2026;3;C;50;10`);
    expect(a.results.map((r) => r.status)).toEqual(["ok", "error", "ok"]);
    expect(a.results.map((r) => r.line)).toEqual([2, 3, 4]);
    expect(importCounts(a.results)).toMatchObject({ rows: 3, ok: 2, errors: 1 });
  });

  it("falta una columna imprescindible: error general", () => {
    expect(run("Cliente;Base\nA;100").ok).toBe(false);
    expect(run("Fecha;Cliente\n01/01/2026;A").ok).toBe(false);
  });

  it("abonos (importes negativos) y los tres tipos reducidos", () => {
    const r = one("01/02/2026;AB-1;A;-100,00;21");
    expect(r.invoice).toMatchObject({ base_cents: -10000, vat_rate: 21 });
    expect(r.preview.totalCents).toBe(-12100);
    expect(one("01/02/2026;1;A;100;10").preview.totalCents).toBe(11000);
    expect(one("01/02/2026;1;A;100;4").preview.totalCents).toBe(10400);
    expect(one("01/02/2026;1;A;100;0").preview.totalCents).toBe(10000);
  });

  it("deduce el tipo de IVA a partir de la cuota y la base a partir del total, avisando", () => {
    const a = one("01/02/2026;1;A;100;", "Fecha;Número;Cliente;Base;IVA");
    expect(a.status).toBe("error"); // sin tipo ni cuota no se adivina
    expect(a.errors.join(" ")).toContain("Falta el tipo de IVA");
    const b = okRun("Fecha;Número;Cliente;Base;Cuota IVA\n01/02/2026;1;A;100,00;21,00").results[0];
    expect(b.invoice?.vat_rate).toBe(21);
    const c = okRun("Fecha;Número;Cliente;Total;% IVA\n01/02/2026;1;A;121,00;21").results[0];
    expect(c.invoice?.base_cents).toBe(10000);
    expect(c.warnings.join(" ")).toContain("calculado a partir del total");
  });

  it("avisa si el total del archivo no coincide con el calculado, y guarda el calculado", () => {
    const r = okRun("Fecha;Número;Cliente;Base;% IVA;Total\n01/02/2026;1;A;100;21;130").results[0];
    expect(r.status).toBe("ok");
    expect(r.preview.totalCents).toBe(12100);
    expect(r.warnings.join(" ")).toContain("no coincide");
  });

  it("en un gasto la retención del archivo se ignora con aviso", () => {
    const r = okRun("Fecha;Número;Proveedor;Base;% IVA;% IRPF\n01/02/2026;1;A;100;21;15", { direction: "received" }).results[0];
    expect(r.invoice?.withholding_rate).toBe(0);
    expect(r.warnings.join(" ")).toContain("retención");
  });

  it("un ejercicio sin cálculo se importa con aviso", () => {
    expect(one("01/02/2030;1;A;100;21").warnings.join(" ")).toContain("aún no se calcula");
  });
});

describe("importador: inyección de fórmulas", () => {
  it("neutraliza = + - @ tabulador y retorno al inicio de los textos", () => {
    for (const v of ["=1+1", "+34600000000", "-2+3", "@SUM(A1)", "\tx", "\rx"]) expect(neutraliseFormula(v)).toEqual({ value: `'${v}`, changed: true });
    expect(neutraliseFormula("Normal")).toEqual({ value: "Normal", changed: false });
  });

  it("los textos importados que parecen fórmulas se guardan como texto y se avisa", () => {
    const a = okRun('Fecha;Número;Cliente;NIF;Concepto;Categoría;Base;% IVA\n01/02/2026;=1+1;"=HYPERLINK(""http://malo"")";@x;+cmd|calc;-1;100;21');
    const r = a.results[0];
    expect(r.status).toBe("ok");
    expect(r.invoice?.number).toBe("'=1+1");
    expect(r.invoice?.counterparty_name).toBe(`'=HYPERLINK("http://malo")`);
    expect(r.invoice?.concept).toBe("'+cmd|calc");
    expect(r.invoice?.category).toBe("'-1");
    expect(r.warnings.length).toBeGreaterThanOrEqual(4);
    for (const v of [r.invoice?.number, r.invoice?.counterparty_name, r.invoice?.concept, r.invoice?.category]) expect(v).toMatch(/^'/);
  });

  it("los importes negativos legítimos no se tocan", () => {
    expect(okRun("Fecha;Cliente;Base;% IVA\n01/02/2026;A;-100,00;21").results[0].invoice?.base_cents).toBe(-10000);
  });
});

describe("importador: duplicados", () => {
  const csv = "Fecha;Número;NIF;Cliente;Base;% IVA\n01/02/2026;F-1;B1;A;100;21\n01/02/2026;f-1;b1;A;100;21\n01/02/2026;F-2;B1;A;100;21\n05/02/2026;;;Ticket;10;21\n05/02/2026;;;ticket;10;21";

  it("detecta repeticiones dentro del archivo (sin distinguir mayúsculas) y deja pasar la primera", () => {
    const a = okRun(csv);
    markDuplicates(a.results, new Set());
    expect(a.results.map((r) => r.status)).toEqual(["ok", "duplicate", "ok", "ok", "duplicate"]);
    expect(a.results[1].duplicateOf).toBe("la fila 2 de este archivo");
    expect(importCounts(a.results)).toMatchObject({ ok: 3, duplicates: 2 });
  });

  it("detecta lo que ya está registrado con la misma clave que el índice único de la base de datos", () => {
    const a = okRun(csv);
    const row = buildInvoiceRow("u", a.results[0].invoice!);
    markDuplicates(a.results, new Set([invoiceKey({ direction: "issued", issue_date: row.issue_date, number: row.number, counterparty_tax_id: row.counterparty_tax_id, counterparty_name: row.counterparty_name, base_cents: row.base_cents, vat_rate: row.vat_rate })]));
    expect(a.results[0].status).toBe("duplicate");
    expect(a.results[0].duplicateOf).toBe("una factura que ya tienes registrada");
    expect(a.results[2].status).toBe("ok");
  });

  it("la clave distingue sentido, fecha, NIF y número", () => {
    const base = { direction: "issued", issue_date: "2026-01-01", number: "1", counterparty_tax_id: "B1", counterparty_name: "A", base_cents: 1, vat_rate: 21 };
    const k = invoiceKey(base);
    expect(invoiceKey({ ...base, direction: "received" })).not.toBe(k);
    expect(invoiceKey({ ...base, issue_date: "2026-01-02" })).not.toBe(k);
    expect(invoiceKey({ ...base, counterparty_tax_id: "B2" })).not.toBe(k);
    expect(invoiceKey({ ...base, number: "2" })).not.toBe(k);
  });

  it("rango de fechas de lo válido", () => {
    const a = okRun(csv);
    expect(dateRange(a.results)).toEqual({ min: "2026-02-01", max: "2026-02-05" });
    expect(dateRange(okRun("Fecha;Base;% IVA\n99/99/2026;1;21").results)).toBeNull();
  });
});

describe("importador: misma ruta que el alta manual", () => {
  it("lo importado sale con las mismas cifras que buildInvoiceRow (cuota, retención y total)", () => {
    const r = okRun("Fecha;Número;Cliente;Base;% IVA;% IRPF\n01/02/2026;1;A;333,33;21;15").results[0];
    const row = buildInvoiceRow("u", r.invoice!);
    // 33.333 x 21 % = 7.000 (6.999,93 → half-away) ; 33.333 x 15 % = 5.000 (4.999,95)
    expect(row).toMatchObject({ base_cents: 33333, vat_cents: 7000, withholding_cents: 5000, total_cents: 35333, status: "confirmed", deductibility: "not_applicable" });
    expect(row.total_cents).toBe(row.base_cents + row.vat_cents - row.withholding_cents);
  });
});
