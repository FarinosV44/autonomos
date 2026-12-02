import { readBankCsv, type BankMapping, type BankRowError } from "./csv";
import { looksLikeNorma43, parseNorma43 } from "./norma43";
import type { BankMovementInput } from "./types";

export { BANK_LIMITS, type BankMovementInput } from "./types";
export { BANK_FIELDS, BANK_FIELD_LABEL, type BankField, type BankMapping } from "./csv";

/** Una cuenta de un extracto: en Norma 43 hay una por registro 11; en CSV, una sola sin identificar. */
export interface StatementAccount {
  /** «···· 1234» (solo Norma 43). */
  label: string | null;
  /** Clave para la huella de deduplicación: entidad y 4 últimas cifras en Norma 43 (nunca la cuenta completa); vacía en CSV. No se guarda. */
  key: string;
  periodFrom: string;
  periodTo: string;
  movements: BankMovementInput[];
}

export interface CsvDetails {
  headers: string[];
  mapping: BankMapping;
  split: boolean;
  delimiter: ";" | "," | "\t";
  rowErrors: BankRowError[];
  skipped: number;
}

export type BankAnalysis =
  | { ok: true; source: "norma43" | "csv"; accounts: StatementAccount[]; warnings: string[]; csv?: CsvDetails }
  | { ok: false; error: string };

/** Lee un extracto ya decodificado: Norma 43 si lo parece, CSV en cualquier otro caso. Sin I/O. */
export function analyseBankFile(text: string, overrides: Partial<BankMapping> = {}): BankAnalysis {
  if (looksLikeNorma43(text)) {
    const r = parseNorma43(text);
    if (!r.ok) return { ok: false, error: r.error };
    return {
      ok: true,
      source: "norma43",
      warnings: r.warnings,
      accounts: r.accounts.map((a) => ({ label: a.label, key: a.hashKey, periodFrom: a.periodFrom, periodTo: a.periodTo, movements: a.movements })),
    };
  }
  const r = readBankCsv(text, overrides);
  if (!r.ok) return { ok: false, error: r.error };
  const dates = r.movements.map((m) => m.valueDate).sort();
  return {
    ok: true,
    source: "csv",
    warnings: r.warnings,
    accounts: [{ label: null, key: "", periodFrom: dates[0], periodTo: dates[dates.length - 1], movements: r.movements }],
    csv: { headers: r.headers, mapping: r.mapping, split: r.split, delimiter: r.delimiter, rowErrors: r.rowErrors, skipped: r.skipped },
  };
}
