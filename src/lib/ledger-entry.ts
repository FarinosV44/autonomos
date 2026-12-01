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
  /** % de IVA deducible si difiere del del IRPF; solo cuenta en gastos ya revisados. */
  deductible_share_iva?: number | string | null;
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

/**
 * Porcentaje (0-100) del IVA soportado que se deduce: el `deductible_share_iva` indicado si el gasto ya está revisado
 * (p. ej. 50 % del vehículo con 0 % de IRPF) y, si no, el mismo que el del IRPF. Un gasto «por revisar» no deduce nada.
 */
export function vatDeductiblePercent(i: Pick<InvoiceLike, "deductibility" | "deductible_share" | "deductible_share_iva">): number {
  if (i.deductibility === "pending_review" || i.deductibility === "not_applicable") return 0;
  if (i.deductible_share_iva != null && i.deductible_share_iva !== "") return Math.min(100, Math.max(0, Number(i.deductible_share_iva)));
  return deductiblePercent(i);
}

export function toLedgerEntry(i: InvoiceLike): LedgerEntryInput {
  const received = i.direction === "received";
  return {
    id: i.id,
    direction: i.direction,
    date: i.issue_date,
    baseCents: Number(i.base_cents),
    vatCents: Number(i.vat_cents),
    vatRate: Number(i.vat_rate),
    withholdingCents: Number(i.withholding_cents),
    totalCents: Number(i.total_cents),
    deductiblePercent: received ? deductiblePercent(i) : 0,
    ...(received ? { deductibleVatPercent: vatDeductiblePercent(i) } : {}),
  };
}
