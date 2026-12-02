import { ledgerQuarterOf, portionCents } from "@cuadra/tax-engine";
import { categoryLabel } from "./expense-categories";
import { cents, percent, text, toCsv, type CsvCell } from "./csv";
import { deductiblePercent, vatDeductiblePercent } from "./ledger-entry";
import type { AssetResult } from "@cuadra/tax-engine";

/**
 * Informes por cliente y por categoría (#28). Funciones puras sobre las facturas confirmadas: no calculan impuestos, solo
 * agrupan y suman céntimos enteros con las mismas funciones que el libro registro (`deductiblePercent`, `portionCents`).
 */

export interface GroupInvoice {
  id: string;
  direction: "issued" | "received";
  issue_date: string;
  counterparty_name: string | null;
  counterparty_tax_id?: string | null;
  base_cents: number | string;
  vat_cents: number | string;
  withholding_cents: number | string;
  total_cents: number | string;
  category: string | null;
  status: string;
  deductibility: string;
  deductible_share: number | string | null;
  deductible_share_iva?: number | string | null;
  payment_status?: "unknown" | "pending" | "paid" | null;
}

type Quarter = 1 | 2 | 3 | 4 | null;
const safe = (v: number | string): number => {
  const n = Number(v);
  return Number.isSafeInteger(n) && Math.abs(n) <= 1e10 ? n : 0;
};

function inScope(i: GroupInvoice, year: number, quarter: Quarter, direction: "issued" | "received"): boolean {
  if (i.status !== "confirmed" || i.direction !== direction || !i.issue_date.startsWith(`${year}-`)) return false;
  return quarter === null || ledgerQuarterOf(i.issue_date) === quarter;
}

export interface ClientRow {
  key: string;
  name: string;
  taxId: string | null;
  invoiceCount: number;
  baseCents: number;
  vatCents: number;
  withholdingCents: number;
  totalCents: number;
  /** Total (con IVA y sin retención) de las facturas aún pendientes de cobro. */
  pendingCents: number;
}

/** Ingresos por cliente: facturas emitidas confirmadas agrupadas por NIF (o, sin NIF, por nombre). De mayor a menor base. */
export function buildClientReport(invoices: readonly GroupInvoice[], year: number, quarter: Quarter): { rows: ClientRow[]; total: Omit<ClientRow, "key" | "name" | "taxId"> } {
  const map = new Map<string, ClientRow>();
  for (const i of invoices) {
    if (!inScope(i, year, quarter, "issued")) continue;
    const taxId = i.counterparty_tax_id?.trim().toUpperCase() || null;
    const name = i.counterparty_name?.trim() || "Sin nombre";
    const key = taxId ? `nif:${taxId}` : `nombre:${name.toLocaleLowerCase("es")}`;
    const row = map.get(key) ?? { key, name, taxId, invoiceCount: 0, baseCents: 0, vatCents: 0, withholdingCents: 0, totalCents: 0, pendingCents: 0 };
    row.invoiceCount += 1;
    row.baseCents += safe(i.base_cents);
    row.vatCents += safe(i.vat_cents);
    row.withholdingCents += safe(i.withholding_cents);
    row.totalCents += safe(i.total_cents);
    if (i.payment_status === "pending") row.pendingCents += safe(i.total_cents);
    map.set(key, row);
  }
  const rows = [...map.values()].sort((a, b) => b.baseCents - a.baseCents || a.name.localeCompare(b.name, "es"));
  const sum = (pick: (r: ClientRow) => number) => rows.reduce((s, r) => s + pick(r), 0);
  return { rows, total: { invoiceCount: sum((r) => r.invoiceCount), baseCents: sum((r) => r.baseCents), vatCents: sum((r) => r.vatCents), withholdingCents: sum((r) => r.withholdingCents), totalCents: sum((r) => r.totalCents), pendingCents: sum((r) => r.pendingCents) } };
}

export interface CategoryRow {
  /** Clave de la categoría; «amortizacion» es la fila de la amortización de bienes. */
  key: string;
  label: string;
  invoiceCount: number;
  baseCents: number;
  vatCents: number;
  /** Parte de la base que reduce el rendimiento del IRPF (gasto corriente; la amortización de un bien va en su fila). */
  deductibleBaseCents: number;
  /** IVA soportado deducible. */
  deductibleVatCents: number;
}

export const AMORTIZATION_KEY = "amortizacion";

/**
 * Gastos por categoría: facturas recibidas confirmadas con su parte deducible. Las facturas vinculadas a un bien se cuentan
 * con IRPF 0 (su amortización las sustituye) y su IVA intacto; la amortización de los bienes del periodo es una fila propia.
 */
export function buildCategoryReport(
  invoices: readonly GroupInvoice[],
  year: number,
  quarter: Quarter,
  amortization: { linkedInvoiceIds: ReadonlySet<string>; assets: readonly Pick<AssetResult, "yearDeductibleCents" | "quarterCumulativeDeductibleCents">[] },
): { rows: CategoryRow[]; total: Omit<CategoryRow, "key" | "label"> } {
  const map = new Map<string, CategoryRow>();
  for (const i of invoices) {
    if (!inScope(i, year, quarter, "received")) continue;
    const key = i.category?.trim() || "sin_categoria";
    const row = map.get(key) ?? { key, label: categoryLabel(i.category?.trim() || null), invoiceCount: 0, baseCents: 0, vatCents: 0, deductibleBaseCents: 0, deductibleVatCents: 0 };
    const base = safe(i.base_cents);
    const vat = safe(i.vat_cents);
    row.invoiceCount += 1;
    row.baseCents += base;
    row.vatCents += vat;
    const irpf = amortization.linkedInvoiceIds.has(i.id) ? 0 : deductiblePercent({ deductibility: i.deductibility, deductible_share: i.deductible_share === null ? null : Number(i.deductible_share) });
    row.deductibleBaseCents += portionCents(base, irpf);
    row.deductibleVatCents += portionCents(vat, vatDeductiblePercent({ deductibility: i.deductibility, deductible_share: i.deductible_share === null ? null : Number(i.deductible_share), deductible_share_iva: i.deductible_share_iva ?? null }));
    map.set(key, row);
  }
  const rows = [...map.values()].sort((a, b) => b.deductibleBaseCents - a.deductibleBaseCents || a.label.localeCompare(b.label, "es"));
  // Amortización del periodo: la del ejercicio completo, o la del trimestre elegido (acumulado del trimestre − el anterior).
  const amort = amortization.assets.reduce((s, a) => s + (quarter === null ? a.yearDeductibleCents : a.quarterCumulativeDeductibleCents[quarter - 1] - (quarter === 1 ? 0 : a.quarterCumulativeDeductibleCents[quarter - 2])), 0);
  if (amort !== 0 || amortization.assets.length > 0) rows.push({ key: AMORTIZATION_KEY, label: "Amortización de bienes", invoiceCount: 0, baseCents: 0, vatCents: 0, deductibleBaseCents: amort, deductibleVatCents: 0 });
  const sum = (pick: (r: CategoryRow) => number) => rows.reduce((s, r) => s + pick(r), 0);
  return { rows, total: { invoiceCount: sum((r) => r.invoiceCount), baseCents: sum((r) => r.baseCents), vatCents: sum((r) => r.vatCents), deductibleBaseCents: sum((r) => r.deductibleBaseCents), deductibleVatCents: sum((r) => r.deductibleVatCents) } };
}

const period = (quarter: Quarter) => (quarter ? `${quarter}T` : "Ejercicio");

export const CLIENT_HEADERS = ["Ejercicio", "Periodo", "Cliente", "NIF/CIF", "Facturas", "Base imponible", "IVA", "Retención", "Total", "Pendiente de cobro", "Motor fiscal"] as const;
export function clientReportCsv(year: number, quarter: Quarter, report: ReturnType<typeof buildClientReport>, engineVersion: string): string {
  const row = (r: { name: string; taxId: string | null; invoiceCount: number; baseCents: number; vatCents: number; withholdingCents: number; totalCents: number; pendingCents: number }): CsvCell[] => [
    text(String(year)), text(period(quarter)), text(r.name), text(r.taxId), text(String(r.invoiceCount)), cents(r.baseCents), cents(r.vatCents), cents(r.withholdingCents), cents(r.totalCents), cents(r.pendingCents), text(engineVersion),
  ];
  return toCsv(CLIENT_HEADERS, [...report.rows.map(row), row({ name: "Total", taxId: null, ...report.total })]);
}

export const CATEGORY_HEADERS = ["Ejercicio", "Periodo", "Categoría", "Facturas", "Base imponible", "IVA", "Gasto deducible (IRPF)", "IVA deducible", "Motor fiscal"] as const;
export function categoryReportCsv(year: number, quarter: Quarter, report: ReturnType<typeof buildCategoryReport>, engineVersion: string): string {
  const row = (r: { label: string; invoiceCount: number; baseCents: number; vatCents: number; deductibleBaseCents: number; deductibleVatCents: number }): CsvCell[] => [
    text(String(year)), text(period(quarter)), text(r.label), text(String(r.invoiceCount)), cents(r.baseCents), cents(r.vatCents), cents(r.deductibleBaseCents), cents(r.deductibleVatCents), text(engineVersion),
  ];
  return toCsv(CATEGORY_HEADERS, [...report.rows.map(row), row({ label: "Total", ...report.total })]);
}

/** Cuadro de amortización por bien en CSV: una fila por bien y año del calendario, desde la puesta en funcionamiento. */
export const AMORTIZATION_HEADERS = ["Bien", "Tipo", "Grupo de la tabla", "Puesta en funcionamiento", "Coste sin IVA deducible", "Método", "Coeficiente anual", "Afecto a la actividad", "Año", "Días", "Amortización del bien", "Amortización deducible", "Amortizado acumulado", "Pendiente de amortizar", "Motor fiscal"] as const;
export function amortizationCsv(assets: readonly AssetResult[], engineVersion: string): string {
  const rows: CsvCell[][] = [];
  for (const a of assets) {
    for (const s of a.schedule) {
      rows.push([
        text(a.name), text(a.kindLabel), text(a.tableGroup), { t: "date", v: a.inServiceDate }, cents(a.costCents), text(a.method === "free" ? "Libertad de amortización" : "Lineal por días"), percent(a.coefficientPercent), percent(a.businessUsePercent),
        text(String(s.year)), text(`${s.days}/${s.daysInYear}`), cents(s.grossCents), cents(s.deductibleCents), cents(s.accumulatedCents), cents(s.pendingCents), text(engineVersion),
      ]);
    }
  }
  return toCsv(AMORTIZATION_HEADERS, rows);
}
