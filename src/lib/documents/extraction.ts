import { z } from "zod";
import { DOC_CATEGORY_KEYS, type DocCategory } from "./categories";

/**
 * Esquema de la lectura de un ticket o factura con IA.
 *
 * Formato en el cable (lo que devuelve el modelo con `output_config.format`): todo obligatorio, sin uniones ni campos
 * opcionales, porque las salidas estructuradas limitan a 16 los parámetros con uniones (p. ej. ["string","null"]) y a
 * 24 los opcionales por petición. Cada dato es un objeto con `value` en texto ("" cuando no aparece en el documento) y
 * `confidence`. El servidor lo vuelve a validar con zod y lo convierte a la forma interna, donde lo que falta es null
 * (nunca se inventa) y los importes van en céntimos.
 */

export const CONFIDENCE = ["high", "medium", "low"] as const;
export type Confidence = (typeof CONFIDENCE)[number];
export const DOC_TYPES = ["factura", "simplificada", "rectificativa", "abono", "extranjera", "otro"] as const;
export type DocType = (typeof DOC_TYPES)[number];
export const LEGIBILITY = ["buena", "regular", "mala"] as const;
export const YES_NO = ["si", "no", "desconocido"] as const;

/** Campos de texto con su confianza, en el orden del esquema. */
export const TEXT_FIELDS = [
  "number",
  "issue_date",
  "operation_date",
  "due_date",
  "issuer_name",
  "issuer_tax_id",
  "issuer_address",
  "recipient_name",
  "recipient_tax_id",
  "recipient_address",
  "currency",
  "withholding_rate",
  "withholding_amount",
  "total",
  "payment_method",
  "exemption_note",
] as const;
export type TextField = (typeof TEXT_FIELDS)[number];

const LINE_KEYS = ["description", "quantity", "unit_price", "discount", "base", "vat_rate"] as const;
const BREAKDOWN_KEYS = ["rate", "base", "vat", "surcharge_rate", "surcharge"] as const;

const str = { type: "string" } as const;
const confSchema = { type: "string", enum: [...CONFIDENCE] } as const;
const obj = (properties: Record<string, unknown>) => ({ type: "object", properties, required: Object.keys(properties), additionalProperties: false });
const fieldSchema = obj({ value: str, confidence: confSchema });

/** JSON Schema para `output_config.format` (sin uniones, sin opcionales, `additionalProperties: false` en todo). */
export const EXTRACTION_JSON_SCHEMA = obj({
  document_type: { type: "string", enum: [...DOC_TYPES] },
  document_type_confidence: confSchema,
  ...Object.fromEntries(TEXT_FIELDS.map((f) => [f, fieldSchema])),
  lines: { type: "array", items: obj(Object.fromEntries(LINE_KEYS.map((k) => [k, str]))) },
  vat_breakdown: { type: "array", items: obj(Object.fromEntries(BREAKDOWN_KEYS.map((k) => [k, str]))) },
  vat_breakdown_confidence: confSchema,
  reverse_charge: { type: "string", enum: [...YES_NO] },
  category: { type: "string", enum: [...DOC_CATEGORY_KEYS] },
  category_confidence: confSchema,
  legibility: { type: "string", enum: [...LEGIBILITY] },
});

// Validación en servidor del formato del cable (zod, estricto). Los enum se comparan sin mayúsculas: la API no garantiza
// su capitalización.
const lowerEnum = <T extends readonly [string, ...string[]]>(values: T) => z.string().transform((v) => v.trim().toLowerCase()).pipe(z.enum(values));
const wireText = z.string().max(2000);
const WireField = z.object({ value: wireText, confidence: lowerEnum(CONFIDENCE) }).strict();
const WireLine = z.object({ description: wireText, quantity: wireText, unit_price: wireText, discount: wireText, base: wireText, vat_rate: wireText }).strict();
const WireBreakdown = z.object({ rate: wireText, base: wireText, vat: wireText, surcharge_rate: wireText, surcharge: wireText }).strict();

export const WireExtraction = z
  .object({
    document_type: lowerEnum(DOC_TYPES),
    document_type_confidence: lowerEnum(CONFIDENCE),
    number: WireField,
    issue_date: WireField,
    operation_date: WireField,
    due_date: WireField,
    issuer_name: WireField,
    issuer_tax_id: WireField,
    issuer_address: WireField,
    recipient_name: WireField,
    recipient_tax_id: WireField,
    recipient_address: WireField,
    currency: WireField,
    withholding_rate: WireField,
    withholding_amount: WireField,
    total: WireField,
    payment_method: WireField,
    exemption_note: WireField,
    lines: z.array(WireLine).max(500),
    vat_breakdown: z.array(WireBreakdown).max(20),
    vat_breakdown_confidence: lowerEnum(CONFIDENCE),
    reverse_charge: lowerEnum(YES_NO),
    category: lowerEnum(DOC_CATEGORY_KEYS),
    category_confidence: lowerEnum(CONFIDENCE),
    legibility: lowerEnum(LEGIBILITY),
  })
  .strict();
export type WireExtraction = z.output<typeof WireExtraction>;

// Forma interna ---------------------------------------------------------------------------------------------------

export interface Field<T> {
  value: T | null;
  confidence: Confidence;
}

export interface ExtractedLine {
  description: string | null;
  quantity: number | null;
  unitPriceCents: number | null;
  discountCents: number | null;
  baseCents: number | null;
  vatRate: number | null;
}

export interface BreakdownItem {
  rate: number | null;
  baseCents: number | null;
  vatCents: number | null;
  surchargeRate: number | null;
  surchargeCents: number | null;
}

export interface Extraction {
  documentType: DocType;
  documentTypeConfidence: Confidence;
  number: Field<string>;
  issueDate: Field<string>;
  operationDate: Field<string>;
  dueDate: Field<string>;
  issuerName: Field<string>;
  issuerTaxId: Field<string>;
  issuerAddress: Field<string>;
  recipientName: Field<string>;
  recipientTaxId: Field<string>;
  recipientAddress: Field<string>;
  currency: Field<string>;
  withholdingRate: Field<number>;
  withholdingCents: Field<number>;
  totalCents: Field<number>;
  paymentMethod: Field<string>;
  exemptionNote: Field<string>;
  lines: ExtractedLine[];
  vatBreakdown: BreakdownItem[];
  vatBreakdownConfidence: Confidence;
  reverseCharge: (typeof YES_NO)[number];
  category: DocCategory;
  categoryConfidence: Confidence;
  legibility: (typeof LEGIBILITY)[number];
  /** Campos con un valor que no se pudo interpretar (fecha imposible, importe con letras...): se tratan como vacíos. */
  unreadable: TextField[];
}

const MAX_ABS_CENTS = 10_000_000_000;

/**
 * Importe en texto → céntimos, sin coma flotante: "1234.5" → 123450, "-12.3456" → -1235 (mitad hacia fuera, como el
 * motor). Admite coma decimal si no hay punto. Null si está vacío o no es un importe.
 */
export function parseAmountCents(raw: string): number | null {
  let s = raw.trim().replace(/\s|€|EUR/gi, "");
  if (s === "") return null;
  // «5.000» o «5,000»: ¿cinco mil o cinco? Ambiguo: se trata como ilegible (null) y el usuario lo escribe.
  if (/^-?[1-9]\d{0,2}[.,]\d{3}$/.test(s)) return null;
  if (!s.includes(".") && /^-?\d+,\d+$/.test(s)) s = s.replace(",", ".");
  const m = /^(-)?(\d+)(?:\.(\d+))?$/.exec(s);
  if (!m) return null;
  const decimals = (m[3] ?? "").padEnd(3, "0");
  let cents = Number(m[2]) * 100 + Number(decimals.slice(0, 2));
  if (Number(decimals[2]) >= 5) cents += 1;
  if (!Number.isSafeInteger(cents) || cents > MAX_ABS_CENTS) return null;
  return m[1] ? -cents : cents;
}

/** Porcentaje en texto (0 a 100, hasta dos decimales). */
export function parseRate(raw: string): number | null {
  const s = raw.trim().replace(/\s|%/g, "").replace(",", ".");
  if (s === "") return null;
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const n = Math.round(Number(s) * 100) / 100;
  return n >= 0 && n <= 100 ? n : null;
}

export function parseQuantity(raw: string): number | null {
  const s = raw.trim().replace(",", ".");
  if (s === "" || !/^-?\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return Math.abs(n) <= 1_000_000 ? n : null;
}

/** Fecha AAAA-MM-DD que existe en el calendario. */
export function parseIsoDate(raw: string): string | null {
  const s = raw.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(s + "T00:00:00Z");
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s ? s : null;
}

const CONTROL_CHARS = /[\u0000-\u001f\u007f]/g;
const clean = (raw: string, max: number): string | null => {
  const s = raw.replace(CONTROL_CHARS, " ").replace(/\s+/g, " ").trim();
  return s === "" ? null : s.slice(0, max);
};

/** Del formato del cable a la forma interna: "" → null, importes en céntimos, fechas y porcentajes comprobados. */
export function normalizeExtraction(w: WireExtraction): Extraction {
  const unreadable: TextField[] = [];
  function parsed<T>(f: TextField, parse: (s: string) => T | null): Field<T> {
    const raw = w[f].value.trim();
    const value = raw === "" ? null : parse(raw);
    if (raw !== "" && value === null) unreadable.push(f);
    return { value, confidence: w[f].confidence };
  }
  const text = (f: TextField, max: number) => parsed(f, (s) => clean(s, max));
  const upperCode = (s: string) => (/^[A-Za-z]{3}$/.test(s.trim()) ? s.trim().toUpperCase() : null);
  const taxIdOf = (s: string) => {
    const v = s.toUpperCase().replace(/[^0-9A-Z]/g, "");
    return v.length >= 4 && v.length <= 20 ? v : null;
  };
  return {
    documentType: w.document_type,
    documentTypeConfidence: w.document_type_confidence,
    number: text("number", 60),
    issueDate: parsed("issue_date", parseIsoDate),
    operationDate: parsed("operation_date", parseIsoDate),
    dueDate: parsed("due_date", parseIsoDate),
    issuerName: text("issuer_name", 200),
    issuerTaxId: parsed("issuer_tax_id", taxIdOf),
    issuerAddress: text("issuer_address", 300),
    recipientName: text("recipient_name", 200),
    recipientTaxId: parsed("recipient_tax_id", taxIdOf),
    recipientAddress: text("recipient_address", 300),
    currency: parsed("currency", upperCode),
    withholdingRate: parsed("withholding_rate", parseRate),
    withholdingCents: parsed("withholding_amount", parseAmountCents),
    totalCents: parsed("total", parseAmountCents),
    paymentMethod: text("payment_method", 80),
    exemptionNote: text("exemption_note", 300),
    lines: w.lines.slice(0, 100).map((l) => ({
      description: clean(l.description, 200),
      quantity: parseQuantity(l.quantity),
      unitPriceCents: parseAmountCents(l.unit_price),
      discountCents: parseAmountCents(l.discount),
      baseCents: parseAmountCents(l.base),
      vatRate: parseRate(l.vat_rate),
    })),
    vatBreakdown: w.vat_breakdown.slice(0, 10).map((b) => ({
      rate: parseRate(b.rate),
      baseCents: parseAmountCents(b.base),
      vatCents: parseAmountCents(b.vat),
      surchargeRate: parseRate(b.surcharge_rate),
      surchargeCents: parseAmountCents(b.surcharge),
    })),
    vatBreakdownConfidence: w.vat_breakdown_confidence,
    reverseCharge: w.reverse_charge,
    category: w.category,
    categoryConfidence: w.category_confidence,
    legibility: w.legibility,
    unreadable,
  };
}

export type ParseResult = { ok: true; extraction: Extraction } | { ok: false; reason: "not_json" | "schema" };

/** Texto de la respuesta del modelo → extracción validada, o el motivo por el que no vale. */
export function parseModelJson(text: string): ParseResult {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { ok: false, reason: "not_json" };
  }
  const r = WireExtraction.safeParse(value);
  if (!r.success) return { ok: false, reason: "schema" };
  return { ok: true, extraction: normalizeExtraction(r.data) };
}

/** Esquema zod de la forma interna guardada en `documents.extraction` (se vuelve a validar al leerla). */
const conf = z.enum(CONFIDENCE);
const fieldOf = <T extends z.ZodType>(t: T) => z.object({ value: t.nullable(), confidence: conf });
const centsSchema = z.number().int().min(-MAX_ABS_CENTS).max(MAX_ABS_CENTS);
const rateSchema = z.number().min(0).max(100);
export const StoredExtraction = z.object({
  documentType: z.enum(DOC_TYPES),
  documentTypeConfidence: conf,
  number: fieldOf(z.string().max(60)),
  issueDate: fieldOf(z.iso.date()),
  operationDate: fieldOf(z.iso.date()),
  dueDate: fieldOf(z.iso.date()),
  issuerName: fieldOf(z.string().max(200)),
  issuerTaxId: fieldOf(z.string().max(20)),
  issuerAddress: fieldOf(z.string().max(300)),
  recipientName: fieldOf(z.string().max(200)),
  recipientTaxId: fieldOf(z.string().max(20)),
  recipientAddress: fieldOf(z.string().max(300)),
  currency: fieldOf(z.string().regex(/^[A-Z]{3}$/)),
  withholdingRate: fieldOf(rateSchema),
  withholdingCents: fieldOf(centsSchema),
  totalCents: fieldOf(centsSchema),
  paymentMethod: fieldOf(z.string().max(80)),
  exemptionNote: fieldOf(z.string().max(300)),
  lines: z
    .array(
      z.object({
        description: z.string().max(200).nullable(),
        quantity: z.number().nullable(),
        unitPriceCents: centsSchema.nullable(),
        discountCents: centsSchema.nullable(),
        baseCents: centsSchema.nullable(),
        vatRate: rateSchema.nullable(),
      }),
    )
    .max(100),
  vatBreakdown: z
    .array(z.object({ rate: rateSchema.nullable(), baseCents: centsSchema.nullable(), vatCents: centsSchema.nullable(), surchargeRate: rateSchema.nullable(), surchargeCents: centsSchema.nullable() }))
    .max(10),
  vatBreakdownConfidence: conf,
  reverseCharge: z.enum(YES_NO),
  category: z.enum(DOC_CATEGORY_KEYS),
  categoryConfidence: conf,
  legibility: z.enum(LEGIBILITY),
  unreadable: z.array(z.enum(TEXT_FIELDS)).max(TEXT_FIELDS.length),
});
