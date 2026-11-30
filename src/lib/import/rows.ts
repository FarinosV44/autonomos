/**
 * Normalización y validación de las filas del importador. Función pura: recibe el CSV ya leído y el mapeo de
 * columnas y devuelve, fila a fila, la factura validada (lista para `buildInvoiceRow`, la misma ruta que el alta
 * manual) o los motivos por los que no se puede importar. Nada se guarda aquí.
 */
import { SUPPORTED_YEARS } from "@cuadra/tax-engine";
import { z } from "zod";
import { parseEsNumber } from "@/lib/es-number";
import { buildInvoiceRow, roundHalfAway, VAT_RATES, WITHHOLDING_RATES, type ValidatedInvoice } from "@/lib/invoice-row";
import { neutraliseFormula } from "./csv-parse";
import type { ImportMapping } from "./presets";

export type ImportDirection = "issued" | "received";

export interface ImportRowResult {
  /** Línea del archivo (la cabecera es la 1). */
  line: number;
  status: "ok" | "duplicate" | "error";
  errors: string[];
  warnings: string[];
  invoice: ValidatedInvoice | null;
  /** Lo que se muestra en la vista previa. */
  preview: { date: string; number: string; counterparty: string; baseCents: number | null; vatRate: number | null; totalCents: number | null };
  /** Para un duplicado: dónde está el original. */
  duplicateOf?: string;
}

/** Importe máximo por factura (igual que el alta manual: 10 M€). */
const MAX_CENTS = 1_000_000_000;

const InvoiceSchema = z.object({
  direction: z.enum(["issued", "received"]),
  issue_date: z.iso.date({ error: "Fecha no válida." }),
  number: z.string().max(60, "El número de factura admite como máximo 60 caracteres.").nullable(),
  counterparty_name: z.string().max(200, "El nombre admite como máximo 200 caracteres.").nullable(),
  counterparty_tax_id: z.string().max(20, "El NIF admite como máximo 20 caracteres.").nullable(),
  concept: z.string().max(500, "El concepto admite como máximo 500 caracteres.").nullable(),
  base_cents: z.number().int().min(-MAX_CENTS, "Importe demasiado bajo.").max(MAX_CENTS, "Importe demasiado alto."),
  vat_rate: z.number().refine((v) => (VAT_RATES as readonly number[]).includes(v), "Tipo de IVA no válido."),
  withholding_rate: z.number().refine((v) => (WITHHOLDING_RATES as readonly number[]).includes(v), "Retención no válida."),
  category: z.string().max(60, "La categoría admite como máximo 60 caracteres.").nullable(),
  deductibility: z.enum(["pending_review", "deductible", "partial", "not_deductible", "not_applicable"]),
  deductible_share: z.number().nullable(),
});

/** Fecha de una celda: aaaa-mm-dd, dd/mm/aaaa, dd-mm-aaaa, dd.mm.aaaa o aaaa/mm/dd, con hora opcional. null si no es una fecha real. */
export function parseImportDate(raw: string): string | null {
  const s = raw.trim().replace(/[T\s]\d{1,2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:?\d{2})?$/, "");
  let y: number, m: number, d: number;
  let r: RegExpExecArray | null;
  if ((r = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(s))) [y, m, d] = [Number(r[1]), Number(r[2]), Number(r[3])];
  else if ((r = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(s))) [d, m, y] = [Number(r[1]), Number(r[2]), Number(r[3])];
  else return null;
  if (y < 2000 || y > 2100) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** Importe en céntimos de una celda (formato español o inglés, con símbolo de euro). */
export function parseAmountCents(raw: string): { cents: number } | { error: string } {
  const n = parseEsNumber(raw.replace(/EUR/gi, ""));
  if (n === null) return { error: `«${raw}» no es un importe válido.` };
  if (Math.abs(n * 100 - Math.round(n * 100)) > 1e-6) return { error: `«${raw}» tiene más de dos decimales.` };
  const cents = roundHalfAway(n * 100);
  if (Math.abs(cents) > MAX_CENTS) return { error: `«${raw}» supera el importe máximo por factura.` };
  return { cents };
}

/** Porcentaje de una celda («21», «21 %», «21,00»). Un valor entre 0 y 1 es ambiguo (¿0,21 o 21 %?) y se rechaza. */
function parsePercent(raw: string): { value: number } | { error: string } {
  const n = parseEsNumber(raw.replace("%", ""));
  if (n === null || n < 0 || n > 100) return { error: `«${raw}» no es un porcentaje válido.` };
  if (n > 0 && n < 1) return { error: `«${raw}» es ambiguo: escribe el porcentaje completo (por ejemplo 21 en lugar de 0,21).` };
  return { value: n };
}

const nearestRate = (set: readonly number[], baseCents: number, amountCents: number, tolCents: number): number | null => {
  if (baseCents === 0) return null;
  const hit = set.filter((r) => Math.abs(roundHalfAway((baseCents * r) / 100) - amountCents) <= tolCents);
  // Con varias coincidencias (base muy pequeña) no se adivina.
  return hit.length === 1 ? hit[0] : null;
};

export interface NormaliseOptions {
  direction: ImportDirection;
}

const eurText = (cents: number) => (cents / 100).toLocaleString("es-ES", { style: "currency", currency: "EUR" });

export function normaliseRows(rows: readonly (readonly string[])[], headerCount: number, mapping: ImportMapping, opts: NormaliseOptions): ImportRowResult[] {
  const out: ImportRowResult[] = [];
  rows.forEach((row, index) => {
    const line = index + 2;
    const get = (f: keyof ImportMapping) => {
      const i = mapping[f];
      return i === null ? "" : (row[i] ?? "").trim();
    };
    const errors: string[] = [];
    const warnings: string[] = [];
    const result: ImportRowResult = { line, status: "ok", errors, warnings, invoice: null, preview: { date: get("date"), number: get("number"), counterparty: get("counterparty"), baseCents: null, vatRate: null, totalCents: null } };

    if (row.length > headerCount) errors.push("La fila tiene más columnas que la cabecera: revisa las comillas o el separador.");

    const text = (f: keyof ImportMapping, max: number, label: string, upper = false) => {
      let v = get(f).replace(/\s+/g, " ");
      if (upper) v = v.replace(/[\s.-]/g, "").toUpperCase();
      if (!v) return null;
      const n = neutraliseFormula(v);
      if (n.changed) warnings.push(`${label} empezaba por un carácter que una hoja de cálculo trataría como fórmula (= + - @): se ha guardado como texto.`);
      if (n.value.length > max) errors.push(`${label} supera los ${max} caracteres.`);
      return n.value;
    };

    const date = parseImportDate(get("date"));
    if (!get("date")) errors.push("Falta la fecha.");
    else if (!date) errors.push(`La fecha «${get("date")}» no es válida (usa dd/mm/aaaa o aaaa-mm-dd).`);
    else if (!(SUPPORTED_YEARS as readonly number[]).includes(Number(date.slice(0, 4)))) warnings.push(`El ejercicio ${date.slice(0, 4)} aún no se calcula en el panel: la factura se guardará pero no entrará en las cifras.`);

    const number = text("number", 60, "El número");
    const counterparty = text("counterparty", 200, "El nombre");
    const taxId = text("taxId", 20, "El NIF", true);
    const concept = text("concept", 500, "El concepto");
    const category = text("category", 60, "La categoría");

    // Tipo de IVA y base.
    const amount = (f: keyof ImportMapping) => {
      const raw = get(f);
      if (!raw) return null;
      const r = parseAmountCents(raw);
      if ("error" in r) {
        errors.push(`${f === "base" ? "Base" : f === "total" ? "Total" : f === "vatAmount" ? "Cuota de IVA" : "Retención"}: ${r.error}`);
        return null;
      }
      return r.cents;
    };
    let baseCents = amount("base");
    const totalFile = amount("total");
    const vatFile = amount("vatAmount");
    const whFile = amount("withholdingAmount");

    let vatRate: number | null = null;
    if (get("vatRate")) {
      const p = parsePercent(get("vatRate"));
      if ("error" in p) errors.push(`Tipo de IVA: ${p.error}`);
      else if (!(VAT_RATES as readonly number[]).includes(p.value)) errors.push(`Tipo de IVA no válido (${p.value} %): usa 0, 4, 10 o 21.`);
      else vatRate = p.value;
    } else if (baseCents !== null && vatFile !== null) {
      vatRate = nearestRate(VAT_RATES, baseCents, vatFile, 5);
      if (vatRate === null) errors.push("No se reconoce el tipo de IVA a partir de la cuota: indica la columna del tipo (0, 4, 10 o 21 %).");
    } else {
      errors.push("Falta el tipo de IVA: no se adivina. Asigna la columna del tipo o de la cuota de IVA.");
    }

    // Retención (solo ingresos).
    let withholdingRate = 0;
    if (opts.direction === "issued") {
      if (get("withholdingRate")) {
        const p = parsePercent(get("withholdingRate"));
        if ("error" in p) errors.push(`Retención: ${p.error}`);
        else if (!(WITHHOLDING_RATES as readonly number[]).includes(p.value)) errors.push(`Retención no válida (${p.value} %): usa 0, 7, 15 o 19.`);
        else withholdingRate = p.value;
      } else if (whFile !== null && whFile !== 0 && baseCents !== null) {
        const r = nearestRate(WITHHOLDING_RATES.filter((x) => x > 0), baseCents, Math.abs(whFile), 5);
        if (r === null) errors.push("No se reconoce el tipo de retención a partir del importe: indica la columna del porcentaje (0, 7, 15 o 19 %).");
        else withholdingRate = r;
      }
    } else if ((get("withholdingRate") && get("withholdingRate") !== "0") || (whFile !== null && whFile !== 0)) {
      warnings.push("Un gasto no lleva retención en este registro: se ha ignorado la retención del archivo.");
    }

    // Sin base pero con total y tipo: se deduce la base (aviso).
    if (baseCents === null && !get("base") && totalFile !== null && vatRate !== null) {
      baseCents = roundHalfAway((totalFile * 100) / (100 + vatRate - withholdingRate));
      warnings.push("La base se ha calculado a partir del total.");
    } else if (baseCents === null && !get("base")) {
      errors.push("Falta la base imponible.");
    }

    if (errors.length === 0 && date && baseCents !== null && vatRate !== null) {
      const candidate: ValidatedInvoice = {
        direction: opts.direction,
        issue_date: date,
        number,
        counterparty_name: counterparty,
        counterparty_tax_id: taxId,
        concept,
        base_cents: baseCents,
        vat_rate: vatRate,
        withholding_rate: withholdingRate,
        category,
        deductibility: opts.direction === "issued" ? "not_applicable" : "pending_review",
        deductible_share: null,
      };
      const parsed = InvoiceSchema.safeParse(candidate);
      if (!parsed.success) errors.push(...parsed.error.issues.map((i) => i.message));
      else {
        result.invoice = candidate;
        const built = buildInvoiceRow("00000000-0000-0000-0000-000000000000", candidate);
        result.preview.baseCents = built.base_cents;
        result.preview.vatRate = built.vat_rate;
        result.preview.totalCents = built.total_cents;
        // Lo guardado se calcula igual que en el alta manual; si el archivo dice otra cosa, se avisa.
        if (totalFile !== null && Math.abs(totalFile - built.total_cents) > 5) warnings.push(`El total del archivo (${eurText(totalFile)}) no coincide con el calculado (${eurText(built.total_cents)}): se guarda el calculado.`);
        else if (vatFile !== null && Math.abs(vatFile - built.vat_cents) > 5) warnings.push(`La cuota de IVA del archivo (${eurText(vatFile)}) no coincide con la calculada (${eurText(built.vat_cents)}): se guarda la calculada.`);
      }
    }
    if (errors.length > 0) {
      result.status = "error";
      result.invoice = null;
    }
    out.push(result);
  });
  return out;
}

const clean = (s: string | null | undefined) => (s ?? "").trim().toLowerCase().replace(/\s+/g, " ");

/**
 * Clave de duplicado. Con número: la misma que el índice único de la base de datos (sentido, NIF, número y fecha).
 * Sin número: sentido, fecha, base, tipo y nombre, para no registrar dos veces el mismo ticket.
 */
export function invoiceKey(i: { direction: string; issue_date: string; number: string | null; counterparty_tax_id: string | null; counterparty_name: string | null; base_cents: number; vat_rate: number }): string {
  if (i.number) return `n|${i.direction}|${clean(i.counterparty_tax_id)}|${clean(i.number)}|${i.issue_date}`;
  return `s|${i.direction}|${i.issue_date}|${i.base_cents}|${Number(i.vat_rate)}|${clean(i.counterparty_name)}`;
}

/** Marca como duplicadas las filas repetidas en el propio archivo o ya registradas (`existing`: claves de la base de datos). */
export function markDuplicates(results: ImportRowResult[], existing: ReadonlySet<string>): ImportRowResult[] {
  const seen = new Map<string, number>();
  for (const r of results) {
    if (r.status !== "ok" || !r.invoice) continue;
    const key = invoiceKey(r.invoice);
    if (existing.has(key)) {
      r.status = "duplicate";
      r.duplicateOf = "una factura que ya tienes registrada";
    } else if (seen.has(key)) {
      r.status = "duplicate";
      r.duplicateOf = `la fila ${seen.get(key)} de este archivo`;
    } else seen.set(key, r.line);
  }
  return results;
}
