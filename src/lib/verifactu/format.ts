/**
 * Formatos de los campos de un registro VERI*FACTU. Funciones puras: ni red, ni base de datos, ni reloj (el instante se recibe).
 * Fuentes (consultadas el 03/12/2026, ver docs/VERIFACTU.md): esquema SuministroInformacion.xsd de la AEAT (tipos `fecha`,
 * `ImporteSgn12.2Type`, `Tipo2.2Type`, `TextoIDFacturaType`, `NIFType`) y documento «Validaciones» v1.2.2 (NumSerieFactura).
 */
import { checkSpanishTaxId } from "@/lib/tax-id";

export type VerifactuErrorCode =
  | "invalid_amount"
  | "amount_out_of_range"
  | "invalid_date"
  | "date_before_verifactu"
  | "date_in_future"
  | "invalid_instant"
  | "invalid_text"
  | "text_required"
  | "text_too_long"
  | "invalid_num_serie"
  | "invalid_series"
  | "invalid_nif"
  | "invalid_hash"
  | "invalid_rate"
  | "invalid_breakdown"
  | "inconsistent_quota"
  | "invalid_invoice_type"
  | "recipient_required"
  | "recipient_not_allowed"
  | "simplified_over_limit"
  | "negative_amount_requires_rectification"
  | "invalid_sif";

/** Error de validación de un registro. `field` dice qué campo falla; nunca lleva el valor (puede ser un dato personal). */
export class VerifactuError extends Error {
  constructor(
    readonly code: VerifactuErrorCode,
    readonly field: string,
  ) {
    super(`${code}: ${field}`);
    this.name = "VerifactuError";
  }
}

/** Máximo de `ImporteSgn12.2Type`: 12 cifras enteras y 2 decimales. */
const MAX_ABS_CENTS = 99_999_999_999_999;

/**
 * Céntimos enteros → importe del XML con punto decimal y siempre dos decimales («123.40», «-5.00»). La especificación de la
 * huella admite uno o dos decimales indistintamente; se usan siempre dos para que XML, huella y QR digan lo mismo.
 */
export function centsToAmount(cents: number, field = "importe"): string {
  if (!Number.isSafeInteger(cents)) throw new VerifactuError("invalid_amount", field);
  if (Math.abs(cents) > MAX_ABS_CENTS) throw new VerifactuError("amount_out_of_range", field);
  const abs = Math.abs(cents);
  const s = `${Math.trunc(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
  return cents < 0 ? `-${s}` : s;
}

/** Tipo impositivo en tanto por ciento (21, 10, 7.5) → `Tipo2.2Type` con dos decimales («21.00», «7.50»). */
export function rateToXml(rate: number, field = "TipoImpositivo"): string {
  const hundredths = Math.round(rate * 100);
  if (!Number.isFinite(rate) || rate < 0 || Math.abs(rate * 100 - hundredths) > 1e-6 || hundredths > 99_999) throw new VerifactuError("invalid_rate", field);
  return `${Math.trunc(hundredths / 100)}.${String(hundredths % 100).padStart(2, "0")}`;
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Fecha ISO (aaaa-mm-dd) válida en el calendario → `fecha` del XSD (dd-mm-aaaa). */
export function isoDateToAeat(iso: string, field = "fecha"): string {
  const m = ISO_DATE.exec(iso);
  if (!m) throw new VerifactuError("invalid_date", field);
  const [, y, mo, d] = m;
  const t = new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d)));
  if (t.getUTCFullYear() !== Number(y) || t.getUTCMonth() !== Number(mo) - 1 || t.getUTCDate() !== Number(d)) throw new VerifactuError("invalid_date", field);
  return `${d}-${mo}-${y}`;
}

/** dd-mm-aaaa → aaaa-mm-dd (para guardar la fecha en una columna `date`). */
export function aeatDateToIso(aeat: string, field = "fecha"): string {
  const m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(aeat);
  if (!m) throw new VerifactuError("invalid_date", field);
  const iso = `${m[3]}-${m[2]}-${m[1]}`;
  isoDateToAeat(iso, field);
  return iso;
}

/** Zona horaria con la que se expresa la fecha, hora y huso de generación del registro (España peninsular). */
export const DEFAULT_TIME_ZONE = "Europe/Madrid";

function localParts(instant: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(instant);
  const g = (k: string) => Number(parts.find((p) => p.type === k)!.value);
  return { y: g("year"), mo: g("month"), d: g("day"), h: g("hour"), mi: g("minute"), s: g("second") };
}

const p2 = (n: number) => String(n).padStart(2, "0");

/**
 * Instante → `FechaHoraHusoGenRegistro` (xs:dateTime con el desfase del huso, sin milisegundos), p. ej.
 * «2024-01-01T19:20:30+01:00». El desfase es el real de ese instante en `timeZone` (CET +01:00 o CEST +02:00 en Madrid).
 */
export function fechaHoraHuso(instant: Date, timeZone = DEFAULT_TIME_ZONE): string {
  const t = instant.getTime();
  if (!Number.isFinite(t)) throw new VerifactuError("invalid_instant", "FechaHoraHusoGenRegistro");
  const whole = new Date(Math.floor(t / 1000) * 1000);
  const p = localParts(whole, timeZone);
  const offsetMin = Math.round((Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s) - whole.getTime()) / 60000);
  const sign = offsetMin < 0 ? "-" : "+";
  const abs = Math.abs(offsetMin);
  return `${String(p.y).padStart(4, "0")}-${p2(p.mo)}-${p2(p.d)}T${p2(p.h)}:${p2(p.mi)}:${p2(p.s)}${sign}${p2(Math.trunc(abs / 60))}:${p2(abs % 60)}`;
}

/** Fecha local (aaaa-mm-dd) de un instante en `timeZone`. */
export function localIsoDate(instant: Date, timeZone = DEFAULT_TIME_ZONE): string {
  const p = localParts(instant, timeZone);
  return `${String(p.y).padStart(4, "0")}-${p2(p.mo)}-${p2(p.d)}`;
}

/** Caracteres prohibidos en XML 1.0 (controles salvo tabulador y saltos de línea, sustitutos sueltos, U+FFFE/U+FFFF). */
// eslint-disable-next-line no-control-regex
const XML_FORBIDDEN = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

/**
 * Texto libre de un campo `TextMaxNType`: sin espacios al principio ni al final (así coincide con lo que entra en la huella),
 * sin caracteres que el XML no admite y con la longitud máxima del XSD contada en caracteres.
 */
export function cleanText(value: string | null | undefined, max: number, field: string): string {
  const v = String(value ?? "").trim();
  if (!v) throw new VerifactuError("text_required", field);
  if (XML_FORBIDDEN.test(v)) throw new VerifactuError("invalid_text", field);
  if ([...v].length > max) throw new VerifactuError("text_too_long", field);
  return v;
}

/**
 * NumSerieFactura: 1 a 60 caracteres ASCII imprimibles (32 a 126) sin comillas dobles ni simples, «<», «>» ni «=»
 * (Validaciones v1.2.2, apartado 3.1.3.1). El QR exige además ASCII 32-126.
 */
export function cleanNumSerie(value: string | null | undefined, field = "NumSerieFactura"): string {
  const v = String(value ?? "").trim();
  if (!v) throw new VerifactuError("text_required", field);
  if (v.length > 60) throw new VerifactuError("text_too_long", field);
  if (!/^[\x20-\x7E]+$/.test(v) || /["'<>=]/.test(v)) throw new VerifactuError("invalid_num_serie", field);
  return v;
}

/**
 * Serie y número de una factura de `public.invoices` → NumSerieFactura («A-2026-0001»; sin serie, solo el número). El separador es
 * «-», el mismo del CSV del libro. Para que la unión no sea ambigua la SERIE no puede contener «-» (el número sí, p. ej.
 * «2026-0001»): con «A-B» + «1» y «A» + «B-1» saldría el mismo identificador. La base de datos aplica la misma regla.
 */
export function numSerieFactura(series: string | null | undefined, number: string | null | undefined): string {
  const serie = String(series ?? "").trim();
  if (serie.includes("-")) throw new VerifactuError("invalid_series", "series");
  return cleanNumSerie([serie, String(number ?? "").trim()].filter(Boolean).join("-"));
}

/** NIF español de 9 caracteres con su control correcto (`NIFType`). */
export function cleanNif(value: string | null | undefined, field = "NIF"): string {
  const check = checkSpanishTaxId(value);
  if (!check.valid || check.normalized.length !== 9) throw new VerifactuError("invalid_nif", field);
  return check.normalized;
}

/** Huella SHA-256: 64 caracteres hexadecimales en mayúsculas. */
export function cleanHash(value: string, field = "Huella"): string {
  if (!/^[0-9A-F]{64}$/.test(value)) throw new VerifactuError("invalid_hash", field);
  return value;
}
