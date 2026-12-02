import { normaliseText } from "./text";

/**
 * Emparejamiento de movimientos del banco con facturas pendientes. Determinista: sin reloj, sin azar y con desempates por
 * clave fija, de modo que los mismos datos dan siempre las mismas propuestas en el mismo orden. NUNCA aplica nada: solo propone.
 *
 * Qué se compara:
 *  - IMPORTE (obligatorio): el movimiento debe valer EXACTAMENTE lo que falta por cobrar o pagar. Un cobro (abono, positivo)
 *    solo casa con una factura emitida pendiente y un pago (cargo, negativo) solo con una recibida pendiente. `total_cents` ya
 *    es el neto tras la retención (base + IVA − retención), que es lo que se mueve por el banco.
 *  - CONCEPTO: número de factura (con la serie si la hay), NIF y nombre de la contraparte dentro del concepto del banco.
 *  - FECHA: cercanía de la fecha valor al vencimiento (o, sin vencimiento, a la emisión). Un movimiento anterior a la factura
 *    resta puntos.
 *
 * Puntuación (0-100, suma con tope):
 *    importe exacto 40 · número de factura 35 (completo) o 20 (solo la parte numérica) · NIF 20 · nombre 12 (todo) o 6 (parte)
 *    · fecha hasta 10 (≤ 3 días del vencimiento 10, ≤ 10 días 7, ≤ 30 días 4; sin vencimiento 3 si cobra/paga de 0 a 60 días de
 *    la emisión) · −15 si la fecha valor es más de 7 días anterior a la emisión.
 *  Confianza: alta ≥ 70, media ≥ 55, baja el resto. Solo se proponen pares de 40 o más (el importe exacto por sí solo).
 *  Ambigua: si otro candidato (otra factura para el mismo movimiento, u otro movimiento para la misma factura) queda a 5 puntos
 *    o menos, la propuesta lo dice y nunca se considera de confianza alta. También lo es si el rival es de la MISMA contraparte
 *    (mismo NIF o mismo nombre) y la diferencia de puntuación sale solo de la fecha (facturas recurrentes: la iguala de octubre
 *    pagada tarde frente a la de noviembre), por grande que sea esa diferencia.
 *  Un movimiento y una factura solo aparecen en una propuesta (reparto voraz por puntuación, con desempate fijo).
 *
 * Límites de coste (el número de facturas y movimientos lo decide el usuario): solo se puntúan los movimientos cuyo importe
 * tenga como mucho MAX_CANDIDATES_PER_AMOUNT facturas candidatas (con más, casi cualquier elección sería adivinar) y, en total,
 * MAX_SCORED_PAIRS parejas. Lo que se deja sin puntuar se devuelve en `skippedTooMany` y `skippedBudget` para avisar a la persona.
 */

export interface MatchMovement {
  id: string;
  valueDate: string;
  amountCents: number;
  concept: string;
  reference?: string | null;
}

export interface MatchInvoice {
  id: string;
  direction: "issued" | "received";
  series?: string | null;
  number: string | null;
  issueDate: string;
  dueDate: string | null;
  counterpartyName: string | null;
  counterpartyTaxId: string | null;
  /** Lo que falta por cobrar o pagar (total de la factura, ya neto de retención). */
  totalCents: number;
}

export type Confidence = "alta" | "media" | "baja";

export interface Alternative {
  invoiceId: string;
  score: number;
}

export interface Proposal {
  movementId: string;
  invoiceId: string;
  score: number;
  confidence: Confidence;
  /** Motivos legibles, en el orden en que suman. */
  reasons: string[];
  ambiguous: boolean;
  /** Otras facturas que también encajan con este movimiento (hasta 3, de mayor a menor puntuación). */
  alternatives: Alternative[];
}

export interface MatchOutcome {
  proposals: Proposal[];
  /** Movimientos que no se puntuaron porque había demasiadas facturas candidatas con su importe. */
  skippedTooMany: string[];
  /** Movimientos que no se puntuaron por agotar el tope total de parejas. */
  skippedBudget: string[];
}

export const MATCH_WEIGHTS = { amount: 40, numberFull: 35, numberDigits: 20, taxId: 20, nameAll: 12, namePart: 6, dateMax: 10, beforeIssue: -15 } as const;
export const MIN_SCORE = 40;
export const HIGH_SCORE = 70;
export const MEDIUM_SCORE = 55;
export const AMBIGUITY_GAP = 5;
/** Facturas candidatas (mismo importe esperado) por encima de las cuales no se puntúa el movimiento. */
export const MAX_CANDIDATES_PER_AMOUNT = 20;
/** Parejas movimiento-factura que se puntúan como máximo en una llamada. */
export const MAX_SCORED_PAIRS = 10_000;

const STOP = new Set(["sl", "slu", "sa", "sau", "sc", "scp", "cb", "slp", "sll", "srl", "ltd", "gmbh", "inc", "llc", "de", "del", "la", "las", "el", "los", "y", "e", "en", "con", "por", "para", "sociedad", "limitada", "anonima", "civil", "cooperativa", "coop", "don", "dona", "sr", "sra"]);

export const confidenceOf = (score: number): Confidence => (score >= HIGH_SCORE ? "alta" : score >= MEDIUM_SCORE ? "media" : "baja");

/** Comparación de cadenas por código (sin localeCompare, que es lento y depende del entorno). */
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const dayNumber = (iso: string) => Math.floor(Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))) / 86_400_000);
const fmtDate = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const EUR = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", useGrouping: "always" });
const fmtEur = (cents: number) => EUR.format(Math.abs(cents) / 100);
const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

/** Importe que debe tener el movimiento para saldar la factura: positivo si se cobra, negativo si se paga. */
export const expectedAmountCents = (i: Pick<MatchInvoice, "direction" | "totalCents">) => (i.direction === "issued" ? i.totalCents : -i.totalCents);

/**
 * ¿Aparece el identificador (número de factura, ya compacto) en el texto, sin confundir «F-1» con «F-12»? Los espacios del
 * texto son opcionales dentro del identificador (el banco parte los números) pero la coincidencia debe empezar al comienzo de
 * una palabra y acabar al final de otra. Se hace sobre el texto sin espacios y con las fronteras de palabra marcadas, sin
 * expresiones regulares (compilar una por factura era lo que más costaba).
 */
function containsId(c: MovementContext, id: string): boolean {
  let i = c.compact.indexOf(id);
  while (i >= 0) {
    if (c.wordStart[i] === 1 && c.wordEnd[i + id.length] === 1) return true;
    i = c.compact.indexOf(id, i + 1);
  }
  return false;
}

/** Lo que se calcula una sola vez por factura: identificadores, NIF y palabras del nombre. */
interface PreparedInvoice {
  inv: MatchInvoice;
  forms: string[];
  digits: string | null;
  nif: string;
  nameTokens: string[];
  nameKey: string;
  issue: number;
  due: number | null;
}

function prepareInvoice(inv: MatchInvoice): PreparedInvoice {
  const num = inv.number ? normaliseText(inv.number).replace(/ /g, "") : "";
  const ser = inv.series ? normaliseText(inv.series).replace(/ /g, "") : "";
  const forms = [num, ser && num ? ser + num : ""].filter((f) => f.length >= 3 && /\d/.test(f));
  const digits = num.replace(/\D/g, "");
  const nif = inv.counterpartyTaxId ? inv.counterpartyTaxId.toLowerCase().replace(/[^a-z0-9]/g, "") : "";
  const nameTokens = (inv.counterpartyName ? normaliseText(inv.counterpartyName).split(" ") : []).filter((t) => t.length >= 3 && !STOP.has(t));
  return {
    inv,
    forms,
    digits: num !== "" && /[a-z]/.test(num) && digits.length >= 4 ? digits : null,
    nif: nif.length >= 8 && nif.length <= 12 ? nif : "",
    nameTokens,
    nameKey: nameTokens.join(" "),
    issue: dayNumber(inv.issueDate),
    due: inv.dueDate ? dayNumber(inv.dueDate) : null,
  };
}

/** Lo que se calcula una sola vez por movimiento. */
interface MovementContext {
  m: MatchMovement;
  tokens: Set<string>;
  /** Palabras de 5 letras o más, para reconocer nombres truncados por el banco. */
  longTokens: string[];
  /** Texto sin espacios y, por posición, dónde empieza y dónde acaba una palabra (ver containsId). */
  compact: string;
  wordStart: Uint8Array;
  wordEnd: Uint8Array;
  day: number;
}

function contextOf(m: MatchMovement): MovementContext {
  const words = normaliseText(`${m.concept} ${m.reference ?? ""}`).split(" ").filter(Boolean);
  const compact = words.join("");
  const wordStart = new Uint8Array(compact.length + 1);
  const wordEnd = new Uint8Array(compact.length + 1);
  let pos = 0;
  for (const w of words) {
    wordStart[pos] = 1;
    pos += w.length;
    wordEnd[pos] = 1;
  }
  const tokens = new Set(words);
  return { m, tokens, longTokens: [...tokens].filter((c) => c.length >= 5), compact, wordStart, wordEnd, day: dayNumber(m.valueDate) };
}

interface Scored {
  prep: PreparedInvoice;
  score: number;
  /** Parte de la puntuación que no depende de la fecha (importe, número, NIF, nombre). */
  rest: number;
}

interface Pair {
  ctx: MovementContext;
  s: Scored;
}

/** Puntúa una pareja. Con `reasons` (lista) además escribe los motivos legibles; sin ella, no construye ninguna cadena. */
function scoreCandidate(c: MovementContext, p: PreparedInvoice, reasons: string[] | null): Scored {
  const inv = p.inv;
  reasons?.push(`Importe exacto: ${fmtEur(c.m.amountCents)}`);
  let rest = MATCH_WEIGHTS.amount;

  // Número de factura.
  if (p.forms.some((f) => containsId(c, f))) {
    rest += MATCH_WEIGHTS.numberFull;
    reasons?.push(`El concepto incluye el número de factura ${inv.number}`);
  } else if (p.digits && containsId(c, p.digits)) {
    rest += MATCH_WEIGHTS.numberDigits;
    reasons?.push(`El concepto incluye la parte numérica de la factura ${inv.number}`);
  }

  // NIF o CIF.
  if (p.nif && (c.tokens.has(p.nif) || c.tokens.has("es" + p.nif))) {
    rest += MATCH_WEIGHTS.taxId;
    reasons?.push(`El concepto incluye el NIF ${inv.counterpartyTaxId!.trim().toUpperCase()}`);
  }

  // Nombre.
  if (p.nameTokens.length > 0) {
    let hit = 0;
    for (const t of p.nameTokens) if (c.tokens.has(t) || c.longTokens.some((l) => t.startsWith(l))) hit++;
    if (hit === p.nameTokens.length) {
      rest += MATCH_WEIGHTS.nameAll;
      reasons?.push(`El concepto incluye el nombre «${inv.counterpartyName!.trim()}»`);
    } else if (p.nameTokens.length >= 2 && hit >= 1 && hit / p.nameTokens.length >= 0.5) {
      rest += MATCH_WEIGHTS.namePart;
      reasons?.push(`El concepto coincide en parte con el nombre «${inv.counterpartyName!.trim()}»`);
    }
  }

  // Fecha.
  let datePts = 0;
  if (p.due !== null) {
    const gap = c.day - p.due;
    const abs = Math.abs(gap);
    const pts = abs <= 3 ? 10 : abs <= 10 ? 7 : abs <= 30 ? 4 : 0;
    if (pts > 0) {
      datePts += pts;
      reasons?.push(abs === 0 ? `Fecha valor igual al vencimiento (${fmtDate(inv.dueDate!)})` : `Fecha valor ${abs} ${plural(abs, "día", "días")} ${gap < 0 ? "antes" : "después"} del vencimiento (${fmtDate(inv.dueDate!)})`);
    }
  } else {
    const gap = c.day - p.issue;
    if (gap >= 0 && gap <= 60) {
      datePts += 3;
      reasons?.push(`El ${inv.direction === "issued" ? "cobro" : "pago"} llega ${gap} ${plural(gap, "día", "días")} después de la emisión de la factura (${fmtDate(inv.issueDate)})`);
    }
  }
  if (c.day < p.issue - 7) {
    datePts += MATCH_WEIGHTS.beforeIssue;
    reasons?.push(`La fecha valor es anterior a la emisión de la factura (${fmtDate(inv.issueDate)})`);
  }
  return { prep: p, score: Math.min(100, rest + datePts), rest };
}

/** Misma contraparte: mismo NIF o mismo conjunto de palabras del nombre (ambos informados). */
const sameParty = (a: PreparedInvoice, b: PreparedInvoice) => (a.nif !== "" && a.nif === b.nif) || (a.nameKey !== "" && a.nameKey === b.nameKey);

const order = (a: Pair, b: Pair) =>
  b.s.score - a.s.score ||
  cmp(a.ctx.m.valueDate, b.ctx.m.valueDate) ||
  cmp(a.ctx.m.id, b.ctx.m.id) ||
  cmp(a.s.prep.inv.issueDate, b.s.prep.inv.issueDate) ||
  cmp(a.s.prep.inv.id, b.s.prep.inv.id);

/** Propuestas de emparejamiento y movimientos que quedaron sin puntuar por los límites de coste. */
export function proposeMatchesDetailed(movements: readonly MatchMovement[], invoices: readonly MatchInvoice[]): MatchOutcome {
  // Facturas por importe esperado: solo se puntúan las del importe exacto. Se preparan una vez, y solo si se llegan a usar.
  const byAmount = new Map<number, MatchInvoice[]>();
  for (const inv of invoices) {
    if (!Number.isSafeInteger(inv.totalCents) || inv.totalCents === 0) continue;
    const key = expectedAmountCents(inv);
    const list = byAmount.get(key);
    if (list) list.push(inv);
    else byAmount.set(key, [inv]);
  }
  const prepared = new Map<string, PreparedInvoice>();
  const prep = (inv: MatchInvoice) => {
    let p = prepared.get(inv.id);
    if (!p) prepared.set(inv.id, (p = prepareInvoice(inv)));
    return p;
  };

  // Orden fijo de los movimientos: así lo que se corta por el tope total no depende del orden de entrada.
  const sorted = [...movements].sort((a, b) => cmp(a.valueDate, b.valueDate) || cmp(a.id, b.id));
  const skippedTooMany: string[] = [];
  const skippedBudget: string[] = [];
  const pairs: Pair[] = [];
  let scored = 0;
  for (const m of sorted) {
    const cands = byAmount.get(m.amountCents);
    if (!cands) continue;
    if (cands.length > MAX_CANDIDATES_PER_AMOUNT) {
      skippedTooMany.push(m.id);
      continue;
    }
    if (scored + cands.length > MAX_SCORED_PAIRS) {
      skippedBudget.push(m.id);
      continue;
    }
    scored += cands.length;
    const ctx = contextOf(m);
    for (const inv of cands) {
      const s = scoreCandidate(ctx, prep(inv), null);
      if (s.score >= MIN_SCORE) pairs.push({ ctx, s });
    }
  }
  const byMovement = new Map<string, Pair[]>();
  const byInvoice = new Map<string, Pair[]>();
  for (const p of pairs) {
    (byMovement.get(p.ctx.m.id) ?? byMovement.set(p.ctx.m.id, []).get(p.ctx.m.id)!).push(p);
    (byInvoice.get(p.s.prep.inv.id) ?? byInvoice.set(p.s.prep.inv.id, []).get(p.s.prep.inv.id)!).push(p);
  }
  pairs.sort(order);

  const usedMovements = new Set<string>();
  const usedInvoices = new Set<string>();
  const proposals: Proposal[] = [];
  for (const p of pairs) {
    const mid = p.ctx.m.id;
    const iid = p.s.prep.inv.id;
    if (usedMovements.has(mid) || usedInvoices.has(iid)) continue;
    usedMovements.add(mid);
    usedInvoices.add(iid);

    // Rival «cercano»: puntuación a 5 puntos o menos. Rival «solo por la fecha»: misma contraparte y misma puntuación sin contar la fecha.
    let close = false;
    let dateOnly = false;
    for (const o of byMovement.get(mid)!) {
      if (o.s.prep.inv.id === iid) continue;
      if (o.s.score >= p.s.score - AMBIGUITY_GAP) close = true;
      if (o.s.rest === p.s.rest && sameParty(o.s.prep, p.s.prep)) dateOnly = true;
    }
    for (const o of byInvoice.get(iid)!) {
      if (o.ctx.m.id === mid) continue;
      if (o.s.score >= p.s.score - AMBIGUITY_GAP) close = true;
      if (o.s.rest === p.s.rest) dateOnly = true;
    }
    const ambiguous = close || dateOnly;

    // Los motivos (cadenas) solo se construyen para la propuesta elegida.
    const reasons: string[] = [];
    scoreCandidate(p.ctx, p.s.prep, reasons);
    if (close) reasons.push("Hay otra opción con una puntuación casi igual: compruébala antes de confirmar");
    else if (dateOnly) reasons.push("Otra opción del mismo cliente encaja igual salvo por la fecha: comprueba a cuál corresponde antes de confirmar");
    const alternatives = byMovement
      .get(mid)!
      .filter((o) => o.s.prep.inv.id !== iid)
      .sort(order)
      .slice(0, 3)
      .map((o) => ({ invoiceId: o.s.prep.inv.id, score: o.s.score }));
    let confidence = confidenceOf(p.s.score);
    if (ambiguous && confidence === "alta") confidence = "media";
    proposals.push({ movementId: mid, invoiceId: iid, score: p.s.score, confidence, reasons, ambiguous, alternatives });
  }
  const dateOf = new Map(sorted.map((m) => [m.id, m.valueDate]));
  proposals.sort((a, b) => cmp(dateOf.get(a.movementId)!, dateOf.get(b.movementId)!) || cmp(a.movementId, b.movementId));
  return { proposals, skippedTooMany, skippedBudget };
}

/** Propuestas de emparejamiento, ordenadas por fecha valor del movimiento y, a igualdad, por id. */
export function proposeMatches(movements: readonly MatchMovement[], invoices: readonly MatchInvoice[]): Proposal[] {
  return proposeMatchesDetailed(movements, invoices).proposals;
}
