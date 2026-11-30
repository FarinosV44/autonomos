/**
 * Fila de `invoices` a partir de los datos ya validados de una factura. ÚNICO punto que calcula cuota,
 * retención y total: lo usan el alta manual y el importador, de modo que un ingreso importado sale con
 * las mismas cifras que si se hubiera escrito a mano.
 */

/** Redondeo half-away-from-zero, igual que el motor: un abono anula exactamente su factura. */
export const roundHalfAway = (x: number) => Math.sign(x) * Math.round(Math.abs(x));
export const toCents = (n: number) => roundHalfAway(n * 100);

export const VAT_RATES = [0, 4, 10, 21] as const;
export const WITHHOLDING_RATES = [0, 7, 15, 19] as const;

export interface ValidatedInvoice {
  direction: "issued" | "received";
  issue_date: string;
  number: string | null;
  counterparty_name: string | null;
  counterparty_tax_id: string | null;
  concept: string | null;
  /** Base imponible en céntimos (entero; negativa en un abono). */
  base_cents: number;
  vat_rate: number;
  withholding_rate: number;
  category: string | null;
  deductibility: "pending_review" | "deductible" | "partial" | "not_deductible" | "not_applicable";
  deductible_share: number | null;
}

export function buildInvoiceRow(ownerId: string, v: ValidatedInvoice) {
  const base = v.base_cents;
  const vat = roundHalfAway((base * v.vat_rate) / 100);
  const wh = v.direction === "issued" ? roundHalfAway((base * v.withholding_rate) / 100) : 0;
  return {
    owner_id: ownerId,
    direction: v.direction,
    issue_date: v.issue_date,
    number: v.number,
    counterparty_name: v.counterparty_name,
    counterparty_tax_id: v.counterparty_tax_id,
    concept: v.concept,
    base_cents: base,
    vat_rate: v.vat_rate,
    vat_cents: vat,
    withholding_rate: v.direction === "issued" ? v.withholding_rate : 0,
    withholding_cents: wh,
    total_cents: base + vat - wh,
    category: v.category,
    // Un ingreso no es "deducible"; un gasto queda pendiente de revisión salvo que el usuario lo confirme.
    deductibility: v.direction === "issued" ? "not_applicable" : v.deductibility,
    deductible_share: v.deductibility === "partial" ? v.deductible_share : null,
    status: "confirmed" as const,
  };
}
