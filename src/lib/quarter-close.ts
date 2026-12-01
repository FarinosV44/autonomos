import { quarterDueDate } from "@cuadra/tax-engine";

/** Lógica pura del «Modo trimestre» (sin Next ni Supabase): qué trimestre cerrar, huecos de numeración y validación del cierre. */

export type Quarter = 1 | 2 | 3 | 4;

const quarterOf = (iso: string): Quarter => (Math.floor((Number(iso.slice(5, 7)) - 1) / 3) + 1) as Quarter;

/**
 * Trimestre que toca cerrar hoy: el anterior mientras no haya vencido su plazo (en abril, el 1T hasta el 20 de abril; el 4T
 * hasta el 30 de enero o su día hábil siguiente) y, pasado el plazo, el trimestre en curso (cierre anticipado).
 */
export function quarterToClose(todayIso: string): { year: number; quarter: Quarter } {
  const year = Number(todayIso.slice(0, 4));
  const q = quarterOf(todayIso);
  const prev = q === 1 ? { year: year - 1, quarter: 4 as Quarter } : { year, quarter: (q - 1) as Quarter };
  return todayIso <= quarterDueDate(prev.year, prev.quarter) ? prev : { year, quarter: q };
}

/** Primer y último día (aaaa-mm-dd) de un trimestre natural. */
export function quarterRange(year: number, q: Quarter): { from: string; to: string } {
  const startMonth = (q - 1) * 3 + 1;
  const endMonth = startMonth + 2;
  const lastDay = new Date(Date.UTC(year, endMonth, 0)).getUTCDate();
  const p = (n: number) => String(n).padStart(2, "0");
  return { from: `${year}-${p(startMonth)}-01`, to: `${year}-${p(endMonth)}-${p(lastDay)}` };
}

export function parseQuarterParams(rawYear: string | string[] | undefined, rawQuarter: string | string[] | undefined): { year: number; quarter: Quarter } | null {
  const y = Array.isArray(rawYear) ? rawYear[0] : rawYear;
  const t = Array.isArray(rawQuarter) ? rawQuarter[0] : rawQuarter;
  if (!y || !t || !/^\d{4}$/.test(y) || !/^[1-4]$/.test(t)) return null;
  const year = Number(y);
  if (year < 2025 || year > 2100) return null;
  return { year, quarter: Number(t) as Quarter };
}

export interface NumberedInvoice {
  series: string | null;
  number: string | null;
  issue_date: string;
}

export interface NumberingGap {
  /** Serie y prefijo del número («A-», «2026/», «»). */
  label: string;
  /** Números que faltan (hasta 20 por hueco), con el ancho original (ceros a la izquierda). */
  missing: string[];
  /** Cuántos faltan en total (puede superar los mostrados). */
  missingCount: number;
  /** Fecha de la factura anterior y de la siguiente al hueco. */
  after: string;
  before: string;
}

/** Hasta aquí se enumeran los números que faltan; un salto mayor se resume («faltan 4.000»). */
const MAX_LISTED = 20;
const MAX_SPAN = 100_000;

/**
 * Huecos en la numeración de las facturas emitidas. Se agrupan por serie y prefijo («A-014» → prefijo «A-», número 14) y,
 * dentro de cada grupo, se buscan saltos entre números consecutivos. Solo cuentan los que tocan el trimestre (la factura
 * anterior o la siguiente al hueco cae en él). Números sin dígitos finales o repetidos se ignoran; un grupo con menos de
 * dos números no se comprueba. Las facturas anuladas conservan su número: pasan por aquí como cualquier otra.
 */
export function findNumberingGaps(invoices: readonly NumberedInvoice[], range: { from: string; to: string }): NumberingGap[] {
  const groups = new Map<string, { n: bigint; width: number; date: string; raw: string }[]>();
  for (const inv of invoices) {
    const raw = inv.number?.trim();
    if (!raw) continue;
    const m = /^(.*?)(\d{1,15})$/.exec(raw);
    if (!m) continue;
    const key = `${inv.series ?? ""}\u0000${m[1]}`;
    const list = groups.get(key) ?? [];
    list.push({ n: BigInt(m[2]), width: m[2].length, date: inv.issue_date, raw });
    groups.set(key, list);
  }
  const out: NumberingGap[] = [];
  for (const [key, list] of groups) {
    if (list.length < 2) continue;
    const [series, prefix] = key.split("\u0000");
    const sorted = [...list].sort((a, b) => (a.n < b.n ? -1 : a.n > b.n ? 1 : 0));
    for (let i = 1; i < sorted.length; i++) {
      const a = sorted[i - 1];
      const b = sorted[i];
      const missingCount = b.n - a.n - 1n;
      if (missingCount <= 0n || missingCount > BigInt(MAX_SPAN)) continue;
      const touches = (a.date >= range.from && a.date <= range.to) || (b.date >= range.from && b.date <= range.to);
      if (!touches) continue;
      const missing: string[] = [];
      const width = a.width === b.width ? a.width : 0;
      for (let k = 1n; k <= missingCount && missing.length < MAX_LISTED; k++) missing.push((a.n + k).toString().padStart(width, "0"));
      out.push({ label: series && prefix ? `${series} · ${prefix}` : series || prefix || "Sin prefijo", missing, missingCount: Number(missingCount), after: a.date, before: b.date });
    }
  }
  return out.sort((x, y) => x.after.localeCompare(y.after) || x.label.localeCompare(y.label));
}

/** Referencia del justificante (CSV de 16 caracteres o nº de justificante de 13 dígitos): solo letras, números y guiones. */
export function parseFilingReference(v: unknown): { ok: true; value: string } | { ok: false; reason: string } {
  if (typeof v !== "string") return { ok: false, reason: "Indica el CSV o el número de justificante." };
  const s = v.trim().toUpperCase();
  if (!/^[A-Z0-9-]{8,40}$/.test(s)) return { ok: false, reason: "El CSV o el justificante debe tener entre 8 y 40 letras, números o guiones." };
  return { ok: true, value: s };
}

/** Día siguiente (aaaa-mm-dd). */
export function dayAfter(iso: string): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
}

/** Fecha de presentación: aaaa-mm-dd, no futura y no anterior a `notBefore` (el día siguiente al fin del trimestre). Sin fecha → hoy. */
export function parseFiledOn(v: unknown, todayIso: string, notBefore: string): { ok: true; value: string } | { ok: false; reason: string } {
  if (v === undefined || v === null || v === "") return { ok: true, value: todayIso };
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v) || new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) !== v) return { ok: false, reason: "Fecha de presentación no válida." };
  if (v > todayIso) return { ok: false, reason: "La fecha de presentación no puede ser futura." };
  if (v < notBefore) return { ok: false, reason: "La fecha de presentación no puede ser anterior al fin del trimestre que cierras: el modelo se presenta una vez terminado." };
  return { ok: true, value: v };
}

/** Justificante opcional: PDF, PNG o JPEG por sus primeros bytes (no por la extensión ni por el tipo que declare el navegador). */
export const RECEIPT_MAX_BYTES = 900 * 1024;

export function sniffReceipt(bytes: Uint8Array): { mime: "application/pdf" | "image/png" | "image/jpeg"; ext: "pdf" | "png" | "jpg" } | null {
  const starts = (sig: number[]) => sig.every((b, i) => bytes[i] === b);
  if (bytes.length >= 5 && starts([0x25, 0x50, 0x44, 0x46, 0x2d])) return { mime: "application/pdf", ext: "pdf" };
  if (bytes.length >= 8 && starts([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { mime: "image/png", ext: "png" };
  if (bytes.length >= 3 && starts([0xff, 0xd8, 0xff])) return { mime: "image/jpeg", ext: "jpg" };
  return null;
}
