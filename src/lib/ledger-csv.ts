/**
 * Libros registro de ingresos y de gastos en CSV.
 *
 * Fuente del formato: Agencia Tributaria, «Formatos de los Libros Registro de IVA e IRPF»
 * (Especificaciones 2025-2026, V.18.02.2026, Orden HAC/773/2019) y su diseño de registro
 * normalizado LSI.xlsx (hojas EXPEDIDAS_INGRESOS y RECIBIDAS_GASTOS):
 *   https://sede.agenciatributaria.gob.es/static_files/Sede/Tema/IVA/Fact_registro/Libros_registro/Formato_Electronico_Comun_Libros_Registro_IVA_IRPF.pdf
 *   https://sede.agenciatributaria.gob.es/static_files/AEAT/LSI.xlsx
 *
 * Se reproducen los NOMBRES de columna del diseño oficial y su orden relativo, y las fechas en
 * dd/mm/aaaa, importes con dos decimales y «Periodo» 1T-4T. No es el fichero de importación de
 * la AEAT: esa importación exige XLSX con todas las columnas del diseño (actividad, clave de
 * operación, calificación, etc.), que aquí no se tienen. Las columnas que no son del diseño
 * oficial van al final y con el sufijo «(no AEAT)».
 */
import type { LedgerBook, LedgerRow } from "@cuadra/tax-engine";
import { deductiblePercent } from "./ledger-entry";
import { cents, date, percent, text, toCsv, type CsvCell } from "./csv";

export interface LedgerInvoice {
  id: string;
  direction: "issued" | "received";
  series: string | null;
  number: string | null;
  issue_date: string;
  counterparty_name: string | null;
  counterparty_tax_id: string | null;
  concept: string | null;
  base_cents: number;
  vat_rate: number;
  vat_cents: number;
  withholding_rate: number;
  withholding_cents: number;
  total_cents: number;
  category: string | null;
  deductibility: string;
  deductible_share: number | null;
  /** % de IVA deducible si difiere del del IRPF (vehículo de uso mixto…). */
  deductible_share_iva?: number | null;
  is_rectifying: boolean;
}

export type LedgerKind = "ingresos" | "gastos";

export const LEDGER_FILE_LABEL: Record<LedgerKind, string> = {
  ingresos: "libro-registro-ingresos",
  gastos: "libro-registro-gastos",
};

const DEDUCTIBILITY_LABEL: Record<string, string> = {
  pending_review: "Pendiente de revisar",
  deductible: "Deducible",
  partial: "Deducible en parte",
  not_deductible: "No deducible",
  not_applicable: "No aplica",
};
export const deductibilityLabel = (d: string) => DEDUCTIBILITY_LABEL[d] ?? d;
/** Etiqueta de la factura de compra de un bien amortizable: no es gasto corriente, se deduce por su amortización (#28). */
export const AMORTIZED_LABEL = "Bien amortizable (se deduce por amortización)";

/** «F1» con destinatario identificado, «F2» sin identificar, «R4» rectificativa (resto de casos). */
export function invoiceType(i: Pick<LedgerInvoice, "direction" | "counterparty_tax_id" | "is_rectifying">): string {
  if (i.is_rectifying) return "R4";
  if (i.direction === "received") return "F1";
  return i.counterparty_tax_id ? "F1" : "F2";
}

export const periodOf = (r: Pick<LedgerRow, "quarter">) => `${r.quarter}T`;

export const INGRESOS_HEADERS = [
  "Ejercicio",
  "Periodo",
  "Tipo de Factura",
  "Ingreso Computable",
  "Fecha Expedición",
  "Serie",
  "Número",
  "NIF Destinatario",
  "Nombre Destinatario",
  "Total Factura",
  "Base Imponible",
  "Tipo de IVA",
  "Cuota IVA Repercutida",
  "Tipo Retención del IRPF",
  "Importe Retenido del IRPF",
  "Concepto (no AEAT)",
] as const;

export const GASTOS_HEADERS = [
  "Ejercicio",
  "Periodo",
  "Tipo de Factura",
  "Gasto Deducible",
  "Fecha Expedición",
  "Serie-Número",
  "NIF Expedidor",
  "Nombre Expedidor",
  "Total Factura",
  "Base Imponible",
  "Tipo de IVA",
  "Cuota IVA Soportado",
  "Cuota Deducible",
  "Tipo Retención del IRPF",
  "Importe Retenido del IRPF",
  "Concepto (no AEAT)",
  "Categoría (no AEAT)",
  "Deducibilidad (no AEAT)",
  "% Deducible (no AEAT)",
] as const;

function indexById(invoices: readonly LedgerInvoice[]) {
  return new Map(invoices.map((i) => [i.id, i]));
}

/** CSV del libro de ingresos (facturas expedidas). `book` lo calcula el motor fiscal. */
export function ingresosCsv(year: number, book: LedgerBook, invoices: readonly LedgerInvoice[]): string {
  const byId = indexById(invoices);
  const rows: CsvCell[][] = [];
  for (const r of book.rows) {
    const i = byId.get(r.id);
    if (!i) continue;
    rows.push([
      text(String(year)),
      text(periodOf(r)),
      text(invoiceType(i)),
      cents(r.baseCents),
      date(i.issue_date),
      text(i.series),
      text(i.number),
      text(i.counterparty_tax_id),
      text(i.counterparty_name),
      cents(r.totalCents),
      cents(r.baseCents),
      percent(i.vat_rate),
      cents(r.vatCents),
      i.withholding_cents !== 0 || i.withholding_rate !== 0 ? percent(i.withholding_rate) : text(""),
      i.withholding_cents !== 0 ? cents(r.withholdingCents) : text(""),
      text(i.concept),
    ]);
  }
  return toCsv(INGRESOS_HEADERS, rows);
}

/** CSV del libro de gastos (facturas recibidas). */
export function gastosCsv(year: number, book: LedgerBook, invoices: readonly LedgerInvoice[], amortized: ReadonlySet<string> = new Set()): string {
  const byId = indexById(invoices);
  const rows: CsvCell[][] = [];
  for (const r of book.rows) {
    const i = byId.get(r.id);
    if (!i) continue;
    const serieNumero = [i.series, i.number].filter(Boolean).join("-");
    rows.push([
      text(String(year)),
      text(periodOf(r)),
      text(invoiceType(i)),
      cents(r.deductibleBaseCents),
      date(i.issue_date),
      text(serieNumero),
      text(i.counterparty_tax_id),
      text(i.counterparty_name),
      cents(r.totalCents),
      cents(r.baseCents),
      percent(i.vat_rate),
      cents(r.vatCents),
      cents(r.deductibleVatCents),
      i.withholding_cents !== 0 || i.withholding_rate !== 0 ? percent(i.withholding_rate) : text(""),
      i.withholding_cents !== 0 ? cents(r.withholdingCents) : text(""),
      text(i.concept),
      text(i.category),
      text(amortized.has(i.id) ? AMORTIZED_LABEL : deductibilityLabel(i.deductibility)),
      percent(amortized.has(i.id) ? 0 : deductiblePercent(i)),
    ]);
  }
  return toCsv(GASTOS_HEADERS, rows);
}
