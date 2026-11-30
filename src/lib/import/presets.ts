/**
 * Campos que se importan, plantillas por programa y detección del mapeo de columnas por nombre.
 *
 * HONESTIDAD SOBRE LAS PLANTILLAS: solo el formato de los libros registro de la AEAT (el que exportamos nosotros)
 * está contrastado con una fuente oficial. Los nombres de columna de Holded, Cuéntica y Billin son los habituales
 * en programas de facturación en español, pero NO se han contrastado con una exportación real de cada programa
 * (`verified: false`); Quipu indica en su web que su Excel sigue el formato normalizado de la AEAT, tampoco
 * contrastado con un archivo real. Por eso la vista previa deja corregir el mapeo antes de importar nada.
 */

export const IMPORT_FIELDS = ["date", "number", "counterparty", "taxId", "concept", "base", "vatRate", "vatAmount", "withholdingRate", "withholdingAmount", "total", "category"] as const;
export type ImportField = (typeof IMPORT_FIELDS)[number];

export const FIELD_LABEL: Record<ImportField, string> = {
  date: "Fecha de la factura",
  number: "Número de factura",
  counterparty: "Cliente o proveedor",
  taxId: "NIF o CIF",
  concept: "Concepto",
  base: "Base imponible",
  vatRate: "Tipo de IVA (%)",
  vatAmount: "Cuota de IVA",
  withholdingRate: "Retención de IRPF (%)",
  withholdingAmount: "Importe retenido de IRPF",
  total: "Total",
  category: "Categoría",
};

/** Nombre de columna normalizado: sin tildes, en minúsculas y con espacios simples (se conserva «%»). */
export function normaliseHeader(h: string): string {
  return h
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9%]+/g, " ")
    .trim();
}

type Synonyms = Partial<Record<ImportField, string[]>>;

/** Nombres habituales (ya normalizados) de cada campo, por orden de preferencia. */
const GENERIC: Record<ImportField, string[]> = {
  date: ["fecha expedicion", "fecha de expedicion", "fecha factura", "fecha de factura", "fecha emision", "fecha de emision", "fecha operacion", "fecha", "date"],
  number: ["numero", "numero factura", "numero de factura", "n factura", "n de factura", "num factura", "num", "serie numero", "referencia", "factura", "invoice number"],
  counterparty: ["nombre destinatario", "nombre expedidor", "nombre cliente", "nombre proveedor", "cliente proveedor", "cliente", "proveedor", "contacto", "razon social", "nombre", "empresa", "destinatario", "emisor", "receptor"],
  taxId: ["nif destinatario", "nif expedidor", "nif cliente", "nif proveedor", "nif cif", "cif nif", "nif", "cif", "cif nif cliente", "identificador fiscal", "dni", "vat", "tax id"],
  concept: ["concepto no aeat", "concepto", "descripcion", "detalle", "asunto"],
  base: ["base imponible", "base imp", "base", "subtotal", "importe sin iva", "total sin iva", "neto", "importe base", "base iva"],
  vatRate: ["tipo de iva", "tipo iva", "% iva", "iva %", "porcentaje iva", "iva porcentaje", "tipo impositivo", "porcentaje de iva"],
  vatAmount: ["cuota iva repercutida", "cuota iva soportado", "cuota iva", "importe iva", "total iva", "iva importe", "iva repercutido", "iva soportado", "cuota", "iva"],
  withholdingRate: ["tipo retencion del irpf", "tipo retencion", "% irpf", "irpf %", "% retencion", "retencion %", "porcentaje irpf", "porcentaje retencion", "tipo irpf"],
  withholdingAmount: ["importe retenido del irpf", "importe retencion", "importe irpf", "retencion irpf", "cuota irpf", "total retencion", "retencion", "irpf"],
  total: ["total factura", "importe total", "total con iva", "total", "importe"],
  category: ["categoria no aeat", "categoria", "tipo de gasto", "cuenta"],
};

export type PresetId = "generic" | "aeat" | "quipu" | "holded" | "cuentica" | "billin";

export interface ImportPreset {
  id: PresetId;
  name: string;
  /** Contrastado con una fuente oficial o con un archivo real. */
  verified: boolean;
  note: string;
  /** Nombres adicionales, más prioritarios que los genéricos. */
  extra: Synonyms;
  /** Si el fichero indica por sí mismo si son ingresos o gastos (columnas de destinatario o expedidor). */
  detectsDirection?: boolean;
}

const UNVERIFIED = "No hemos podido contrastar este formato con una exportación real del programa: detectamos las columnas por sus nombres habituales. Revisa el mapeo antes de importar.";

export const IMPORT_PRESETS: ImportPreset[] = [
  { id: "generic", name: "Otro programa u hoja de cálculo (mapeo manual)", verified: true, note: "Detectamos las columnas por su nombre y puedes corregirlas una a una.", extra: {} },
  {
    id: "aeat",
    name: "Libros registro de la AEAT (nuestra exportación)",
    verified: true,
    note: "Formato de los libros de ingresos y de gastos que descargas en «Libros fiscales», con los nombres de columna del diseño de registro de la AEAT. Distingue ingresos y gastos por la columna de destinatario o de expedidor.",
    extra: {},
    detectsDirection: true,
  },
  {
    id: "quipu",
    name: "Quipu",
    verified: false,
    note: "Quipu indica en su web que sus libros siguen el formato normalizado de la AEAT, así que se detectan igual que ese formato. " + UNVERIFIED,
    extra: {},
    detectsDirection: true,
  },
  {
    id: "holded",
    name: "Holded",
    verified: false,
    note: UNVERIFIED,
    extra: { number: ["num"], counterparty: ["contacto"], base: ["subtotal"], vatAmount: ["iva"], withholdingAmount: ["retencion"], concept: ["descripcion"] },
  },
  {
    id: "cuentica",
    name: "Cuéntica",
    verified: false,
    note: UNVERIFIED,
    extra: { date: ["fecha de emision"], counterparty: ["cliente proveedor", "cliente", "proveedor"], base: ["base imponible"], vatRate: ["tipo de iva"], withholdingRate: ["irpf %", "% irpf"] },
  },
  {
    id: "billin",
    name: "Billin",
    verified: false,
    note: UNVERIFIED,
    extra: { number: ["numero", "n factura"], counterparty: ["cliente"], base: ["base imponible"], vatAmount: ["iva"], withholdingAmount: ["irpf"], total: ["total"] },
  },
];

export function getPreset(id: string): ImportPreset | undefined {
  return IMPORT_PRESETS.find((p) => p.id === id);
}

/** Mapeo campo → índice de columna (o null si no se encuentra). */
export type ImportMapping = Record<ImportField, number | null>;

export function emptyMapping(): ImportMapping {
  return Object.fromEntries(IMPORT_FIELDS.map((f) => [f, null])) as ImportMapping;
}

/** Detecta el mapeo por nombre de columna. Cada columna se asigna a un único campo; la primera que coincide con el sinónimo más preferente gana. */
export function detectMapping(headers: readonly string[], preset: ImportPreset): ImportMapping {
  const norm = headers.map(normaliseHeader);
  const used = new Set<number>();
  const mapping = emptyMapping();
  for (const field of IMPORT_FIELDS) {
    const names = [...(preset.extra[field] ?? []), ...GENERIC[field]];
    for (const name of names) {
      const idx = norm.findIndex((h, i) => h === name && !used.has(i));
      if (idx !== -1) {
        mapping[field] = idx;
        used.add(idx);
        break;
      }
    }
  }
  return mapping;
}

/** Sentido (ingresos o gastos) que declaran las cabeceras del formato AEAT, o null si no se puede saber. */
export function detectDirection(headers: readonly string[]): "issued" | "received" | null {
  const norm = headers.map(normaliseHeader);
  const issued = norm.some((h) => h === "nif destinatario" || h === "nombre destinatario" || h === "cuota iva repercutida" || h === "ingreso computable");
  const received = norm.some((h) => h === "nif expedidor" || h === "nombre expedidor" || h === "cuota iva soportado" || h === "gasto deducible");
  if (issued && !received) return "issued";
  if (received && !issued) return "received";
  return null;
}
