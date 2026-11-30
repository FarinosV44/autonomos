import { IMPORT_LIMITS, parseCsv } from "./csv-parse";
import { detectDirection, detectMapping, emptyMapping, FIELD_LABEL, getPreset, IMPORT_FIELDS, type ImportField, type ImportMapping, type PresetId } from "./presets";
import { normaliseRows, type ImportDirection, type ImportRowResult } from "./rows";

export { IMPORT_LIMITS } from "./csv-parse";
export type { ImportDirection, ImportRowResult } from "./rows";
export { invoiceKey, markDuplicates } from "./rows";

export interface ImportRequest {
  text: string;
  preset: PresetId | string;
  /** «auto» solo funciona con formatos que declaran si son ingresos o gastos. */
  direction: ImportDirection | "auto";
  /** Correcciones del mapeo hechas por la persona (índice de columna o null para no importar). */
  overrides?: Partial<Record<ImportField, number | null>>;
}

export type ImportAnalysis =
  | { ok: false; error: string }
  | { ok: true; headers: string[]; mapping: ImportMapping; direction: ImportDirection; results: ImportRowResult[]; presetNote: string; verified: boolean };

/** Lee, mapea y valida el archivo. No toca la base de datos: los duplicados contra lo ya registrado se marcan después. */
export function analyseImport(req: ImportRequest): ImportAnalysis {
  const preset = getPreset(req.preset);
  if (!preset) return { ok: false, error: "Elige de qué programa viene el archivo." };
  const parsed = parseCsv(req.text);
  if (!parsed.ok) return { ok: false, error: parsed.error };

  const mapping = detectMapping(parsed.headers, preset);
  for (const f of IMPORT_FIELDS) {
    const o = req.overrides?.[f];
    if (o === undefined) continue;
    mapping[f] = o !== null && Number.isInteger(o) && o >= 0 && o < parsed.headers.length ? o : null;
  }
  // Una columna solo puede alimentar un campo: si la persona repite una, gana la última que eligió.
  const taken = new Map<number, ImportField>();
  for (const f of IMPORT_FIELDS) {
    const i = mapping[f];
    if (i === null) continue;
    if (taken.has(i)) mapping[taken.get(i)!] = null;
    taken.set(i, f);
  }

  const missing: string[] = [];
  if (mapping.date === null) missing.push(FIELD_LABEL.date);
  if (mapping.base === null && mapping.total === null) missing.push(`${FIELD_LABEL.base} o ${FIELD_LABEL.total}`);
  if (missing.length > 0) return { ok: false, error: `No encontramos la columna de ${missing.join(" ni ")}. Asígnala en el mapeo de columnas.` };

  let direction: ImportDirection;
  if (req.direction === "auto") {
    const detected = preset.detectsDirection ? detectDirection(parsed.headers) : null;
    if (!detected) return { ok: false, error: "Indica si el archivo contiene ingresos (facturas emitidas) o gastos (facturas recibidas)." };
    direction = detected;
  } else direction = req.direction;

  return { ok: true, headers: parsed.headers, mapping, direction, results: normaliseRows(parsed.rows, parsed.headers.length, mapping, { direction }), presetNote: preset.note, verified: preset.verified };
}

/** Fechas mínima y máxima de las filas válidas (para consultar solo ese rango al buscar duplicados). */
export function dateRange(results: readonly ImportRowResult[]): { min: string; max: string } | null {
  const dates = results.filter((r) => r.invoice).map((r) => r.invoice!.issue_date).sort();
  return dates.length === 0 ? null : { min: dates[0], max: dates[dates.length - 1] };
}

export function importCounts(results: readonly ImportRowResult[]) {
  const ok = results.filter((r) => r.status === "ok");
  return {
    rows: results.length,
    ok: ok.length,
    duplicates: results.filter((r) => r.status === "duplicate").length,
    errors: results.filter((r) => r.status === "error").length,
    withWarnings: ok.filter((r) => r.warnings.length > 0).length,
  };
}

export { emptyMapping };
export const MAX_IMPORT_BYTES = IMPORT_LIMITS.maxBytes;
