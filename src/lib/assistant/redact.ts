/**
 * Minimización de datos antes de enviar texto al proveedor de IA: oculta identificadores personales que el usuario
 * pegue por descuido (DNI/NIE/NIF, IBAN, correo y teléfono). Determinista: el mismo texto da siempre el mismo
 * resultado, así el historial que se reenvía no cambia entre turnos (la caché de prompts depende de ello).
 */

interface Rule {
  re: RegExp;
  label: string;
  /** Comprobación extra sobre la coincidencia (p. ej. un IBAN debe tener muchas cifras). */
  accept?: (m: string) => boolean;
}

const RULES: Rule[] = [
  // Correo antes que nada: un DNI dentro de una dirección se oculta junto con ella.
  { re: /[A-Z0-9._%+-]+@[A-Z0-9.-]+[.][A-Z]{2,}/gi, label: "[correo oculto]" },
  // IBAN español (ES + 22 cifras, con o sin espacios o guiones) y de otros países en mayúsculas (al menos 10 cifras).
  { re: /\bES[0-9]{2}(?:[ -]?[0-9]{4}){5}\b/gi, label: "[IBAN oculto]" },
  { re: /\b[A-Z]{2}[0-9]{2}(?:[ ]?[A-Z0-9]{4}){3,7}(?:[ ]?[A-Z0-9]{1,3})?\b/g, label: "[IBAN oculto]", accept: (m) => (m.match(/[0-9]/g) ?? []).length >= 10 },
  // DNI y NIF de persona física: 8 cifras y letra de control (sin I, Ñ, O ni U).
  { re: /\b[0-9]{8}-?[A-HJ-NP-TV-Z]\b/gi, label: "[DNI/NIF oculto]" },
  // NIE: X, Y o Z, 7 cifras y letra.
  { re: /\b[XYZ]-?[0-9]{7}-?[A-HJ-NP-TV-Z]\b/gi, label: "[DNI/NIF oculto]" },
  // NIF de entidad (antiguo CIF): letra de forma jurídica, 7 cifras y control. Solo en mayúsculas.
  { re: /\b[ABCDEFGHJNPQRSUVW]-?[0-9]{7}-?[0-9A-J]\b/g, label: "[DNI/NIF oculto]" },
  // Teléfono español: +34 opcional y 9 cifras que empiezan por 6, 7, 8 o 9 (seguidas o en grupos 3-3-3 / 3-2-2-2).
  { re: /(?:[+]34[ ]?)?\b[6789][0-9]{2}(?:[ ]?[0-9]{3}[ ]?[0-9]{3}|[ ][0-9]{2}[ ][0-9]{2}[ ][0-9]{2})\b/g, label: "[teléfono oculto]" },
];

export function redactPersonalData(text: string): { text: string; redacted: boolean } {
  let out = text;
  let redacted = false;
  for (const rule of RULES) {
    out = out.replace(rule.re, (m) => {
      if (rule.accept && !rule.accept(m)) return m;
      redacted = true;
      return rule.label;
    });
  }
  return { text: out, redacted };
}
