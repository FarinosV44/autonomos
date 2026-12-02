/**
 * Nombre de archivo que se guarda junto al extracto. Muchos bancos titulan la descarga con el IBAN o el número de cuenta, y el
 * nombre es un dato personal que no hace falta: se quita la ruta y los caracteres de control y se enmascara todo IBAN español y
 * toda tirada de 8 o más cifras, dejando «····» y las 4 últimas (igual que la etiqueta de cuenta). Las fechas con separadores
 * («2026-11-30») no se tocan: no llegan a 8 cifras seguidas.
 */

const MAX_LENGTH = 120;
/** IBAN español: «ES» + 2 dígitos de control + 20 cifras, con espacios, guiones o guiones bajos opcionales entre ellas. */
const IBAN_ES = /(?<![A-Za-z0-9])ES\d{2}(?:[ _-]?\d){20}(?!\d)/gi;
const LONG_DIGITS = /\d{8,}/g;

const last4 = (s: string) => s.replace(/\D/g, "").slice(-4);

export function safeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  const cleaned = base.replace(/[\u0000-\u001f\u007f-\u009f]+/g, " ").trim();
  const masked = cleaned.replace(IBAN_ES, (m) => `····${last4(m)}`).replace(LONG_DIGITS, (m) => `····${last4(m)}`);
  return masked.slice(0, MAX_LENGTH).trim() || "extracto";
}
