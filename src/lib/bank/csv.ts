import { parseCsv } from "@/lib/import/csv-parse";
import { normaliseHeader } from "@/lib/import/presets";
import { parseImportDate } from "@/lib/import/rows";
import { BANK_LIMITS, cleanBankText, isRealIsoDate, pad2, type BankMovementInput } from "./types";

/**
 * Lector de CSV de extractos bancarios (los que descargan los bancos españoles desde su banca online). Determinista, sobre el
 * texto ya decodificado (UTF-8 o Windows-1252). Admite:
 *  - separador «;», «,» o tabulador, detectado en las primeras líneas (los CSV de banco suelen empezar con líneas de título);
 *  - fecha dd/mm/aaaa (también dd-mm-aaaa, dd.mm.aaaa, dd/mm/aa y aaaa-mm-dd) y NUNCA mm/dd: se lee día primero;
 *  - importe con coma decimal («1.234,56»), con punto decimal de uno o dos decimales («1234.56»), con signo delante o detrás,
 *    entre paréntesis (negativo) y con «€» o «EUR»; un importe sin decimales («45») son euros enteros;
 *  - una columna de importe con signo, o dos columnas de cargo y de abono (en cualquiera de los dos se aceptan positivos o negativos),
 *    o un importe sin signo con una columna de signo (D/H, Debe/Haber, Cargo/Abono; una celda sin signo reconocible es un error);
 *  - una columna de divisa: solo euros (EUR, €, 978 o vacía); el resto de filas se rechaza con su motivo.
 * Si todos los movimientos leídos son del mismo signo se avisa: suele ser un signo mal interpretado.
 * El mapeo de columnas se propone por los nombres de la cabecera y la persona lo confirma o lo corrige.
 */

export const BANK_FIELDS = ["date", "valueDate", "concept", "concept2", "amount", "debit", "credit", "sign", "currency"] as const;
export type BankField = (typeof BANK_FIELDS)[number];
export type BankMapping = Record<BankField, number | null>;

export const BANK_FIELD_LABEL: Record<BankField, string> = {
  date: "Fecha de la operación",
  valueDate: "Fecha valor",
  concept: "Concepto",
  concept2: "Más datos del concepto",
  amount: "Importe (con signo)",
  debit: "Cargo (sale dinero)",
  credit: "Abono (entra dinero)",
  sign: "Signo del importe (D/H, Debe/Haber)",
  currency: "Divisa",
};

export const emptyBankMapping = (): BankMapping => ({ date: null, valueDate: null, concept: null, concept2: null, amount: null, debit: null, credit: null, sign: null, currency: null });

/** Nombres habituales de cada columna, ya normalizados (sin tildes, en minúsculas), por orden de preferencia. */
const SYNONYMS: Record<BankField, string[]> = {
  valueDate: ["fecha valor", "fecha de valor", "f valor", "fecha val", "value date"],
  debit: ["cargo", "cargos", "importe cargo", "importe debe", "debe", "debito", "pagos", "salidas", "retirada", "retiradas"],
  credit: ["abono", "abonos", "importe abono", "importe haber", "haber", "credito", "ingresos", "entradas"],
  amount: ["importe", "importe eur", "importe movimiento", "importe operacion", "cantidad", "amount"],
  concept2: ["observaciones", "concepto adicional", "concepto complementario", "mas datos", "datos adicionales", "informacion adicional", "detalle adicional", "referencia", "notas", "comentarios"],
  concept: ["concepto", "descripcion", "descripcion movimiento", "concepto movimiento", "detalle", "detalle movimiento", "movimiento", "concepto ampliado", "texto", "description", "concept"],
  date: ["fecha operacion", "fecha de operacion", "fecha contable", "fecha movimiento", "fecha de movimiento", "fecha asiento", "f operacion", "f contable", "fecha", "date", "booking date"],
  sign: ["d h", "dh", "debe haber", "cargo abono", "cargo o abono", "debe o haber", "signo", "signo importe", "tipo", "tipo movimiento", "tipo de movimiento", "naturaleza", "sentido"],
  currency: ["divisa", "moneda", "currency", "divisa importe", "moneda importe"],
};
/**
 * Orden en que se reparten las columnas: lo más específico primero, para que «Fecha valor» no se lleve «Fecha» y «Cargo/Abono»
 * (una columna de signo) no se confunda con la de cargos.
 */
const ASSIGN_ORDER: BankField[] = ["sign", "valueDate", "debit", "credit", "amount", "currency", "concept2", "concept", "date"];

/** Sentido de un movimiento según la celda de la columna de signo; null si no se reconoce (nunca se adivina, «C» es ambiguo). */
const DEBIT_WORDS = new Set(["d", "debe", "cargo", "debito", "debit", "dr"]);
const CREDIT_WORDS = new Set(["h", "haber", "abono", "credito", "credit", "cr"]);
export function bankSignOf(raw: string): "debit" | "credit" | null {
  const t = raw.trim();
  if (t === "-") return "debit";
  if (t === "+") return "credit";
  const w = normaliseHeader(t);
  return DEBIT_WORDS.has(w) ? "debit" : CREDIT_WORDS.has(w) ? "credit" : null;
}

/** Celdas de divisa que valen como euros (vacía = se da por buena). */
const EURO_WORDS = new Set(["", "eur", "euro", "euros", "978"]);
const isEuro = (raw: string) => raw.trim() === "€" || EURO_WORDS.has(normaliseHeader(raw));

export function detectBankMapping(headers: readonly string[]): BankMapping {
  const norm = headers.map(normaliseHeader);
  const used = new Set<number>();
  const mapping = emptyBankMapping();
  for (const field of ASSIGN_ORDER) {
    let found = -1;
    for (const syn of SYNONYMS[field]) {
      found = norm.findIndex((h, i) => !used.has(i) && h === syn);
      if (found >= 0) break;
    }
    if (found < 0) {
      // Segunda oportunidad: la cabecera empieza por el nombre («importe eur», «fecha operacion dd mm»).
      for (const syn of SYNONYMS[field]) {
        found = norm.findIndex((h, i) => !used.has(i) && syn.length >= 5 && h.startsWith(syn + " "));
        if (found >= 0) break;
      }
    }
    if (found >= 0) {
      mapping[field] = found;
      used.add(found);
    }
  }
  return mapping;
}

/** El mapeo permite leer movimientos: alguna fecha y un importe (con signo, o cargo y abono). */
export function bankMappingUsable(m: BankMapping): boolean {
  return (m.date !== null || m.valueDate !== null) && (m.amount !== null || m.debit !== null || m.credit !== null);
}

/** ¿Se leerá con cargo y abono? (si hay alguna de las dos columnas, mandan sobre la de importe) */
export const usesDebitCredit = (m: BankMapping) => m.debit !== null || m.credit !== null;

/** Separador más probable: el que da más líneas con el mismo número de campos entre las primeras no vacías. */
export function detectBankDelimiter(text: string): ";" | "," | "\t" {
  const lines = text.split(/\r\n|\n|\r/).filter((l) => l.trim() !== "").slice(0, 30);
  let best: ";" | "," | "\t" = ";";
  let bestScore = -1;
  for (const d of [";", "\t", ","] as const) {
    const counts = lines.map((l) => {
      let n = 0;
      let q = false;
      for (const ch of l) {
        if (ch === '"') q = !q;
        else if (!q && ch === d) n += 1;
      }
      return n;
    });
    const freq = new Map<number, number>();
    for (const c of counts) if (c > 0) freq.set(c, (freq.get(c) ?? 0) + 1);
    // Modal: el número de separadores más repetido (a igualdad, el mayor: la cabecera ancha frente a un título).
    let modal = 0;
    let modalLines = 0;
    for (const [c, n] of freq) if (n > modalLines || (n === modalLines && c > modal)) [modal, modalLines] = [c, n];
    const score = modal >= 1 ? modalLines * 1000 + modal : 0;
    if (score > bestScore) [best, bestScore] = [d, score];
  }
  return best;
}

export type ParsedAmount = { cents: number } | { empty: true } | { error: string };

/** Importe en céntimos de una celda de un extracto. Sin decimales = euros enteros; ambiguo = error (nunca se adivina). */
export function parseBankAmount(raw: string): ParsedAmount {
  let s = raw.replace(/[\s ]/g, "").replace(/€|eur/gi, "");
  if (s === "") return { empty: true };
  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1);
  }
  if (s.startsWith("-")) {
    negative = !negative;
    s = s.slice(1);
  } else if (s.startsWith("+")) s = s.slice(1);
  if (s.endsWith("-")) {
    negative = !negative;
    s = s.slice(0, -1);
  } else if (s.endsWith("+")) s = s.slice(0, -1);
  const bad = { error: `«${cleanBankText(raw, 30)}» no es un importe válido.` };
  let intPart: string;
  let dec = "";
  let m: RegExpExecArray | null;
  if ((m = /^(\d{1,3}(?:\.\d{3})*|\d+),(\d{1,2})$/.exec(s))) [intPart, dec] = [m[1].replace(/\./g, ""), m[2]];
  else if ((m = /^(\d{1,3}(?:,\d{3})+|\d+)\.(\d{1,2})$/.exec(s))) [intPart, dec] = [m[1].replace(/,/g, ""), m[2]];
  else if (/^\d+$/.test(s)) intPart = s;
  else return bad;
  if (intPart.length > 11) return { error: `«${cleanBankText(raw, 30)}» supera el importe máximo.` };
  const cents = Number(intPart) * 100 + Number(dec.padEnd(2, "0"));
  return { cents: negative ? -cents : cents };
}

/** Fecha de una celda de un extracto → aaaa-mm-dd; null si no es una fecha real. Siempre día primero. */
export function parseBankDate(raw: string): string | null {
  const s = raw.trim();
  const full = parseImportDate(s);
  if (full) return full;
  let m: RegExpExecArray | null;
  const noTime = s.replace(/[T\s]\d{1,2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:?\d{2})?$/, "");
  if ((m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2})$/.exec(noTime))) {
    const [d, mo, y] = [Number(m[1]), Number(m[2]), 2000 + Number(m[3])];
    return isRealIsoDate(y, mo, d) ? `${y}-${pad2(mo)}-${pad2(d)}` : null;
  }
  if ((m = /^(\d{4})(\d{2})(\d{2})$/.exec(noTime))) {
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    return y >= 2000 && y <= 2100 && isRealIsoDate(y, mo, d) ? `${y}-${pad2(mo)}-${pad2(d)}` : null;
  }
  return null;
}

export interface BankRowError {
  /** Fila del archivo (contando solo las que tienen contenido; la de cabecera es la 1 si no hay título). */
  line: number;
  message: string;
}

export type BankCsvResult =
  | {
      ok: true;
      delimiter: ";" | "," | "\t";
      headers: string[];
      mapping: BankMapping;
      /** Se leen cargos y abonos de dos columnas (si no, una columna de importe con signo). */
      split: boolean;
      movements: BankMovementInput[];
      rowErrors: BankRowError[];
      /** Filas sin contenido útil (vacías o con importe cero), ignoradas. */
      skipped: number;
      warnings: string[];
    }
  | { ok: false; error: string };

export function readBankCsv(text: string, overrides: Partial<BankMapping> = {}): BankCsvResult {
  const clean = text.replace(/^﻿/, "");
  if (clean.trim() === "") return { ok: false, error: "El archivo está vacío." };
  const delimiter = detectBankDelimiter(clean);
  const parsed = parseCsv(clean, { delimiter, maxRows: BANK_LIMITS.maxMovements + 60, noun: "movimientos" });
  if (!parsed.ok) return { ok: false, error: parsed.error };
  const records = [parsed.headers, ...parsed.rows];

  // Fila de cabecera: la primera con fecha e importe reconocibles (hay bancos que anteponen títulos o datos de la cuenta).
  let headerIdx = -1;
  let mapping = emptyBankMapping();
  for (let i = 0; i < Math.min(records.length, 40); i += 1) {
    const m = detectBankMapping(records[i]);
    if (bankMappingUsable(m)) {
      headerIdx = i;
      mapping = m;
      break;
    }
  }
  if (headerIdx < 0) return { ok: false, error: "No encuentro la fila con los nombres de las columnas (fecha e importe, o fecha, cargo y abono). Si tu banco usa otros nombres, descarga el extracto en otro formato." };
  const headers = records[headerIdx];
  // Una cabecera de signo detectada por el nombre solo vale si la columna trae algún signo reconocible: «Tipo» puede ser un texto
  // («Transferencia», «Recibo») y tomarlo por signo rechazaría todas las filas. Si la persona la elige a mano, se respeta.
  if (mapping.sign !== null && overrides.sign === undefined) {
    const idx = mapping.sign;
    const cells = records.slice(headerIdx + 1, headerIdx + 61).map((r) => (r[idx] ?? "").trim()).filter((c) => c !== "");
    if (!cells.some((c) => bankSignOf(c) !== null)) mapping.sign = null;
  }
  for (const f of BANK_FIELDS) {
    const o = overrides[f];
    if (o !== undefined) mapping[f] = o !== null && (o < 0 || o >= headers.length) ? null : o;
  }
  if (!bankMappingUsable(mapping)) return { ok: false, error: "Elige al menos una columna de fecha y una de importe (o de cargo y de abono)." };
  const cols = BANK_FIELDS.map((f) => mapping[f]).filter((v): v is number => v !== null);
  if (new Set(cols).size !== cols.length) return { ok: false, error: "Cada columna solo puede usarse para un dato: revisa el mapeo." };

  const split = usesDebitCredit(mapping);
  const warnings: string[] = [];
  if (split && mapping.amount !== null) warnings.push("Hay columna de importe y columnas de cargo y abono: se leen los cargos y los abonos.");
  if (split && mapping.sign !== null) warnings.push("La columna de signo no se usa porque hay columnas de cargo y de abono.");
  if (headerIdx > 0) warnings.push(`Se han ignorado las ${headerIdx} primeras filas, anteriores a la cabecera.`);

  const cell = (row: readonly string[], idx: number | null) => (idx === null ? "" : (row[idx] ?? "").trim());
  const movements: BankMovementInput[] = [];
  const rowErrors: BankRowError[] = [];
  let skipped = 0;
  for (let r = headerIdx + 1; r < records.length; r += 1) {
    const row = records[r];
    const line = r + 1;
    const err = (message: string) => rowErrors.push({ line, message });
    const dateRaw = cell(row, mapping.date);
    const valueRaw = cell(row, mapping.valueDate);
    const amountRaw = cell(row, mapping.amount);
    const debitRaw = cell(row, mapping.debit);
    const creditRaw = cell(row, mapping.credit);
    const hasMoney = split ? debitRaw !== "" || creditRaw !== "" : amountRaw !== "";
    if (dateRaw === "" && valueRaw === "" && !hasMoney) {
      skipped += 1;
      continue;
    }
    const booking = dateRaw !== "" ? parseBankDate(dateRaw) : valueRaw !== "" ? parseBankDate(valueRaw) : null;
    if (dateRaw === "" && valueRaw === "") {
      err("Falta la fecha.");
      continue;
    }
    if (!booking) {
      err(`«${cleanBankText(dateRaw || valueRaw, 30)}» no es una fecha válida (se espera dd/mm/aaaa).`);
      continue;
    }
    const currencyRaw = cell(row, mapping.currency);
    if (!isEuro(currencyRaw)) {
      err(`La divisa «${cleanBankText(currencyRaw, 10)}» no es el euro: solo se admiten cuentas en euros.`);
      continue;
    }
    let value = booking;
    if (valueRaw !== "") {
      const v = parseBankDate(valueRaw);
      if (!v) {
        err(`«${cleanBankText(valueRaw, 30)}» no es una fecha valor válida (se espera dd/mm/aaaa).`);
        continue;
      }
      value = v;
    }
    let cents: number;
    if (split) {
      const d = debitRaw === "" ? { empty: true as const } : parseBankAmount(debitRaw);
      const c = creditRaw === "" ? { empty: true as const } : parseBankAmount(creditRaw);
      if ("error" in d) {
        err(d.error);
        continue;
      }
      if ("error" in c) {
        err(c.error);
        continue;
      }
      const dc = "cents" in d ? Math.abs(d.cents) : 0;
      const cc = "cents" in c ? Math.abs(c.cents) : 0;
      if (dc !== 0 && cc !== 0) {
        err("Tiene cargo y abono a la vez.");
        continue;
      }
      cents = cc !== 0 ? cc : -dc;
    } else {
      const a = parseBankAmount(amountRaw);
      if ("empty" in a) {
        err("Falta el importe.");
        continue;
      }
      if ("error" in a) {
        err(a.error);
        continue;
      }
      cents = a.cents;
      if (mapping.sign !== null) {
        // Columna de signo (D/H, Debe/Haber, Cargo/Abono): manda sobre el importe, que suele venir sin signo.
        const signRaw = cell(row, mapping.sign);
        const dir = bankSignOf(signRaw);
        if (!dir) {
          err(signRaw === "" ? "Falta el signo (D/H, Debe/Haber o Cargo/Abono)." : `«${cleanBankText(signRaw, 20)}» no es un signo conocido (se espera D/H, Debe/Haber o Cargo/Abono).`);
          continue;
        }
        if (dir === "credit" && cents < 0) {
          err("El importe es negativo pero la columna de signo indica un abono: se contradice.");
          continue;
        }
        cents = dir === "debit" ? -Math.abs(cents) : Math.abs(cents);
      }
    }
    if (cents === 0) {
      skipped += 1;
      continue;
    }
    if (Math.abs(cents) > BANK_LIMITS.maxAbsCents) {
      err("El importe supera el máximo admitido.");
      continue;
    }
    const c1 = cleanBankText(cell(row, mapping.concept), BANK_LIMITS.maxConceptChars);
    const c2 = cleanBankText(cell(row, mapping.concept2), BANK_LIMITS.maxConceptChars);
    const concept = cleanBankText(c2 && c2 !== c1 ? `${c1} ${c2}` : c1, BANK_LIMITS.maxConceptChars);
    movements.push({ line, bookingDate: booking, valueDate: value, amountCents: cents, concept, reference: "" });
  }
  if (movements.length === 0) {
    return { ok: false, error: rowErrors.length > 0 ? `No se ha podido leer ningún movimiento. ${rowErrors[0].message} (fila ${rowErrors[0].line}). Revisa el mapeo de columnas.` : "El extracto no tiene movimientos." };
  }
  if (movements.length >= 2 && movements.every((m) => m.amountCents < 0)) warnings.push("Todos los movimientos son cargos (salidas de dinero): comprueba que el signo se ha leído bien (columna de signo, o cargos y abonos intercambiados).");
  if (movements.length >= 2 && movements.every((m) => m.amountCents > 0)) warnings.push("Todos los movimientos son abonos (entradas de dinero): comprueba que el signo se ha leído bien (columna de signo, o cargos y abonos intercambiados).");
  return { ok: true, delimiter, headers, mapping, split, movements, rowErrors, skipped, warnings };
}
