/**
 * Minimización de datos antes de enviar texto al proveedor de IA: oculta identificadores personales que el usuario
 * pegue por descuido (DNI/NIE/NIF, IBAN y cuentas, correo y teléfono). Determinista: el mismo texto da siempre el mismo
 * resultado, así el historial que se reenvía no cambia entre turnos (la caché de prompts depende de ello).
 *
 * Se aceptan los separadores habituales entre cifras (espacio, punto, guion). Ante la duda se oculta: un falso positivo
 * solo cambia una cifra por una etiqueta; un falso negativo envía un dato personal.
 */

/** Separador entre grupos de cifras: espacio (también no separable), tabulador, punto o guion; nunca un salto de línea. */
const SEP = "[ \t\u00a0.-]";
/** Letras de control del DNI/NIE en orden (resto de dividir entre 23). */
const DNI_LETTERS = "TRWAGMYFPDXBNJZSQVHLCKE";

interface Rule {
  re: RegExp;
  label: string;
  /** Comprobación extra sobre la coincidencia y sus grupos. */
  accept?: (m: string, groups: string[]) => boolean;
}

const RULES: Rule[] = [
  // Correo antes que nada: un DNI dentro de una dirección se oculta junto con ella.
  { re: /[A-Z0-9._%+-]+@[A-Z0-9.-]+[.][A-Z]{2,}/gi, label: "[correo oculto]" },
  // IBAN español: ES, 2 cifras de control y 20 cifras con cualquier agrupación.
  { re: new RegExp(`(?<![A-Z0-9])ES${SEP}?[0-9]{2}(?:${SEP}?[0-9]){20}(?!${SEP}?[0-9])`, "gi"), label: "[IBAN oculto]" },
  // IBAN de otros países en mayúsculas (al menos 10 cifras).
  { re: /\b[A-Z]{2}[0-9]{2}(?: ?[A-Z0-9]{4}){3,7}(?: ?[A-Z0-9]{1,3})?\b/g, label: "[IBAN oculto]", accept: (m) => (m.match(/[0-9]/g) ?? []).length >= 10 },
  // Cuenta (CCC de 20 cifras) o IBAN sin prefijo: de 20 a 24 cifras seguidas con cualquier agrupación.
  { re: new RegExp(`(?<![A-Z0-9]|[0-9]${SEP})[0-9](?:${SEP}?[0-9]){19,23}(?!${SEP}?[0-9])`, "gi"), label: "[cuenta bancaria oculta]" },
  // NIE: X, Y o Z, 7 cifras y letra de control.
  { re: new RegExp(`(?<![A-Z0-9])([XYZ])${SEP}?([0-9]{7})(${SEP}?)([A-Z])(?![A-Z0-9])`, "gi"), label: "[DNI/NIF oculto]", accept: (_m, g) => controlOk(g[0], g[1], g[2], g[3]) },
  // DNI y NIF de persona física: 8 cifras (también 12.345.678) y letra de control.
  { re: new RegExp(`(?<![A-Z0-9.])([0-9]{2}[ .]?[0-9]{3}[ .]?[0-9]{3})(${SEP}?)([A-Z])(?![A-Z0-9])`, "gi"), label: "[DNI/NIF oculto]", accept: (_m, g) => controlOk("", g[0], g[1], g[2]) },
  // NIF de entidad (antiguo CIF): letra de forma jurídica, 7 cifras y control (cifra o letra A-J).
  { re: new RegExp(`(?<![A-Z0-9])[ABCDEFGHJNPQRSUVW]${SEP}?[0-9]{7}-?[0-9A-J](?![A-Z0-9])`, "gi"), label: "[DNI/NIF oculto]" },
  // Teléfono español: +34 o 0034 opcional y 9 cifras que empiezan por 6, 7, 8 o 9, con cualquier agrupación.
  { re: new RegExp(`(?<![A-Z0-9+]|[0-9]${SEP})(?:(?:[+]|00)[ \u00a0]?34${SEP}?)?[6789](?:${SEP}?[0-9]){8}(?!${SEP}?[0-9])`, "gi"), label: "[teléfono oculto]" },
];

/**
 * Letra de control de DNI o NIE. Si va pegada a las cifras (o con guion o punto) basta con que sea una letra posible:
 * se oculta aunque esté mal escrita. Si va separada por un espacio, debe ser la letra correcta, para no confundir
 * «12345678 y …» o «… a» con un documento.
 */
function controlOk(niePrefix: string, digits: string, sep: string, letter: string): boolean {
  const upper = letter.toUpperCase();
  if (DNI_LETTERS.indexOf(upper) === -1) return false;
  if (["", ".", "-"].includes(sep)) return true;
  let lead = "";
  if (niePrefix) lead = String("XYZ".indexOf(niePrefix.toUpperCase()));
  const n = Number(lead + digits.replace(/[^0-9]/g, ""));
  if (Number.isSafeInteger(n) === false) return false;
  return DNI_LETTERS[n % 23] === upper;
}

/** Grupos de una coincidencia de String.replace: los argumentos de texto hasta la posición (el primer número). */
function groupsOf(rest: unknown[]): string[] {
  const groups: string[] = [];
  for (const g of rest) {
    if (typeof g === "number") break;
    groups.push(typeof g === "string" ? g : "");
  }
  return groups;
}

export function redactPersonalData(text: string): { text: string; redacted: boolean } {
  let out = text;
  let redacted = false;
  for (const rule of RULES) {
    out = out.replace(rule.re, (m: string, ...rest: unknown[]) => {
      if (rule.accept && !rule.accept(m, groupsOf(rest))) return m;
      redacted = true;
      return rule.label;
    });
  }
  return { text: out, redacted };
}
