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
 *    o menos, la propuesta lo dice y nunca se considera de confianza alta.
 *  Un movimiento y una factura solo aparecen en una propuesta (reparto voraz por puntuación, con desempate fijo).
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

export const MATCH_WEIGHTS = { amount: 40, numberFull: 35, numberDigits: 20, taxId: 20, nameAll: 12, namePart: 6, dateMax: 10, beforeIssue: -15 } as const;
export const MIN_SCORE = 40;
export const HIGH_SCORE = 70;
export const MEDIUM_SCORE = 55;
export const AMBIGUITY_GAP = 5;

const STOP = new Set(["sl", "slu", "sa", "sau", "sc", "scp", "cb", "slp", "sll", "srl", "ltd", "gmbh", "inc", "llc", "de", "del", "la", "las", "el", "los", "y", "e", "en", "con", "por", "para", "sociedad", "limitada", "anonima", "civil", "cooperativa", "coop", "don", "dona", "sr", "sra"]);

export const confidenceOf = (score: number): Confidence => (score >= HIGH_SCORE ? "alta" : score >= MEDIUM_SCORE ? "media" : "baja");

const dayNumber = (iso: string) => Math.floor(Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))) / 86_400_000);
const fmtDate = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const fmtEur = (cents: number) => new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", useGrouping: "always" }).format(Math.abs(cents) / 100);
const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

/** Importe que debe tener el movimiento para saldar la factura: positivo si se cobra, negativo si se paga. */
export const expectedAmountCents = (i: Pick<MatchInvoice, "direction" | "totalCents">) => (i.direction === "issued" ? i.totalCents : -i.totalCents);

interface Scored {
  invoice: MatchInvoice;
  score: number;
  reasons: string[];
}

/** Patrón que busca un identificador (número de factura) dentro de un texto ya normalizado, sin confundir «F-1» con «F-12». */
function idPattern(compact: string): RegExp {
  return new RegExp(`(?<![a-z0-9])${compact.split("").join(" ?")}(?![a-z0-9])`);
}

function scoreCandidate(m: MatchMovement, text: string, tokens: Set<string>, inv: MatchInvoice): Scored {
  const reasons = [`Importe exacto: ${fmtEur(m.amountCents)}`];
  let score = MATCH_WEIGHTS.amount;

  // Número de factura.
  const num = inv.number ? normaliseText(inv.number).replace(/ /g, "") : "";
  const ser = inv.series ? normaliseText(inv.series).replace(/ /g, "") : "";
  const forms = [num, ser && num ? ser + num : ""].filter((f) => f.length >= 3 && /\d/.test(f));
  if (forms.some((f) => idPattern(f).test(text))) {
    score += MATCH_WEIGHTS.numberFull;
    reasons.push(`El concepto incluye el número de factura ${inv.number}`);
  } else {
    const digits = num.replace(/\D/g, "");
    if (num !== "" && /[a-z]/.test(num) && digits.length >= 4 && idPattern(digits).test(text)) {
      score += MATCH_WEIGHTS.numberDigits;
      reasons.push(`El concepto incluye la parte numérica de la factura ${inv.number}`);
    }
  }

  // NIF o CIF.
  const nif = inv.counterpartyTaxId ? inv.counterpartyTaxId.toLowerCase().replace(/[^a-z0-9]/g, "") : "";
  if (nif.length >= 8 && nif.length <= 12 && (tokens.has(nif) || tokens.has("es" + nif))) {
    score += MATCH_WEIGHTS.taxId;
    reasons.push(`El concepto incluye el NIF ${inv.counterpartyTaxId!.trim().toUpperCase()}`);
  }

  // Nombre.
  const nameTokens = (inv.counterpartyName ? normaliseText(inv.counterpartyName).split(" ") : []).filter((t) => t.length >= 3 && !STOP.has(t));
  if (nameTokens.length > 0) {
    const hit = nameTokens.filter((t) => tokens.has(t) || [...tokens].some((c) => c.length >= 5 && t.startsWith(c))).length;
    if (hit === nameTokens.length) {
      score += MATCH_WEIGHTS.nameAll;
      reasons.push(`El concepto incluye el nombre «${inv.counterpartyName!.trim()}»`);
    } else if (nameTokens.length >= 2 && hit >= 1 && hit / nameTokens.length >= 0.5) {
      score += MATCH_WEIGHTS.namePart;
      reasons.push(`El concepto coincide en parte con el nombre «${inv.counterpartyName!.trim()}»`);
    }
  }

  // Fecha.
  const v = dayNumber(m.valueDate);
  const issue = dayNumber(inv.issueDate);
  const verb = inv.direction === "issued" ? "cobro" : "pago";
  if (inv.dueDate) {
    const gap = v - dayNumber(inv.dueDate);
    const abs = Math.abs(gap);
    const pts = abs <= 3 ? 10 : abs <= 10 ? 7 : abs <= 30 ? 4 : 0;
    if (pts > 0) {
      score += pts;
      reasons.push(abs === 0 ? `Fecha valor igual al vencimiento (${fmtDate(inv.dueDate)})` : `Fecha valor ${abs} ${plural(abs, "día", "días")} ${gap < 0 ? "antes" : "después"} del vencimiento (${fmtDate(inv.dueDate)})`);
    }
  } else {
    const gap = v - issue;
    if (gap >= 0 && gap <= 60) {
      score += 3;
      reasons.push(`El ${verb} llega ${gap} ${plural(gap, "día", "días")} después de la emisión de la factura (${fmtDate(inv.issueDate)})`);
    }
  }
  if (v < issue - 7) {
    score += MATCH_WEIGHTS.beforeIssue;
    reasons.push(`La fecha valor es anterior a la emisión de la factura (${fmtDate(inv.issueDate)})`);
  }
  return { invoice: inv, score: Math.min(100, score), reasons };
}

/** Propuestas de emparejamiento, ordenadas por fecha valor del movimiento y, a igualdad, por id. */
export function proposeMatches(movements: readonly MatchMovement[], invoices: readonly MatchInvoice[]): Proposal[] {
  // Facturas por importe esperado: solo se puntúan las del importe exacto.
  const byAmount = new Map<number, MatchInvoice[]>();
  for (const inv of invoices) {
    if (!Number.isSafeInteger(inv.totalCents) || inv.totalCents === 0) continue;
    const key = expectedAmountCents(inv);
    const list = byAmount.get(key);
    if (list) list.push(inv);
    else byAmount.set(key, [inv]);
  }

  const movById = new Map(movements.map((m) => [m.id, m]));
  const pairs: Array<{ m: MatchMovement; s: Scored }> = [];
  for (const m of movements) {
    const cands = byAmount.get(m.amountCents);
    if (!cands) continue;
    const text = normaliseText(`${m.concept} ${m.reference ?? ""}`);
    const tokens = new Set(text.split(" ").filter(Boolean));
    for (const inv of cands) {
      const s = scoreCandidate(m, text, tokens, inv);
      if (s.score >= MIN_SCORE) pairs.push({ m, s });
    }
  }
  const byMovement = new Map<string, Array<{ m: MatchMovement; s: Scored }>>();
  const byInvoice = new Map<string, Array<{ m: MatchMovement; s: Scored }>>();
  for (const p of pairs) {
    (byMovement.get(p.m.id) ?? byMovement.set(p.m.id, []).get(p.m.id)!).push(p);
    (byInvoice.get(p.s.invoice.id) ?? byInvoice.set(p.s.invoice.id, []).get(p.s.invoice.id)!).push(p);
  }

  const order = (a: { m: MatchMovement; s: Scored }, b: { m: MatchMovement; s: Scored }) =>
    b.s.score - a.s.score ||
    a.m.valueDate.localeCompare(b.m.valueDate) ||
    a.m.id.localeCompare(b.m.id) ||
    a.s.invoice.issueDate.localeCompare(b.s.invoice.issueDate) ||
    a.s.invoice.id.localeCompare(b.s.invoice.id);
  pairs.sort(order);

  const usedMovements = new Set<string>();
  const usedInvoices = new Set<string>();
  const out: Proposal[] = [];
  for (const p of pairs) {
    if (usedMovements.has(p.m.id) || usedInvoices.has(p.s.invoice.id)) continue;
    usedMovements.add(p.m.id);
    usedInvoices.add(p.s.invoice.id);
    const rivals = [
      ...(byMovement.get(p.m.id) ?? []).filter((o) => o.s.invoice.id !== p.s.invoice.id).map((o) => o.s.score),
      ...(byInvoice.get(p.s.invoice.id) ?? []).filter((o) => o.m.id !== p.m.id).map((o) => o.s.score),
    ];
    const ambiguous = rivals.some((r) => r >= p.s.score - AMBIGUITY_GAP);
    const reasons = [...p.s.reasons];
    if (ambiguous) reasons.push("Hay otra opción con una puntuación casi igual: compruébala antes de confirmar");
    const alternatives = (byMovement.get(p.m.id) ?? [])
      .filter((o) => o.s.invoice.id !== p.s.invoice.id)
      .sort(order)
      .slice(0, 3)
      .map((o) => ({ invoiceId: o.s.invoice.id, score: o.s.score }));
    let confidence = confidenceOf(p.s.score);
    if (ambiguous && confidence === "alta") confidence = "media";
    out.push({ movementId: p.m.id, invoiceId: p.s.invoice.id, score: p.s.score, confidence, reasons, ambiguous, alternatives });
  }
  out.sort((a, b) => {
    const ma = movById.get(a.movementId)!;
    const mb = movById.get(b.movementId)!;
    return ma.valueDate.localeCompare(mb.valueDate) || ma.id.localeCompare(mb.id);
  });
  return out;
}
