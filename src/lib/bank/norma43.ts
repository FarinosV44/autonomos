import { BANK_LIMITS, cleanBankText, isRealIsoDate, pad2, type BankMovementInput } from "./types";

/**
 * Lector de la Norma 43 / Cuaderno 43 de la AEB («Información normalizada de cuenta corriente», serie Normas y procedimientos
 * bancarios n.º 43). Función pura y determinista sobre el texto del archivo.
 *
 * Formato (registros de 80 posiciones; posiciones 1-based, entre paréntesis la longitud):
 *  - 11 Cabecera de cuenta: clave de entidad 3-6 (4), oficina 7-10 (4), n.º de cuenta 11-20 (10), fecha inicial AAMMDD 21-26 (6),
 *    fecha final AAMMDD 27-32 (6), clave debe/haber del saldo inicial 33 (1: 1 = debe/deudor, 2 = haber/acreedor), importe del
 *    saldo inicial 34-47 (14), clave de divisa 48-50 (3, código numérico ISO 4217: 978 = euro), modalidad 51 (1), nombre 52-77.
 *  - 22 Principal de movimientos: oficina de origen 7-10, fecha de operación AAMMDD 11-16, fecha valor AAMMDD 17-22, concepto
 *    común 23-24, concepto propio 25-27, clave debe/haber 28 (1 = debe/cargo, 2 = haber/abono), importe 29-42 (14), n.º de
 *    documento 43-52, referencia 1 53-64 (12), referencia 2 65-80 (16).
 *  - 23 Complementario de concepto (hasta 5 por movimiento): código de dato 3-4 (01 a 05), concepto 1 5-42 (38), concepto 2 43-80 (38).
 *  - 24 Equivalencia de importe (opcional, divisa de origen): se ignora.
 *  - 33 Final de cuenta: entidad 3-6, oficina 7-10, cuenta 11-20, n.º de apuntes debe 21-25 (5), total debe 26-39 (14), n.º de apuntes
 *    haber 40-44 (5), total haber 45-58 (14), clave del saldo final 59 (1), saldo final 60-73 (14), divisa 74-76.
 *  - 88 Final de fichero: 18 nueves en 3-20, n.º de registros 21-26 (6; sin contar el propio 88 ni el 00 de cabecera de fichero).
 *  - 00 Cabecera de fichero (solo en la edición de 2003 en inglés): se ignora.
 *  - Los importes llevan 12 enteros y 2 decimales SIN coma ni punto: «00000000012345» sería 123,45.
 *
 * Fuentes contrastadas: AEB, «Transfer of account transactions to Disk», Normas y procedimientos bancarios n.º 43, noviembre de 2003,
 * Anexo 1 (https://downloads-cdn.tryton.org/standards/aeb43.pdf), y AEB, «Información normalizada de cuenta corriente», n.º 43, junio
 * de 2012 (copia publicada por Cajamar: https://www.cajamar.es/storage/documents/1733/cuaderno-43.pdf). Las dos coinciden en los
 * registros 11, 22, 23, 33 y 88.
 *
 * NO VERIFICADO: (1) con archivos reales de bancos (los de prueba son sintéticos); (2) el siglo del AAMMDD, que la norma no define
 * (aquí siempre 20AA); (3) que cada banco rellene igual los campos libres. El lector tolera líneas más cortas de 80 (las completa
 * con espacios) y descarta lo que sobre.
 */

export interface Norma43Account {
  /** Etiqueta para reconocerla sin guardar el número entero: «···· 1234». */
  label: string;
  /** Número de cuenta completo (entidad, oficina y cuenta). Solo para casar el registro 33 con el 11; no se almacena ni se usa en la huella. */
  key: string;
  /** Entidad y 4 últimas cifras de la cuenta: lo único de la cuenta que entra en la huella (el resto permitiría recuperarla por fuerza bruta). */
  hashKey: string;
  periodFrom: string;
  periodTo: string;
  openingCents: number;
  closingCents: number;
  movements: BankMovementInput[];
  warnings: string[];
}

export type Norma43Result = { ok: true; accounts: Norma43Account[]; warnings: string[] } | { ok: false; error: string };

const RECORDS = new Set(["00", "11", "22", "23", "24", "33", "88"]);

/** ¿Parece una Norma 43? Primera línea con registro 00 u 11 y campos numéricos donde la norma los exige. */
export function looksLikeNorma43(text: string): boolean {
  const first = text
    .replace(/^﻿/, "")
    .split(/\r\n|\n|\r/)
    .find((l) => l.trim() !== "");
  if (!first || first.length > 200) return false;
  if (first.startsWith("11")) return /^\d{18}$/.test(first.slice(2, 20)) && /^\d{6}$/.test(first.slice(20, 26));
  return first.startsWith("00") && /^\d{4}/.test(first.slice(2, 6));
}

const isDigits = (s: string) => /^\d+$/.test(s);

/** Fecha AAMMDD → aaaa-mm-dd (siglo 20). null si no es una fecha real. */
function parseYymmdd(s: string): string | null {
  if (!/^\d{6}$/.test(s)) return null;
  const y = 2000 + Number(s.slice(0, 2));
  const m = Number(s.slice(2, 4));
  const d = Number(s.slice(4, 6));
  return isRealIsoDate(y, m, d) ? `${y}-${pad2(m)}-${pad2(d)}` : null;
}

/** Importe de 14 posiciones con 2 decimales implícitos → céntimos. */
function parseAmount14(s: string): number | null {
  if (!/^\d{14}$/.test(s)) return null;
  const n = Number(s);
  return Number.isSafeInteger(n) ? n : null;
}

const currencyOk = (s: string) => s === "978" || s.toUpperCase() === "EUR";

interface Open {
  account: Norma43Account;
  debitCount: number;
  creditCount: number;
  debitCents: number;
  creditCents: number;
  /** Movimiento abierto: recibe los registros 23. null tras un movimiento ignorado o antes del primero. */
  last: BankMovementInput | null;
  /** Hay un 22 desde la cabecera (aunque se ignorase): los 23 sin movimiento delante son un error. */
  sawMovement: boolean;
  complements: number;
  conceptParts: string[];
  references: string[];
}

export function parseNorma43(input: string): Norma43Result {
  const text = input.replace(/^﻿/, "");
  if (text.includes("\0")) return { ok: false, error: "El archivo no parece una Norma 43 de texto." };
  const lines = text.split(/\r\n|\n|\r/);
  const accounts: Norma43Account[] = [];
  const warnings: string[] = [];
  let cur: Open | null = null;
  let records = 0;
  let total = 0;
  let sawEnd = false;

  const fail = (line: number, msg: string): Norma43Result => ({ ok: false, error: `Línea ${line}: ${msg}` });
  const closeMovement = () => {
    if (!cur?.last) return;
    const m = cur.last;
    m.reference = cleanBankText(cur.references.join(" "), BANK_LIMITS.maxReferenceChars);
    m.concept = cleanBankText(cur.conceptParts.join(" "), BANK_LIMITS.maxConceptChars) || m.reference;
    cur.last = null;
    cur.conceptParts = [];
    cur.references = [];
  };

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i];
    if (raw.trim() === "") continue;
    const line = i + 1;
    if (raw.length > 200) return fail(line, "es demasiado larga: no parece una Norma 43 (registros de 80 posiciones).");
    const rec = raw.padEnd(80, " ").slice(0, 80);
    const code = rec.slice(0, 2);
    if (!RECORDS.has(code)) return fail(line, `el registro «${cleanBankText(code, 4)}» es desconocido: no parece una Norma 43.`);
    if (sawEnd) return fail(line, "hay registros después del final de fichero (88).");
    if (code === "88") sawEnd = true;
    else if (code !== "00") records += 1;

    if (code === "00") continue;

    if (code === "88") {
      if (cur) return fail(line, "el final de fichero (88) llega con una cuenta sin cerrar (falta el 33).");
      if (!/^9{18}$/.test(rec.slice(2, 20))) return fail(line, "el final de fichero (88) debe llevar 18 nueves.");
      const declared = rec.slice(20, 26);
      if (isDigits(declared) && Number(declared) !== records) warnings.push("El número de registros del final de fichero (88) no coincide con los leídos: revisa que el archivo esté completo.");
      continue;
    }

    if (code === "11") {
      if (cur) return fail(line, "empieza una cuenta (11) sin cerrar la anterior (33).");
      if (accounts.length >= BANK_LIMITS.maxAccounts) return fail(line, `el archivo tiene más de ${BANK_LIMITS.maxAccounts} cuentas.`);
      const entity = rec.slice(2, 6);
      const office = rec.slice(6, 10);
      const account = rec.slice(10, 20);
      const from = parseYymmdd(rec.slice(20, 26));
      const to = parseYymmdd(rec.slice(26, 32));
      const sign = rec[32];
      const opening = parseAmount14(rec.slice(33, 47));
      const currency = rec.slice(47, 50);
      if (!isDigits(entity) || !isDigits(office) || !isDigits(account)) return fail(line, "la entidad, la oficina o el número de cuenta no son numéricos.");
      if (!from || !to) return fail(line, "las fechas de la cabecera de cuenta no son válidas (AAMMDD).");
      if (from > to) return fail(line, "la fecha inicial es posterior a la final.");
      if (sign !== "1" && sign !== "2") return fail(line, "la clave debe/haber del saldo inicial debe ser 1 o 2.");
      if (opening === null) return fail(line, "el saldo inicial no es un importe de 14 cifras.");
      if (!currencyOk(currency)) return fail(line, `la divisa «${cleanBankText(currency, 4)}» no es el euro (978): solo se admiten cuentas en euros.`);
      cur = {
        account: {
          label: `···· ${account.slice(-4)}`,
          key: entity + office + account,
          hashKey: entity + account.slice(-4),
          periodFrom: from,
          periodTo: to,
          openingCents: sign === "1" ? -opening : opening,
          closingCents: 0,
          movements: [],
          warnings: [],
        },
        debitCount: 0,
        creditCount: 0,
        debitCents: 0,
        creditCents: 0,
        last: null,
        sawMovement: false,
        complements: 0,
        conceptParts: [],
        references: [],
      };
      continue;
    }

    if (!cur) return fail(line, `el registro ${code} aparece fuera de una cuenta (falta el 11).`);

    if (code === "22") {
      closeMovement();
      const booking = parseYymmdd(rec.slice(10, 16));
      const value = parseYymmdd(rec.slice(16, 22));
      const sign = rec[27];
      const amount = parseAmount14(rec.slice(28, 42));
      if (!booking || !value) return fail(line, "la fecha de operación o la fecha valor no son válidas (AAMMDD).");
      if (sign !== "1" && sign !== "2") return fail(line, "la clave debe/haber del movimiento debe ser 1 (cargo) o 2 (abono).");
      if (amount === null) return fail(line, "el importe del movimiento no es de 14 cifras.");
      if (amount > BANK_LIMITS.maxAbsCents) return fail(line, "el importe supera el máximo admitido.");
      cur.sawMovement = true;
      cur.complements = 0;
      if (sign === "1") {
        cur.debitCount += 1;
        cur.debitCents += amount;
      } else {
        cur.creditCount += 1;
        cur.creditCents += amount;
      }
      if (amount === 0) {
        cur.account.warnings.push(`Línea ${line}: movimiento con importe cero; se ha ignorado.`);
        continue;
      }
      if (total + cur.account.movements.length >= BANK_LIMITS.maxMovements) return fail(line, `el archivo tiene más de ${BANK_LIMITS.maxMovements} movimientos. Divídelo por periodos.`);
      const m: BankMovementInput = { line, bookingDate: booking, valueDate: value, amountCents: sign === "1" ? -amount : amount, concept: "", reference: "" };
      cur.account.movements.push(m);
      cur.last = m;
      // Referencias 1 y 2 (campos libres del banco). Un bloque de ceros no es una referencia.
      cur.references = [rec.slice(52, 64), rec.slice(64, 80)].map((s) => s.trim()).filter((s) => s !== "" && !/^0+$/.test(s));
      cur.conceptParts = [];
      continue;
    }

    if (code === "23") {
      if (!cur.sawMovement) return fail(line, "el registro 23 aparece antes de ningún movimiento (22).");
      if (!/^0[1-5]$/.test(rec.slice(2, 4))) return fail(line, "el código de dato del registro 23 debe ser 01 a 05.");
      cur.complements += 1;
      if (cur.complements > 5) return fail(line, "un movimiento no puede tener más de 5 registros complementarios (23).");
      if (cur.last) {
        for (const part of [rec.slice(4, 42), rec.slice(42, 80)]) {
          const t = part.trim();
          if (t !== "") cur.conceptParts.push(t);
        }
      }
      continue;
    }

    if (code === "24") continue;

    if (code === "33") {
      closeMovement();
      if (rec.slice(2, 20) !== cur.account.key) return fail(line, "el final de cuenta (33) no corresponde a la cuenta abierta (11).");
      const dCount = rec.slice(20, 25);
      const dTotal = parseAmount14(rec.slice(25, 39));
      const hCount = rec.slice(39, 44);
      const hTotal = parseAmount14(rec.slice(44, 58));
      const sign = rec[58];
      const closing = parseAmount14(rec.slice(59, 73));
      if (!isDigits(dCount) || !isDigits(hCount) || dTotal === null || hTotal === null) return fail(line, "los totales del final de cuenta no son numéricos.");
      if (sign !== "1" && sign !== "2") return fail(line, "la clave del saldo final debe ser 1 o 2.");
      if (closing === null) return fail(line, "el saldo final no es un importe de 14 cifras.");
      cur.account.closingCents = sign === "1" ? -closing : closing;
      if (Number(dCount) !== cur.debitCount || Number(hCount) !== cur.creditCount || dTotal !== cur.debitCents || hTotal !== cur.creditCents) {
        cur.account.warnings.push("Los totales del final de cuenta (33) no coinciden con los movimientos leídos: revisa que el archivo esté completo.");
      }
      if (cur.account.openingCents + cur.creditCents - cur.debitCents !== cur.account.closingCents) {
        cur.account.warnings.push("El saldo inicial más los movimientos no da el saldo final: revisa que el archivo esté completo.");
      }
      accounts.push(cur.account);
      total += cur.account.movements.length;
      cur = null;
      continue;
    }

  }

  if (cur) return { ok: false, error: "El archivo termina con una cuenta sin cerrar (falta el registro 33)." };
  if (accounts.length === 0) return { ok: false, error: "No se ha encontrado ninguna cuenta en el archivo: no parece una Norma 43." };
  if (total === 0) return { ok: false, error: "El extracto no tiene movimientos." };
  if (!sawEnd) warnings.push("Falta el registro final de fichero (88); se han leído las cuentas que había.");
  for (const a of accounts) for (const w of a.warnings) warnings.push(`${a.label}: ${w}`);
  return { ok: true, accounts, warnings };
}
