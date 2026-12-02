/**
 * Lectores de extractos: Norma 43 (AEB, registros 11, 22, 23, 33 y 88) y CSV de banco. Casos calculados a mano sobre ficheros
 * SINTÉTICOS de tests/fixtures/bank (nunca datos reales). Los cuatro movimientos de los tres ficheros son los mismos.
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { hashMovements } from "@/lib/bank/hash";
import { detectBankDelimiter, detectBankMapping, parseBankAmount, parseBankDate, readBankCsv } from "@/lib/bank/csv";
import { looksLikeNorma43, parseNorma43 } from "@/lib/bank/norma43";
import { decodeCsvBytes } from "@/lib/import/csv-parse";

const fx = (name: string) => fs.readFileSync(path.resolve(import.meta.dirname, "../fixtures/bank", name));
// Git puede normalizar los saltos de línea del fichero: se fijan a CRLF, como los escriben los bancos.
const n43 = fx("extracto-sintetico.n43").toString("latin1").replace(/\r?\n/g, "\r\n");

/** Los cuatro movimientos esperados: fecha valor, importe en céntimos (abono +, cargo −). */
const EXPECTED = [
  { valueDate: "2026-11-03", bookingDate: "2026-11-03", amountCents: 121_000 },
  { valueDate: "2026-11-07", bookingDate: "2026-11-05", amountCents: -1_595 },
  { valueDate: "2026-11-12", bookingDate: "2026-11-10", amountCents: -36_300 },
  { valueDate: "2026-11-20", bookingDate: "2026-11-20", amountCents: 60_500 },
];

describe("Norma 43", () => {
  it("lee el fichero sintético: cuenta, saldos, signos, fechas AAMMDD e importes con 2 decimales implícitos", () => {
    expect(looksLikeNorma43(n43)).toBe(true);
    const r = parseNorma43(n43);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.warnings).toEqual([]);
    expect(r.accounts).toHaveLength(1);
    const a = r.accounts[0];
    expect(a.label).toBe("···· 6789");
    expect(a.key).toBe("99990001" + "0123456789");
    expect([a.periodFrom, a.periodTo]).toEqual(["2026-11-01", "2026-11-30"]);
    // Saldo inicial 5.000,00 (haber): 00000000500000. Final = 5.000,00 + 1.815,00 − 378,95 = 6.436,05.
    expect(a.openingCents).toBe(500_000);
    expect(a.closingCents).toBe(643_605);
    expect(a.movements.map((m) => ({ valueDate: m.valueDate, bookingDate: m.bookingDate, amountCents: m.amountCents }))).toEqual(EXPECTED);
  });

  it("une los registros 23 en el concepto y toma las referencias del 22 (un bloque de ceros no es referencia)", () => {
    const r = parseNorma43(n43);
    if (!r.ok) throw new Error(r.error);
    const m = r.accounts[0].movements;
    expect(m[0].concept).toBe("TRANSFERENCIA DE REFORMAS LOPEZ SL FACTURA F-2026-0012");
    expect(m[0].reference).toBe("REF-A");
    expect(m[1].concept).toBe("COMPRA TARJ. PAPELERIA CENTRAL");
    expect(m[1].reference).toBe("");
    expect(m[2].concept).toBe("RECIBO PROVEEDOR DE SOFTWARE SL B12345674 FRA G-77");
    // Dos registros 23 (01 y 02): se concatenan en orden.
    expect(m[3].concept).toBe("TRANSF. ESTUDIO MARINA PAGO FRA 2026/0007");
  });

  it("tolera CR, LF y líneas sin los espacios finales", () => {
    const lf = n43.replace(/\r\n/g, "\n").split("\n").map((l) => l.trimEnd()).join("\n");
    const r = parseNorma43(lf);
    expect(r.ok && r.accounts[0].movements.map((m) => m.amountCents)).toEqual([121_000, -1_595, -36_300, 60_500]);
  });

  it("avisa, sin rechazarlo, si los totales del 33 o el recuento del 88 no cuadran", () => {
    const bad = n43.replace("0000200000000037895", "0000200000000037896"); // total debe +1 céntimo
    const r = parseNorma43(bad);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.warnings.join(" ")).toContain("final de cuenta (33)");
    const count = n43.replace("999999999999999999000011", "999999999999999999000012");
    const r2 = parseNorma43(count);
    expect(r2.ok && r2.warnings.join(" ")).toContain("final de fichero (88)");
  });

  it("rechaza lo que no es una Norma 43, con la línea del error", () => {
    expect(parseNorma43("Fecha;Importe\n01/01/2026;10,00\n")).toMatchObject({ ok: false });
    expect(looksLikeNorma43("Fecha;Importe\n01/01/2026;10,00\n")).toBe(false);
    // Fecha imposible (30 de febrero) en la línea 2.
    const badDate = n43.split("\r\n");
    badDate[1] = badDate[1].slice(0, 10) + "261130" + badDate[1].slice(16);
    badDate[1] = badDate[1].slice(0, 10) + "260230" + badDate[1].slice(16);
    expect(parseNorma43(badDate.join("\r\n"))).toEqual({ ok: false, error: expect.stringMatching(/^Línea 2: .*fechas?/) });
    // Clave debe/haber distinta de 1 o 2.
    const badSign = n43.split("\r\n");
    badSign[1] = badSign[1].slice(0, 27) + "3" + badSign[1].slice(28);
    expect(parseNorma43(badSign.join("\r\n"))).toEqual({ ok: false, error: expect.stringMatching(/^Línea 2: .*debe\/haber/) });
    // Divisa distinta del euro.
    const usd = n43.split("\r\n");
    usd[0] = usd[0].slice(0, 47) + "840" + usd[0].slice(50);
    expect(parseNorma43(usd.join("\r\n"))).toEqual({ ok: false, error: expect.stringMatching(/euro/) });
    // Falta el 33.
    expect(parseNorma43(n43.split("\r\n").filter((l) => !l.startsWith("33") && !l.startsWith("88")).join("\r\n"))).toMatchObject({ ok: false, error: expect.stringContaining("sin cerrar") });
    // Registro desconocido.
    expect(parseNorma43("55" + "0".repeat(78))).toMatchObject({ ok: false });
  });

  it("ignora los movimientos de importe cero (con aviso) y el registro 24", () => {
    const lines = n43.split("\r\n");
    const zero = "22    0001261115261115020011" + "00000000000000" + "0000000005" + " ".repeat(28);
    lines.splice(1, 0, zero.padEnd(80, " "), ("24" + "01" + "840" + "00000000001000").padEnd(80, " "));
    const r = parseNorma43(lines.join("\r\n"));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.accounts[0].movements).toHaveLength(4);
    expect(r.warnings.join(" ")).toContain("importe cero");
  });

  it("varias cuentas en un mismo fichero salen por separado", () => {
    const lines = n43.split("\r\n").filter((l) => l !== "");
    const body = lines.slice(0, -1); // sin el 88
    const second = body.map((l) => l.replace("0123456789", "0987654321"));
    const total = body.length * 2;
    const file = [...body, ...second, "88" + "9".repeat(18) + String(total).padStart(6, "0")].join("\r\n");
    const r = parseNorma43(file);
    expect(r.ok && r.accounts.map((a) => a.label)).toEqual(["···· 6789", "···· 4321"]);
    expect(r.ok && r.warnings).toEqual([]);
  });
});

describe("importes y fechas de CSV de banco", () => {
  it.each([
    ["1.234,56", 123_456],
    ["-1.234,56", -123_456],
    ["1234,5", 123_450],
    ["12,00-", -1_200],
    ["(12,00)", -1_200],
    ["+7,05", 705],
    ["1234.56", 123_456],
    ["1,234.56", 123_456],
    ["45", 4_500],
    ["-45,00 €", -4_500],
    ["12,30 EUR", 1_230],
  ])("«%s» = %i céntimos", (raw, cents) => {
    expect(parseBankAmount(raw)).toEqual({ cents });
  });

  it.each(["1.234", "1,234", "12,345", "abc", "1,2,3", "--5", "1.234.567"])("«%s» es ambiguo o inválido: error, nunca se adivina", (raw) => {
    expect(parseBankAmount(raw)).toHaveProperty("error");
  });

  it("celda vacía = vacía", () => {
    expect(parseBankAmount("  ")).toEqual({ empty: true });
  });

  it.each([
    ["03/11/2026", "2026-11-03"],
    ["3-1-2026", "2026-01-03"],
    ["03.11.2026", "2026-11-03"],
    ["03/11/26", "2026-11-03"],
    ["2026-11-03", "2026-11-03"],
    ["20261103", "2026-11-03"],
    ["03/11/2026 14:35", "2026-11-03"],
  ])("fecha «%s» → %s (día primero)", (raw, iso) => {
    expect(parseBankDate(raw)).toBe(iso);
  });

  it.each(["31/02/2026", "13/13/2026", "11/03", "hoy", ""])("fecha «%s» no válida", (raw) => {
    expect(parseBankDate(raw)).toBeNull();
  });
});

describe("CSV de banco", () => {
  it("separador automático: «;» con decimales en coma, «,» con comillas y tabulador", () => {
    expect(detectBankDelimiter("a;b;c\n1;2,5;3\n")).toBe(";");
    expect(detectBankDelimiter('a,b,c\n1,"2,5",3\n')).toBe(",");
    expect(detectBankDelimiter("a\tb\tc\n1\t2,5\t3\n")).toBe("\t");
    // Un título con comas delante no despista: manda el separador que se repite en las líneas siguientes.
    expect(detectBankDelimiter("Cuenta 1, titular X\nFecha;Importe\n01/01/2026;10,00\n02/01/2026;20,00\n")).toBe(";");
  });

  it("importe con signo, con título delante, fecha valor y observaciones", () => {
    const r = readBankCsv(fx("extracto-sintetico-importe.csv").toString("utf8"));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.delimiter).toBe(";");
    expect(r.split).toBe(false);
    expect(r.mapping).toMatchObject({ date: 0, valueDate: 1, concept: 2, concept2: 3, amount: 4 });
    expect(r.rowErrors).toEqual([]);
    expect(r.movements.map(({ valueDate, bookingDate, amountCents }) => ({ valueDate, bookingDate, amountCents }))).toEqual(EXPECTED);
    expect(r.movements[0].concept).toBe("TRANSFERENCIA DE REFORMAS LOPEZ SL FACTURA F-2026-0012");
    expect(r.warnings.join(" ")).toContain("2 primeras filas");
  });

  it("columnas de cargo y de abono, coma como separador y decimales entre comillas", () => {
    const r = readBankCsv(fx("extracto-sintetico-cargo-abono.csv").toString("utf8"));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.delimiter).toBe(",");
    expect(r.split).toBe(true);
    expect(r.mapping).toMatchObject({ date: 0, concept: 1, debit: 2, credit: 3, amount: null });
    // Sin fecha valor, la fecha de operación hace de las dos.
    expect(r.movements.map((m) => [m.valueDate, m.amountCents])).toEqual([
      ["2026-11-03", 121_000],
      ["2026-11-05", -1_595],
      ["2026-11-10", -36_300],
      ["2026-11-20", 60_500],
    ]);
  });

  it("decodifica Windows-1252 (Excel en español) y UTF-8 con BOM", () => {
    const text = "Fecha;Concepto;Importe\n01/11/2026;Cuota autónomos;-294,00\n";
    const cp = Buffer.from(text, "latin1");
    const r1 = readBankCsv(decodeCsvBytes(cp.buffer.slice(cp.byteOffset, cp.byteOffset + cp.byteLength) as ArrayBuffer));
    expect(r1.ok && r1.movements[0]).toMatchObject({ concept: "Cuota autónomos", amountCents: -29_400 });
    const bom = readBankCsv("﻿" + text);
    expect(bom.ok && bom.movements).toHaveLength(1);
  });

  it("el mapeo se puede corregir: una columna mal detectada se cambia y se lee distinto", () => {
    const text = "Fecha;Texto;Importe;Otro\n01/11/2026;Pago;-10,00;99,00\n";
    const auto = readBankCsv(text);
    expect(auto.ok && auto.movements[0].amountCents).toBe(-1_000);
    const manual = readBankCsv(text, { amount: 3 });
    expect(manual.ok && manual.movements[0].amountCents).toBe(9_900);
    expect(readBankCsv(text, { amount: 0 })).toMatchObject({ ok: false, error: expect.stringContaining("solo puede usarse para un dato") });
  });

  it("errores por fila sin tirar el resto, filas vacías y de importe cero ignoradas", () => {
    const text = ["Fecha;Concepto;Importe", "01/11/2026;Bien;-10,00", "31/02/2026;Fecha mala;-5,00", "02/11/2026;Importe malo;12,345", ";;", "03/11/2026;Cero;0,00", "04/11/2026;Sin importe;"].join("\n");
    const r = readBankCsv(text);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.movements.map((m) => m.amountCents)).toEqual([-1_000]);
    expect(r.rowErrors.map((e) => e.line)).toEqual([3, 4, 6]); // la línea con solo separadores no cuenta como fila
    expect(r.skipped).toBe(1); // el importe cero
  });

  it("cargo y abono a la vez en la misma fila es un error de esa fila", () => {
    const r = readBankCsv("Fecha;Concepto;Cargo;Abono\n01/11/2026;A;10,00;20,00\n02/11/2026;B;5,00;\n");
    expect(r.ok && r.rowErrors).toEqual([{ line: 2, message: "Tiene cargo y abono a la vez." }]);
    expect(r.ok && r.movements.map((m) => m.amountCents)).toEqual([-500]);
  });

  it("cargos con signo negativo en su columna también salen como cargo", () => {
    const r = readBankCsv("Fecha;Concepto;Cargo;Abono\n01/11/2026;A;-10,00;\n");
    expect(r.ok && r.movements[0].amountCents).toBe(-1_000);
  });

  it("detecta cabeceras habituales y no confunde fecha valor con fecha", () => {
    expect(detectBankMapping(["F. Valor", "Fecha Operación", "Descripción", "Importe", "Saldo"])).toMatchObject({ valueDate: 0, date: 1, concept: 2, amount: 3 });
    expect(detectBankMapping(["Fecha", "Concepto", "Debe", "Haber"])).toMatchObject({ date: 0, concept: 1, debit: 2, credit: 3 });
  });

  it("límites: archivo vacío, sin cabecera reconocible, demasiadas filas", () => {
    expect(readBankCsv("")).toMatchObject({ ok: false });
    expect(readBankCsv("uno;dos\n1;2\n")).toMatchObject({ ok: false, error: expect.stringContaining("nombres de las columnas") });
    const rows = Array.from({ length: 3100 }, (_, i) => `01/11/2026;Mov ${i};-1,00`);
    expect(readBankCsv(["Fecha;Concepto;Importe", ...rows].join("\n"))).toMatchObject({ ok: false, error: expect.stringContaining("filas") });
  });

  it("neutraliza texto de control en el concepto", () => {
    const r = readBankCsv("Fecha;Concepto;Importe\n01/11/2026;\"Pago\u0007  con\ttabs\";-1,00\n");
    expect(r.ok && r.movements[0].concept).toBe("Pago con tabs");
  });

  describe("columna de signo (D/H, Debe/Haber, Cargo/Abono)", () => {
    const cents = (text: string) => {
      const r = readBankCsv(text);
      if (!r.ok) throw new Error(r.error);
      return r.movements.map((m) => m.amountCents);
    };

    it("«Importe;D/H»: «121,00;D» es un cargo y «50,00;H» un abono", () => {
      const r = readBankCsv("Fecha;Concepto;Importe;D/H\n01/11/2026;PAGO PROVEEDOR SOFTWARE;121,00;D\n02/11/2026;COBRO CLIENTE;50,00;H\n");
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      expect(r.mapping).toMatchObject({ amount: 2, sign: 3, debit: null, credit: null });
      expect(r.split).toBe(false);
      expect(r.movements.map((m) => m.amountCents)).toEqual([-12_100, 5_000]);
      expect(r.rowErrors).toEqual([]);
    });

    it("reconoce las variantes habituales, en mayúsculas y minúsculas, con o sin tildes", () => {
      for (const [head, debit, credit] of [
        ["D/H", "d", "h"],
        ["Debe/Haber", "Debe", "HABER"],
        ["Cargo/Abono", "cargo", "Abono"],
        ["Signo", "D", "H"],
        ["Tipo", "Débito", "Crédito"],
        ["DH", "D", "H"],
      ]) {
        expect(cents(`Fecha;Concepto;Importe;${head}\n01/11/2026;A;10,00;${debit}\n02/11/2026;B;20,00;${credit}\n`), head).toEqual([-1_000, 2_000]);
      }
    });

    it("un importe que ya viene con signo negativo y D no se invierte; una contradicción (negativo y H) es un error de fila", () => {
      expect(cents("Fecha;Concepto;Importe;D/H\n01/11/2026;A;-10,00;D\n02/11/2026;B;20,00;H\n")).toEqual([-1_000, 2_000]);
      const r = readBankCsv("Fecha;Concepto;Importe;D/H\n01/11/2026;A;-10,00;H\n02/11/2026;B;20,00;H\n");
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      expect(r.movements.map((m) => m.amountCents)).toEqual([2_000]);
      expect(r.rowErrors).toEqual([{ line: 2, message: expect.stringContaining("contradice") }]);
    });

    it("un signo vacío o desconocido es un error de fila: nunca se adivina el sentido", () => {
      const r = readBankCsv("Fecha;Concepto;Importe;D/H\n01/11/2026;A;10,00;\n02/11/2026;B;10,00;X\n03/11/2026;C;10,00;H\n");
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      expect(r.movements.map((m) => m.amountCents)).toEqual([1_000]);
      expect(r.rowErrors.map((e) => e.line)).toEqual([2, 3]);
    });

    it("se puede indicar a mano la columna de signo", () => {
      const r = readBankCsv("Fecha;Concepto;Importe;Naturaleza\n01/11/2026;A;10,00;D\n", { sign: 3 });
      expect(r.ok && r.movements[0].amountCents).toBe(-1_000);
    });

    it("con columnas de cargo y abono la de signo no se usa", () => {
      const r = readBankCsv("Fecha;Concepto;Cargo;Abono;D/H\n01/11/2026;A;10,00;;H\n");
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      expect(r.movements[0].amountCents).toBe(-1_000);
      expect(r.warnings.join(" ")).toContain("signo");
    });

    it("«Cargo/Abono» como cabecera de signo no se confunde con las columnas de cargo y de abono", () => {
      const r = readBankCsv("Fecha;Concepto;Importe;Cargo/Abono\n01/11/2026;A;10,00;Cargo\n");
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      expect(r.mapping).toMatchObject({ amount: 2, sign: 3, debit: null, credit: null });
      expect(r.movements[0].amountCents).toBe(-1_000);
    });
  });

  describe("divisa", () => {
    it("rechaza las filas que no están en euros (USD) y lo dice", () => {
      const r = readBankCsv("Date,Amount,Currency,Description\n2026-11-01,121.00,USD,Invoice 7\n2026-11-02,50.00,EUR,Invoice 8\n");
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      expect(r.movements.map((m) => m.amountCents)).toEqual([5_000]);
      expect(r.rowErrors).toEqual([{ line: 2, message: expect.stringContaining("USD") }]);
      expect(r.rowErrors[0].message).toContain("euros");
    });

    it("un extracto entero en otra divisa no se importa", () => {
      const r = readBankCsv("Date,Amount,Currency,Description\n2026-11-01,121.00,USD,Invoice 7\n");
      expect(r).toMatchObject({ ok: false, error: expect.stringContaining("USD") });
    });

    it("acepta EUR, €, 978 y la celda vacía, en cualquier capitalización", () => {
      const text = "Fecha;Importe;Divisa;Concepto\n01/11/2026;1,00;EUR;A\n02/11/2026;2,00;eur;B\n03/11/2026;3,00;€;C\n04/11/2026;4,00;978;D\n05/11/2026;5,00;;E\n";
      const r = readBankCsv(text);
      expect(r.ok && r.movements).toHaveLength(5);
      expect(r.ok && r.rowErrors).toEqual([]);
    });
  });

  describe("todos los movimientos del mismo signo", () => {
    it("avisa cuando todos son cargos o todos abonos (probable signo mal leído)", () => {
      const cargos = readBankCsv("Fecha;Concepto;Importe\n01/11/2026;A;-10,00\n02/11/2026;B;-20,00\n");
      expect(cargos.ok && cargos.warnings.join(" ")).toContain("cargos");
      const abonos = readBankCsv("Fecha;Concepto;Importe\n01/11/2026;A;10,00\n02/11/2026;B;20,00\n");
      expect(abonos.ok && abonos.warnings.join(" ")).toContain("abonos");
    });

    it("no avisa con signos mezclados ni con un solo movimiento", () => {
      const mixto = readBankCsv("Fecha;Concepto;Importe\n01/11/2026;A;-10,00\n02/11/2026;B;20,00\n");
      expect(mixto.ok && mixto.warnings.join(" ")).not.toMatch(/todos/i);
      const uno = readBankCsv("Fecha;Concepto;Importe\n01/11/2026;A;-10,00\n");
      expect(uno.ok && uno.warnings.join(" ")).not.toMatch(/todos/i);
    });
  });
});

describe("huella de movimientos (deduplicación)", () => {
  it("es estable, distingue movimientos idénticos del mismo archivo y depende de la cuenta", () => {
    const m = { line: 1, bookingDate: "2026-11-03", valueDate: "2026-11-03", amountCents: -350, concept: "Café  BAR", reference: "" };
    const a = hashMovements([m, { ...m, line: 2 }, { ...m, amountCents: -351, line: 3 }], "k");
    expect(a).toHaveLength(3);
    expect(new Set(a).size).toBe(3); // los dos cafés idénticos llevan ordinales 0 y 1
    expect(a.every((h) => /^[0-9a-f]{64}$/.test(h))).toBe(true);
    // Volver a subir el mismo contenido reproduce las huellas (aunque cambien las líneas y los espacios del concepto).
    expect(hashMovements([{ ...m, line: 9, concept: "café bar" }], "k")[0]).toBe(a[0]);
    expect(hashMovements([m], "otra")[0]).not.toBe(a[0]);
  });

  it("el mismo extracto en Norma 43 se reproduce idéntico entre subidas", () => {
    const r = parseNorma43(n43);
    if (!r.ok) throw new Error(r.error);
    const h1 = hashMovements(r.accounts[0].movements, r.accounts[0].key);
    const h2 = hashMovements(parseNorma43(n43.replace(/\r\n/g, "\n")).ok ? r.accounts[0].movements : [], r.accounts[0].key);
    expect(h1).toEqual(h2);
    expect(new Set(h1).size).toBe(4);
  });
});
