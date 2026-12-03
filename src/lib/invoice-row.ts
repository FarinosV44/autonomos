/**
 * Fila de `invoices` a partir de los datos ya validados de una factura. ÚNICO punto que calcula cuota,
 * retención y total: lo usan el alta manual, la edición y el importador, de modo que un ingreso importado sale con
 * las mismas cifras que si se hubiera escrito a mano.
 */

/** Redondeo half-away-from-zero, igual que el motor: un abono anula exactamente su factura. */
export const roundHalfAway = (x: number) => Math.sign(x) * Math.round(Math.abs(x));
export const toCents = (n: number) => roundHalfAway(n * 100);

/** Tope de cantidad × precio de una línea (10 millones de euros, el mismo que el de un importe): mantiene el cálculo exacto. */
export const LINE_MAX_CENTS = 1_000_000_000;

/**
 * Base de una línea: cantidad (hasta tres decimales) × precio unitario en céntimos, redondeada half-away como el resto. Se calcula
 * con la cantidad en milésimas (entero) para que no haya error de coma flotante; issue_invoice comprueba lo mismo en SQL.
 */
export function lineBaseCents(quantity: number, unitPriceCents: number): number {
  const milli = Math.round(quantity * 1000);
  return roundHalfAway((milli * Math.round(unitPriceCents)) / 1000);
}

export const VAT_RATES = [0, 4, 10, 21] as const;
export const WITHHOLDING_RATES = [0, 7, 15, 19] as const;

/** Modelo al que va la retención que practica el cliente en una factura recibida: 111 (profesionales) o 115 (alquiler). */
export type WithholdingKind = "profesional" | "alquiler";
export type PaymentStatus = "unknown" | "pending" | "paid";

export interface ValidatedInvoice {
  direction: "issued" | "received";
  issue_date: string;
  number: string | null;
  /** Serie de la numeración (solo facturas emitidas; opcional). */
  series?: string | null;
  counterparty_name: string | null;
  counterparty_tax_id: string | null;
  concept: string | null;
  /** Base imponible en céntimos (entero; negativa en un abono). */
  base_cents: number;
  vat_rate: number;
  withholding_rate: number;
  /** Solo en facturas recibidas con retención: a qué modelo va. Sin él, la retención de un gasto se ignora. */
  withholding_kind?: WithholdingKind | null;
  category: string | null;
  deductibility: "pending_review" | "deductible" | "partial" | "not_deductible" | "not_applicable";
  deductible_share: number | null;
  /** Estado de cobro (emitida) o de pago (gasto); por defecto, desconocido (se trata como cobrada o pagada). */
  payment_status?: PaymentStatus;
  /** Vencimiento de cobro (emitida) o de pago (gasto) (aaaa-mm-dd). */
  due_date?: string | null;
  /** Fecha de pago (gasto) o de cobro (ingreso). */
  payment_date?: string | null;
  /** % de IVA deducible si difiere del del IRPF (solo gastos ya revisados). */
  deductible_share_iva?: number | null;
}

/**
 * Importes derivados de una factura: cuota de IVA, retención y total. Una retención practicada por el cliente
 * en una factura RECIBIDA solo cuenta si se dice a qué modelo va (111 o 115).
 */
export function invoiceAmounts(v: Pick<ValidatedInvoice, "direction" | "base_cents" | "vat_rate" | "withholding_rate" | "withholding_kind">) {
  const base = v.base_cents;
  const vat = roundHalfAway((base * v.vat_rate) / 100);
  const withholds = v.direction === "issued" || Boolean(v.withholding_kind);
  const rate = withholds ? v.withholding_rate : 0;
  const wh = withholds ? roundHalfAway((base * v.withholding_rate) / 100) : 0;
  return { base, vat, wh, withholdingRate: rate, total: base + vat - wh };
}

export function buildInvoiceRow(ownerId: string, v: ValidatedInvoice) {
  const a = invoiceAmounts(v);
  return {
    owner_id: ownerId,
    direction: v.direction,
    issue_date: v.issue_date,
    number: v.number,
    ...(v.series !== undefined && v.direction === "issued" ? { series: v.series } : {}),
    counterparty_name: v.counterparty_name,
    counterparty_tax_id: v.counterparty_tax_id,
    concept: v.concept,
    base_cents: a.base,
    vat_rate: v.vat_rate,
    vat_cents: a.vat,
    withholding_rate: a.withholdingRate,
    withholding_cents: a.wh,
    ...(v.direction === "received" && a.wh !== 0 ? { withholding_kind: v.withholding_kind ?? null } : {}),
    total_cents: a.total,
    category: v.category,
    // Un ingreso no es "deducible"; un gasto queda pendiente de revisión salvo que el usuario lo confirme.
    deductibility: v.direction === "issued" ? "not_applicable" : v.deductibility,
    deductible_share: v.deductibility === "partial" ? v.deductible_share : null,
    ...(v.payment_status !== undefined ? { payment_status: v.payment_status } : {}),
    ...(v.due_date !== undefined ? { due_date: v.due_date } : {}),
    ...(v.payment_date ? { payment_date: v.payment_date, ...(v.direction === "received" ? { payment_status: "paid" as const } : {}) } : {}),
    ...(v.direction === "received" && v.deductible_share_iva != null && v.deductibility !== "pending_review" ? { deductible_share_iva: v.deductible_share_iva } : {}),
    status: "confirmed" as const,
  };
}

/**
 * Mensaje para un 23505 al guardar una factura (alta manual, documento o edición). Dos causas: el duplicado de siempre
 * (invoices_dedupe_idx: número, fecha y contraparte) o el número de una factura ya registrada en VERI*FACTU, que sigue
 * ocupado aunque esté anulada (disparador invoices_registered_number_guard). null si no es un 23505.
 */
export function duplicateInvoiceMessage(error: { code?: string; message?: string }): string | null {
  if (error.code !== "23505") return null;
  if ((error.message ?? "").includes("number_taken_by_registered")) {
    return "Ese número ya está en una factura registrada en VERI*FACTU de esa serie y año (aunque esté anulada). Usa otro número.";
  }
  return "Ya tienes registrada una factura con ese número, fecha y contraparte.";
}
