/**
 * Lector CSV para el importador. Se ejecuta SIEMPRE en servidor, sobre un fichero ya acotado en tamaño.
 *
 * Admite comillas dobles con «""» escapado, saltos CRLF, LF y CR, separador «;», «,» o tabulador
 * (detectado en la cabecera) y BOM. No interpreta nada: devuelve texto. La defensa frente a fórmulas de hoja
 * de cálculo (=, +, -, @) está en `neutraliseFormula` y se aplica a los campos de texto al normalizar.
 */

export const IMPORT_LIMITS = {
  /** Tamaño máximo del fichero (el cuerpo de una acción de servidor admite 1 MB). */
  maxBytes: 400_000,
  maxRows: 1000,
  maxColumns: 60,
  /** Caracteres por celda: una celda mayor es un error, no se recorta en silencio. */
  maxCell: 1000,
} as const;

export type ParsedCsv = { ok: true; delimiter: ";" | "," | "\t"; headers: string[]; rows: string[][] } | { ok: false; error: string };

/** Decodifica los bytes del fichero: UTF-8 y, si no es válido, Windows-1252 (lo habitual en Excel en español). */
export function decodeCsvBytes(buf: ArrayBuffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buf);
  } catch {
    return new TextDecoder("windows-1252").decode(buf);
  }
}

/** Separador más probable según la primera línea (fuera de comillas). */
function detectDelimiter(text: string): ";" | "," | "\t" {
  const counts = { ";": 0, ",": 0, "\t": 0 };
  let inQuotes = false;
  for (const ch of text) {
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes) {
      if (ch === "\n" || ch === "\r") break;
      if (ch in counts) counts[ch as keyof typeof counts] += 1;
    }
  }
  // Empate o sin separadores: «;» (formato de Excel en español).
  const best = (Object.entries(counts) as Array<[";" | "," | "\t", number]>).sort((a, b) => b[1] - a[1]);
  return best[0][1] === 0 ? ";" : best[0][0];
}

export interface ParseCsvOptions {
  /** Separador fijado por quien llama (si no, se detecta en la primera línea). */
  delimiter?: ";" | "," | "	";
  /** Filas de datos admitidas (por defecto las del importador de facturas). */
  maxRows?: number;
  /** Qué contiene el archivo, para los mensajes («facturas» por defecto). */
  noun?: string;
}

export function parseCsv(input: string, opts: ParseCsvOptions = {}): ParsedCsv {
  const maxRows = opts.maxRows ?? IMPORT_LIMITS.maxRows;
  const noun = opts.noun ?? "facturas";
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  if (text.trim() === "") return { ok: false, error: "El archivo está vacío." };
  if (text.includes("\0")) return { ok: false, error: "El archivo no parece un CSV de texto." };
  const delimiter = opts.delimiter ?? detectDelimiter(text);
  const records: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;
  let atCellStart = true;
  const pushCell = () => {
    row.push(cell);
    cell = "";
    atCellStart = true;
  };
  const pushRow = () => {
    pushCell();
    // Registro totalmente vacío (línea en blanco): se ignora.
    if (row.some((c) => c.trim() !== "")) records.push(row);
    row = [];
  };
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else inQuotes = false;
      } else cell += ch;
    } else if (ch === '"' && atCellStart) {
      inQuotes = true;
      atCellStart = false;
    } else if (ch === delimiter) pushCell();
    else if (ch === "\r") {
      if (text[i + 1] === "\n") i += 1;
      pushRow();
    } else if (ch === "\n") pushRow();
    else {
      cell += ch;
      atCellStart = false;
    }
    if (cell.length > IMPORT_LIMITS.maxCell) return { ok: false, error: `Hay una celda de más de ${IMPORT_LIMITS.maxCell} caracteres: el archivo no parece una exportación de ${noun}.` };
    if (records.length > maxRows + 1) return { ok: false, error: `El archivo tiene más de ${maxRows} filas. Divídelo en partes más pequeñas.` };
  }
  if (inQuotes) return { ok: false, error: "Hay unas comillas sin cerrar: revisa el archivo." };
  if (cell !== "" || row.length > 0) pushRow();
  if (records.length === 0) return { ok: false, error: "El archivo está vacío." };
  const headers = records[0].map((h) => h.trim());
  if (headers.length > IMPORT_LIMITS.maxColumns) return { ok: false, error: `El archivo tiene más de ${IMPORT_LIMITS.maxColumns} columnas.` };
  if (headers.every((h) => h === "")) return { ok: false, error: "No se encuentra la fila de cabecera con los nombres de las columnas." };
  const rows = records.slice(1);
  if (rows.length === 0) return { ok: false, error: `El archivo solo tiene la cabecera, sin ${noun}.` };
  if (rows.length > maxRows) return { ok: false, error: `El archivo tiene ${rows.length} filas; el máximo es ${maxRows}. Divídelo en partes más pequeñas.` };
  return { ok: true, delimiter, headers, rows };
}

/**
 * Neutraliza el texto que una hoja de cálculo evaluaría como fórmula (empieza por = + - @, tabulador o retorno de
 * carro) anteponiendo una comilla simple, igual que hacen las exportaciones. Devuelve si hubo cambio.
 */
export function neutraliseFormula(value: string): { value: string; changed: boolean } {
  if (/^[=+\-@\t\r]/.test(value)) return { value: `'${value}`, changed: true };
  return { value, changed: false };
}
