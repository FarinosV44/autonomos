/**
 * Serializador CSV para hojas de cálculo en español (Excel/LibreOffice):
 * UTF-8 con BOM, separador ";", coma decimal, saltos CRLF y fechas dd/mm/aaaa.
 *
 * Protección frente a inyección de fórmulas (CSV injection, OWASP): una celda de TEXTO que
 * empiece por = + - @ tabulador o retorno de carro se antepone con una comilla simple, de modo
 * que la hoja de cálculo la trate como texto y nunca la evalúe. Los números y las fechas se
 * generan aquí a partir de enteros/ISO validados, así que no pasan por esa regla (un importe
 * negativo "-12,50" es un número legítimo, no una fórmula).
 */

export const CSV_BOM = "﻿";
export const CSV_SEPARATOR = ";";

export type CsvCell =
  | { t: "text"; v: string | null | undefined }
  | { t: "cents"; v: number | null | undefined }
  | { t: "percent"; v: number | null | undefined }
  | { t: "date"; v: string | null | undefined };

export const text = (v: string | null | undefined): CsvCell => ({ t: "text", v });
export const cents = (v: number | null | undefined): CsvCell => ({ t: "cents", v });
export const percent = (v: number | null | undefined): CsvCell => ({ t: "percent", v });
export const date = (v: string | null | undefined): CsvCell => ({ t: "date", v });

const FORMULA_START = /^[=+\-@\t\r]/;

/** Texto seguro: sin fórmulas, con comillas dobles si hace falta citarlo. */
export function csvText(value: string | null | undefined): string {
  if (value === null || value === undefined) return "";
  let s = String(value);
  if (FORMULA_START.test(s)) s = `'${s}`;
  return quote(s);
}

function quote(s: string): string {
  // También "," y tabulador: otras configuraciones regionales de Excel/LibreOffice parten la celda ahí.
  return /[",;\t\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Céntimos enteros → "1234,56" (coma decimal, sin separador de miles). */
export function csvCents(value: number | null | undefined): string {
  if (value === null || value === undefined) return "";
  if (!Number.isSafeInteger(value)) throw new Error("Importe en céntimos no válido");
  const sign = value < 0 ? "-" : "";
  const abs = Math.abs(value);
  return `${sign}${Math.floor(abs / 100)},${String(abs % 100).padStart(2, "0")}`;
}

/** Porcentaje con dos decimales: 21 → "21,00"; 7.5 → "7,50". */
export function csvPercent(value: number | null | undefined): string {
  if (value === null || value === undefined) return "";
  const n = Number(value);
  if (!Number.isFinite(n)) throw new Error("Porcentaje no válido");
  return n.toFixed(2).replace(".", ",");
}

/** yyyy-mm-dd → dd/mm/yyyy (formato de fechas del diseño de registro de la AEAT). */
export function csvDate(value: string | null | undefined): string {
  if (!value) return "";
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) throw new Error("Fecha no válida");
  return `${m[3]}/${m[2]}/${m[1]}`;
}

export function csvCell(c: CsvCell): string {
  switch (c.t) {
    case "text":
      return csvText(c.v);
    case "cents":
      return csvCents(c.v);
    case "percent":
      return csvPercent(c.v);
    case "date":
      return csvDate(c.v);
  }
}

/** Documento CSV completo (BOM + cabecera + filas, CRLF, con salto final). */
export function toCsv(headers: readonly string[], rows: readonly (readonly CsvCell[])[]): string {
  const width = headers.length;
  const lines = [headers.map((h) => csvText(h)).join(CSV_SEPARATOR)];
  for (const row of rows) {
    if (row.length !== width) throw new Error("Fila con distinto número de columnas que la cabecera");
    lines.push(row.map(csvCell).join(CSV_SEPARATOR));
  }
  return `${CSV_BOM}${lines.join("\r\n")}\r\n`;
}
