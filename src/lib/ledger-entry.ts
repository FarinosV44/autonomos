import type { LedgerEntryInput } from "@cuadra/tax-engine";

/**
 * Puente ÚNICO entre una fila de `invoices` y el asiento que consume el motor fiscal
 * (`buildLedger`). Lo usan el libro registro (CSV y página) y el panel (modelos 130 y 303), de
 * modo que ambos parten exactamente de los mismos importes y la misma deducibilidad.
 */
export interface InvoiceLike {
  id: string;
  direction: "issued" | "received";
  issue_date: string;
  base_cents: number;
  vat_rate: number;
  vat_cents: number;
  withholding_cents: number;
  total_cents: number;
  deductibility: string;
  deductible_share: number | null;
}

/**
 * Porcentaje (0-100) del gasto que se deduce según su clasificación: deducible 100, uso mixto
 * su porcentaje, y pendiente de revisar / no deducible / no aplica 0 (no se deduce hasta clasificar).
 */
export function deductiblePercent(i: Pick<InvoiceLike, "deductibility" | "deductible_share">): number {
  if (i.deductibility === "deductible") return 100;
  if (i.deductibility === "partial") return Math.min(100, Math.max(0, Number(i.deductible_share ?? 0)));
  return 0;
}

export function toLedgerEntry(i: InvoiceLike): LedgerEntryInput {
  return {
    id: i.id,
    direction: i.direction,
    date: i.issue_date,
    baseCents: Number(i.base_cents),
    vatCents: Number(i.vat_cents),
    vatRate: Number(i.vat_rate),
    withholdingCents: Number(i.withholding_cents),
    totalCents: Number(i.total_cents),
    deductiblePercent: i.direction === "received" ? deductiblePercent(i) : 0,
  };
}
