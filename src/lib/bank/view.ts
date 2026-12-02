import type { Confidence, MatchInvoice, Proposal } from "./match";

/** Datos ya preparados para pintar la pantalla de conciliación (sin lógica fiscal: solo agrupar y ordenar). */
export interface InvoiceBrief {
  id: string;
  direction: "issued" | "received";
  number: string | null;
  name: string | null;
  issueDate: string;
  dueDate: string | null;
  totalCents: number;
}

export interface MovementBrief {
  id: string;
  valueDate: string;
  amountCents: number;
  concept: string;
}

export interface ProposalView {
  movementId: string;
  invoiceId: string;
  score: number;
  confidence: Confidence;
  reasons: string[];
  ambiguous: boolean;
  movement: MovementBrief;
  invoice: InvoiceBrief;
  alternatives: { invoice: InvoiceBrief; score: number }[];
}

export interface MatchedView {
  movement: MovementBrief;
  invoice: InvoiceBrief | null;
  matchedAt: string;
}

export interface StatementView {
  id: string;
  source: "norma43" | "csv";
  label: string | null;
  fileName: string | null;
  from: string | null;
  to: string | null;
  count: number;
  createdAt: string;
  /** Tiene movimientos casados: no se puede borrar hasta deshacerlos. */
  locked: boolean;
}

export const briefOf = (i: MatchInvoice): InvoiceBrief => ({
  id: i.id,
  direction: i.direction,
  number: i.number,
  name: i.counterpartyName,
  issueDate: i.issueDate,
  dueDate: i.dueDate,
  totalCents: i.totalCents,
});

/** Une cada propuesta con los datos del movimiento y de las facturas. Descarta las que no encuentran ya su movimiento o su factura. */
export function buildProposalViews(proposals: readonly Proposal[], movements: ReadonlyMap<string, MovementBrief>, invoices: ReadonlyMap<string, MatchInvoice>): ProposalView[] {
  const out: ProposalView[] = [];
  for (const p of proposals) {
    const movement = movements.get(p.movementId);
    const invoice = invoices.get(p.invoiceId);
    if (!movement || !invoice) continue;
    out.push({
      movementId: p.movementId,
      invoiceId: p.invoiceId,
      score: p.score,
      confidence: p.confidence,
      reasons: p.reasons,
      ambiguous: p.ambiguous,
      movement,
      invoice: briefOf(invoice),
      alternatives: p.alternatives.flatMap((a) => {
        const alt = invoices.get(a.invoiceId);
        return alt ? [{ invoice: briefOf(alt), score: a.score }] : [];
      }),
    });
  }
  return out;
}
