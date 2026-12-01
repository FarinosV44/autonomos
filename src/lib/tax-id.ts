/**
 * NIF español: DNI, NIE, NIF de entidad (antiguo CIF) y NIF especiales (K, L, M), con su dígito o letra de control
 * (Orden EHA/451/2008 y Real Decreto 1065/2007, art. 18 a 23). Función pura: no consulta ningún censo; un NIF con el
 * control correcto puede no existir.
 */

const DNI_LETTERS = "TRWAGMYFPDXBNJZSQVHLCKE";
const ENTITY_LETTERS = "ABCDEFGHJNPQRSUVW";
/** Entidades cuyo control es siempre una letra (y las que siempre llevan cifra). El resto admite cualquiera. */
const LETTER_CONTROL = "KLMNPQRSW";
const DIGIT_CONTROL = "ABEH";

export type TaxIdKind = "dni" | "nie" | "entidad" | "especial";

export interface TaxIdCheck {
  valid: boolean;
  kind: TaxIdKind | null;
  /** Sin espacios, puntos ni guiones, en mayúsculas y sin el prefijo «ES» del NIF-IVA. */
  normalized: string;
}

export function normalizeTaxId(raw: string | null | undefined): string {
  const s = String(raw ?? "")
    .toUpperCase()
    .replace(/[\s.\-/]/g, "");
  return s.startsWith("ES") && s.length === 11 ? s.slice(2) : s;
}

function entityControl(digits: string): { digit: string; letter: string } {
  let sum = 0;
  for (let i = 0; i < 7; i++) {
    const n = Number(digits[i]);
    if (i % 2 === 1) sum += n;
    else {
      const d = n * 2;
      sum += Math.floor(d / 10) + (d % 10);
    }
  }
  const c = (10 - (sum % 10)) % 10;
  return { digit: String(c), letter: "JABCDEFGHI"[c] };
}

export function checkSpanishTaxId(raw: string | null | undefined): TaxIdCheck {
  const normalized = normalizeTaxId(raw);
  const fail = { valid: false, kind: null, normalized };
  if (/^[0-9]{8}[A-Z]$/.test(normalized)) {
    const ok = DNI_LETTERS[Number(normalized.slice(0, 8)) % 23] === normalized[8];
    return ok ? { valid: true, kind: "dni", normalized } : fail;
  }
  if (/^[XYZ][0-9]{7}[A-Z]$/.test(normalized)) {
    const n = Number(String("XYZ".indexOf(normalized[0])) + normalized.slice(1, 8));
    return DNI_LETTERS[n % 23] === normalized[8] ? { valid: true, kind: "nie", normalized } : fail;
  }
  if (/^[A-Z][0-9]{7}[0-9A-J]$/.test(normalized)) {
    const first = normalized[0];
    const special = "KLM".includes(first);
    if (!special && !ENTITY_LETTERS.includes(first)) return fail;
    const { digit, letter } = entityControl(normalized.slice(1, 8));
    const control = normalized[8];
    const ok = LETTER_CONTROL.includes(first) ? control === letter : DIGIT_CONTROL.includes(first) ? control === digit : control === digit || control === letter;
    return ok ? { valid: true, kind: special ? "especial" : "entidad", normalized } : fail;
  }
  return fail;
}

/** ¿Parece un NIF-IVA de otro país de la UE (prefijo de país y de 2 a 13 caracteres)? Solo la forma, sin control. */
export function looksLikeEuVatId(raw: string | null | undefined): boolean {
  const s = String(raw ?? "").toUpperCase().replace(/[\s.\-]/g, "");
  return /^(AT|BE|BG|CY|CZ|DE|DK|EE|EL|FI|FR|HR|HU|IE|IT|LT|LU|LV|MT|NL|PL|PT|RO|SE|SI|SK|XI)[0-9A-Z]{2,13}$/.test(s);
}
