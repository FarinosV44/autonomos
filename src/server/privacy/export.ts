import { cents, date, percent, text, toCsv, type CsvCell } from "@/lib/csv";
import { EXPORT_ROW_LIMIT, EXPORT_SPECS, type TableSpec } from "./export-spec";
import { zipSafeName, type ZipEntry } from "./zip";

/**
 * Exportación completa de los datos del titular (arts. 15 y 20 RGPD): ZIP con JSON por sección, CSV de facturas y los archivos de
 * documentos. Lógica pura sobre un `ExportSource`: la implementación real lee con el CLIENTE DE SESIÓN (src/server/privacy/
 * export-source.ts), así que solo ve lo que RLS permite a esa sesión, y aun así siempre filtra por el titular y descarta lo ajeno.
 */
export type Row = Record<string, unknown>;

export interface RowFilter {
  column: string;
  values: string[];
}

export interface ExportSource {
  /** Filas de `table` con `filter.column` dentro de `filter.values`, ordenadas; `truncated` si se alcanzó el tope de filas. */
  select(table: string, columns: string, filter: RowFilter, order: string): Promise<{ rows: Row[]; truncated: boolean }>;
  /** Bytes de un archivo del bucket de documentos, o null si no existe o no se puede leer. */
  download(path: string): Promise<Uint8Array | null>;
}

export interface ExportSubject {
  userId: string;
  email: string | null;
  createdAt: string | null;
  lastSignInAt: string | null;
  providers: string[];
  mfaEnabled: boolean;
}

export interface ExportLimits {
  /** Suma máxima de bytes de archivos de documentos incluidos. */
  maxFileBytes: number;
  maxFiles: number;
}

export const DEFAULT_EXPORT_LIMITS: ExportLimits = { maxFileBytes: 300 * 1024 * 1024, maxFiles: 5_000 };
export const EXPORT_FORMAT = "afd-export/1";

const enc = new TextEncoder();
const json = (v: unknown) => enc.encode(JSON.stringify(v, null, 2) + "\n");

/** bigint (PGlite) y números de Postgres → number; el resto, igual. */
function plain(v: unknown): unknown {
  if (typeof v === "bigint") return Number(v);
  if (v instanceof Date) return v.toISOString();
  return v;
}

function project(row: Row, spec: TableSpec): Row {
  const out: Row = {};
  for (const [k, v] of Object.entries(row)) if (!spec.omit?.includes(k)) out[k] = plain(v);
  return out;
}

export interface SectionResult {
  spec: TableSpec;
  rows: Row[];
  truncated: boolean;
  /** Filas devueltas por la fuente que no eran del titular (no se incluyen; señal de fallo de aislamiento). */
  foreign: number;
}

/** Lee todas las secciones, en orden (las hijas dependen de los ids de sus padres). */
export async function readSections(source: ExportSource, userId: string): Promise<SectionResult[]> {
  const done = new Map<string, Row[]>();
  const out: SectionResult[] = [];
  for (const spec of EXPORT_SPECS) {
    let values: string[];
    if (spec.parent) {
      const parentRows = done.get(spec.parent.section) ?? [];
      values = parentRows.map((r) => String(r[spec.parent!.column]));
      if (values.length === 0) {
        done.set(spec.section, []);
        out.push({ spec, rows: [], truncated: false, foreign: 0 });
        continue;
      }
    } else {
      values = [userId];
    }
    const got = await source.select(spec.table, spec.columns, { column: spec.ownerColumn, values }, spec.order);
    // El perfil del titular siempre existe: si no llega, la base lo ha denegado (p. ej. sesión sin segundo factor) y no se entrega un ZIP vacío como si fuera completo.
    if (spec.section === "perfil" && !got.rows.some((r) => String(r[spec.ownerColumn]) === userId)) throw new Error("export:profile_unavailable");
    const allowed = new Set(values);
    const own = got.rows.filter((r) => allowed.has(String(r[spec.ownerColumn])));
    const rows = own.slice(0, EXPORT_ROW_LIMIT).map((r) => project(r, spec));
    done.set(spec.section, rows);
    out.push({ spec, rows, truncated: got.truncated || own.length > EXPORT_ROW_LIMIT, foreign: got.rows.length - own.length });
  }
  return out;
}

const yesNo = (b: unknown) => (b ? "Sí" : "No");
const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
const str = (v: unknown): string | null => (v === null || v === undefined ? null : String(v));
/** Fecha civil aaaa-mm-dd (si llega con hora, se recorta: las fechas de factura no llevan hora). */
const day = (v: unknown): string | null => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);

export const INVOICE_CSV_HEADERS = [
  "Identificador", "Tipo", "Serie", "Número", "Fecha de emisión", "Fecha de vencimiento", "Fecha de pago", "Contraparte", "NIF de la contraparte", "Concepto",
  "Base (€)", "IVA (%)", "Cuota de IVA (€)", "Retención (%)", "Retención (€)", "Total (€)", "Moneda", "Categoría", "Deducibilidad", "Porcentaje deducible",
  "Estado de la factura", "Estado de pago", "Rectificativa", "Registro VeriFactu (huella)",
] as const;

/** CSV de facturas (Excel/LibreOffice en español, a prueba de inyección de fórmulas); el JSON lleva los mismos datos en bruto. */
export function invoicesCsv(rows: readonly Row[]): string {
  const cells = rows.map((r): CsvCell[] => [
    text(str(r.id)),
    text(r.direction === "issued" ? "Emitida" : "Recibida"),
    text(str(r.series)),
    text(str(r.number)),
    date(day(r.issue_date)),
    date(day(r.due_date)),
    date(day(r.payment_date)),
    text(str(r.counterparty_name)),
    text(str(r.counterparty_tax_id)),
    text(str(r.concept)),
    cents(num(r.base_cents)),
    percent(num(r.vat_rate)),
    cents(num(r.vat_cents)),
    percent(num(r.withholding_rate)),
    cents(num(r.withholding_cents)),
    cents(num(r.total_cents)),
    text(str(r.currency)),
    text(str(r.category)),
    text(str(r.deductibility)),
    percent(num(r.deductible_share)),
    text(str(r.status)),
    text(str(r.payment_status)),
    text(yesNo(r.is_rectifying)),
    text(str(r.vf_hash)),
  ]);
  return toCsv(INVOICE_CSV_HEADERS, cells);
}

const README = `Copia de tus datos · Asesoría Fiscal Digital
==============================================

Este archivo contiene los datos que tenemos de tu cuenta (derechos de acceso y portabilidad, arts. 15 y 20 del RGPD).

- manifiesto.json   Qué contiene este archivo, cuándo se generó y qué no se ha podido incluir.
- cuenta.json       Datos de tu cuenta de acceso (correo, fechas, método de acceso, si tienes verificación en dos pasos).
- consentimientos.json  Cuándo aceptaste la política de privacidad y los avisos, y tu consentimiento comercial.
- datos/*.json      Una sección por tipo de dato, en JSON (UTF-8). Los importes están en céntimos de euro, como enteros.
- datos/facturas.csv  Tus facturas en CSV para Excel o LibreOffice (separador «;», coma decimal, fechas dd/mm/aaaa).
- documentos/       Los archivos que subiste (fotos y PDF), con el identificador del documento delante del nombre.

No incluye contraseñas, claves ni secretos (no los guardamos en claro) ni datos de otras personas. Si tienes algún encargo con
nuestro equipo, sus mensajes aparecen con el autor «titular» o «equipo».
`;

export interface ExportSummary {
  sections: Record<string, number>;
  files: { included: number; omitted: { id: string; reason: string }[] };
}

/** Entradas del ZIP, bajo demanda. El manifiesto va al final, cuando ya se sabe qué se ha incluido. */
export async function* exportEntries(
  source: ExportSource,
  subject: ExportSubject,
  now: Date = new Date(),
  limits: ExportLimits = DEFAULT_EXPORT_LIMITS,
  onForeign?: (section: string, n: number) => void,
): AsyncGenerator<ZipEntry, ExportSummary> {
  const sections = await readSections(source, subject.userId);
  const generated = now.toISOString();
  yield { name: "LEEME.txt", data: enc.encode(README), deflate: true };
  yield {
    name: "cuenta.json",
    data: json({ id: subject.userId, correo: subject.email, creada: subject.createdAt, ultimo_acceso: subject.lastSignInAt, metodos_de_acceso: subject.providers, verificacion_en_dos_pasos: subject.mfaEnabled }),
    deflate: true,
  };
  const profile = sections.find((s) => s.spec.section === "perfil")?.rows[0] ?? {};
  yield {
    name: "consentimientos.json",
    data: json({
      politica_de_privacidad_aceptada: profile.privacy_accepted_at ?? null,
      version_de_la_politica: profile.privacy_policy_version ?? null,
      consentimiento_comercial: profile.marketing_consent_at ?? null,
      aviso_del_asistente_aceptado: profile.assistant_notice_accepted_at ?? null,
      aviso_de_lectura_con_ia_aceptado: profile.document_ai_notice_accepted_at ?? null,
    }),
    deflate: true,
  };

  const counts: Record<string, { file: string; rows: number; truncated: boolean }> = {};
  for (const s of sections) {
    if (s.foreign > 0) onForeign?.(s.spec.section, s.foreign);
    let rows = s.rows;
    if (s.spec.section === "encargos_mensajes") {
      // El autor se expresa como «titular» o «equipo»: nunca el identificador de otra persona.
      rows = rows.map(({ author_id, ...rest }) => ({ ...rest, autor: author_id === subject.userId ? "titular" : "equipo" }));
    }
    const file = `datos/${s.spec.section}.json`;
    counts[s.spec.section] = { file, rows: rows.length, truncated: s.truncated };
    yield { name: file, data: json(rows), deflate: true };
  }
  const invoices = sections.find((s) => s.spec.section === "facturas")?.rows ?? [];
  yield { name: "datos/facturas.csv", data: enc.encode(invoicesCsv(invoices)), deflate: true };

  // Archivos del bucket: solo los de la carpeta del titular, uno a uno (memoria acotada), con tope y sin abortar por un fallo.
  const omitted: { id: string; reason: string }[] = [];
  let included = 0;
  let bytes = 0;
  const docs = sections.find((s) => s.spec.section === "documentos")?.rows ?? [];
  for (const d of docs) {
    const id = String(d.id);
    const p = typeof d.storage_path === "string" ? d.storage_path : "";
    if (!p.startsWith(subject.userId + "/") || p.includes("..")) {
      omitted.push({ id, reason: "ruta_no_valida" });
      continue;
    }
    if (included >= limits.maxFiles || bytes + Number(d.size_bytes ?? 0) > limits.maxFileBytes) {
      omitted.push({ id, reason: "limite_de_tamano" });
      continue;
    }
    let data: Uint8Array | null = null;
    try {
      data = await source.download(p);
    } catch {
      data = null;
    }
    if (!data) {
      omitted.push({ id, reason: "no_disponible" });
      continue;
    }
    if (bytes + data.byteLength > limits.maxFileBytes) {
      omitted.push({ id, reason: "limite_de_tamano" });
      continue;
    }
    bytes += data.byteLength;
    included++;
    yield { name: `documentos/${id}_${zipSafeName(String(d.original_name ?? "documento")).replace(/\//g, "_")}`, data };
  }

  const summary: ExportSummary = { sections: Object.fromEntries(Object.entries(counts).map(([k, v]) => [k, v.rows])), files: { included, omitted } };
  yield {
    name: "manifiesto.json",
    data: json({
      formato: EXPORT_FORMAT,
      generado: generated,
      titular: subject.userId,
      secciones: Object.fromEntries(Object.entries(counts).map(([k, v]) => [k, { archivo: v.file, filas: v.rows, truncada: v.truncated }])),
      documentos: { incluidos: included, no_incluidos: omitted },
      avisos: [
        ...(omitted.length ? ["Algunos archivos no se han incluido (ver documentos.no_incluidos). Escríbenos desde Contacto y te los enviamos."] : []),
        ...Object.entries(counts).filter(([, v]) => v.truncated).map(([k]) => `La sección ${k} se ha cortado por tamaño.`),
      ],
    }),
    deflate: true,
  };
  return summary;
}
