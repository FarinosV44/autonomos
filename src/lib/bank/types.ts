/**
 * Movimientos bancarios leídos de un extracto (Norma 43 o CSV). Solo datos: sin I/O ni reloj.
 *
 * Signo del importe, igual que en la cuenta del cliente: ABONO (haber, entra dinero) = positivo; CARGO (debe, sale dinero) =
 * negativo. Importes en céntimos enteros.
 */
export interface BankMovementInput {
  /** Línea del archivo (1-based) de la que sale; para los mensajes de error. */
  line: number;
  /** Fecha de operación (asiento), aaaa-mm-dd. */
  bookingDate: string;
  /** Fecha valor, aaaa-mm-dd. Es la que se usa como fecha de cobro o de pago. */
  valueDate: string;
  amountCents: number;
  /** Texto libre del banco (concepto), ya limpio de caracteres de control y recortado. */
  concept: string;
  /** Referencias del banco (N43: referencia 1 y 2), ya limpias. */
  reference: string;
}

export const BANK_LIMITS = {
  /** Tamaño máximo del archivo. El cuerpo de una acción de servidor admite 1 MB; se deja margen para el resto del formulario. */
  maxBytes: 600_000,
  /** Movimientos por archivo. */
  maxMovements: 3000,
  /** Cuentas por archivo Norma 43. */
  maxAccounts: 10,
  maxConceptChars: 500,
  maxReferenceChars: 100,
  /** Importe máximo por movimiento: 100 M€ en céntimos (el mismo tope que la base de datos). */
  maxAbsCents: 10_000_000_000,
} as const;

/** Quita caracteres de control, junta espacios y recorta. El texto de un banco no se interpreta nunca como nada más que texto. */
export function cleanBankText(raw: string, max: number): string {
  // eslint-disable-next-line no-control-regex
  const s = raw.replace(/[\u0000-\u001f\u007f-\u009f]+/g, " ").replace(/\s+/g, " ").trim();
  return s.length > max ? s.slice(0, max).trimEnd() : s;
}

/** aaaa-mm-dd real (no 2026-02-30). */
export function isRealIsoDate(y: number, m: number, d: number): boolean {
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export const pad2 = (n: number) => String(n).padStart(2, "0");
