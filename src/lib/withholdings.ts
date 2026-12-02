import { calculateModelo111FromInvoices, calculateModelo115FromInvoices, ledgerQuarterOf, summarizeWithholdingInvoices, type CalculationResult, type FiscalYear, type WithholdingTotals } from "@cuadra/tax-engine";
import type { InvoiceRow } from "@/server/account";

/**
 * Facturas recibidas con retención practicada (modelos 111 y 115) de un trimestre. La retención se asigna al trimestre
 * de la FECHA DE PAGO (la obligación de retener nace al pagar la renta o, si es anterior, cuando es exigible: art. 78.1
 * del Reglamento del IRPF); si la factura no tiene fecha de pago se usa la de la factura y se cuenta aparte para avisar.
 * Una factura marcada como «pendiente» de pago y sin fecha de pago aún no se ha pagado: no entra en ningún trimestre.
 * Aquí solo se SELECCIONAN facturas; las sumas y casillas las calcula el motor.
 */
export type WithholdingModel = "111" | "115";

export const withholdingKind = (model: WithholdingModel) => (model === "111" ? "profesional" : "alquiler");

/** Fecha que fija el trimestre de la retención: la de pago si consta; si no, la de la factura. */
export const withholdingDate = (i: Pick<InvoiceRow, "payment_date" | "issue_date">): string => i.payment_date ?? i.issue_date;

export interface WithholdingQuarter {
  list: InvoiceRow[];
  totals: WithholdingTotals;
  /** Facturas del trimestre asignadas por la fecha de la factura por no tener fecha de pago. */
  withoutPaymentDate: number;
  /** Facturas con retención marcadas como pendientes de pago (sin fecha de pago) que se han dejado fuera. */
  unpaidExcluded: number;
  /** Una suma negativa (abonos) se acota a cero. */
  negative: boolean;
  calc: CalculationResult<{ amountToPay: number; dueDate: string; boxes: Record<string, number> }>;
}

export function withholdingQuarter(model: WithholdingModel, invoices: readonly InvoiceRow[], year: FiscalYear, quarter: 1 | 2 | 3 | 4): WithholdingQuarter {
  const kind = withholdingKind(model);
  const candidates = invoices.filter((i) => i.status === "confirmed" && i.direction === "received" && i.withholding_kind === kind && Number(i.withholding_cents) !== 0);
  let unpaidExcluded = 0;
  let withoutPaymentDate = 0;
  const list: InvoiceRow[] = [];
  for (const i of candidates) {
    if (i.payment_status === "pending" && !i.payment_date) {
      // Solo se avisa de las del ejercicio de la hoja: una pendiente de otro año no pertenece a estos modelos.
      if (i.issue_date.startsWith(String(year))) unpaidExcluded += 1;
      continue;
    }
    const date = withholdingDate(i);
    if (!date.startsWith(String(year)) || ledgerQuarterOf(date) !== quarter) continue;
    if (!i.payment_date) withoutPaymentDate += 1;
    list.push(i);
  }
  const totals = summarizeWithholdingInvoices(
    list.map((i) => ({ id: i.id, taxId: i.counterparty_tax_id ?? null, name: i.counterparty_name ?? null, baseCents: Number(i.base_cents), withheldCents: Number(i.withholding_cents), rate: Number(i.withholding_rate ?? 0) })),
  );
  // Un abono puede dejar la suma por debajo de cero: el modelo no admite importes negativos, así que se acota (y se avisa).
  const base = Math.max(0, totals.baseEur);
  const withheld = Math.min(base, Math.max(0, totals.withheldEur));
  const negative = totals.baseCents < 0 || totals.withheldCents < 0;
  const calc =
    model === "111"
      ? calculateModelo111FromInvoices({ fiscalYear: year, quarter, professionalsCount: totals.payees, professionalsPaid: base, professionalsWithheld: withheld, ratesSeen: totals.ratesSeen, invoicesWithoutPaymentDate: withoutPaymentDate })
      : calculateModelo115FromInvoices({ fiscalYear: year, quarter, landlords: totals.payees, rentBase: base, withheld, ratesSeen: totals.ratesSeen, invoicesWithoutPaymentDate: withoutPaymentDate });
  return { list, totals, withoutPaymentDate, unpaidExcluded, negative, calc };
}
