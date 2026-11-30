/**
 * Interpreta un importe escrito como lo escribe una persona en España.
 * "1.234,56" → 1234.56 · "1234,56" → 1234.56 · "1.234" → 1234 · "36.000" → 36000
 * "12.5" → 12.5 · "-50,00 €" → -50. Devuelve null si no es un número reconocible.
 */
export function parseEsNumber(raw: string): number | null {
  const s = raw.trim().replace(/[\s €]/g, "");
  if (!s) return null;
  let normalized: string | null = null;
  if (s.includes(",")) {
    if (/^-?[1-9]\d{0,2}(\.\d{3})+(,\d+)?$/.test(s) || /^-?\d+(,\d+)?$/.test(s)) normalized = s.replace(/\./g, "").replace(",", ".");
  } else if (/^-?[1-9]\d{0,2}(\.\d{3})+$/.test(s)) {
    normalized = s.replace(/\./g, ""); // punto como separador de miles
  } else if (/^-?\d+(\.\d+)?$/.test(s)) {
    normalized = s;
  }
  if (normalized === null) return null;
  const n = Number(normalized);
  return Number.isFinite(n) ? n : null;
}
