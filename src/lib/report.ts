import { cents, text, toCsv, type CsvCell } from "./csv";

/** Lo mínimo del resumen del panel (`summarize`) que necesita el informe. */
export interface ReportSource {
  year: number;
  quarter: number;
  quarterly: ReadonlyArray<{ quarter: 1 | 2 | 3 | 4; invoiceCount: number; incomeCents: number; expenseCents: number; vatOutCents: number; vatInCents: number; withholdingCents: number }>;
  m303ByQuarter: ReadonlyMap<number, { result: { finalResult: number } }>;
  m130ByQuarter: ReadonlyMap<number, { result: { amountToPay: number } }>;
}

export interface ReportRow {
  /** 1-4 para un trimestre, null para el total del ejercicio. */
  quarter: 1 | 2 | 3 | 4 | null;
  label: string;
  invoiceCount: number;
  incomeCents: number;
  expenseCents: number;
  profitCents: number;
  vatOutCents: number;
  vatInCents: number;
  /** Resultado del 303 (positivo a ingresar, negativo a compensar); null si el trimestre aún no ha empezado. */
  vat303Cents: number | null;
  withholdingCents: number;
  /** 130 a ingresar; null si no presenta 130 o el trimestre no ha empezado. */
  irpf130Cents: number | null;
}

const toCents = (euros: number) => Math.round(euros * 100);

export function buildReport(s: ReportSource): { rows: ReportRow[]; total: ReportRow } {
  const rows: ReportRow[] = s.quarterly.map((q) => ({
    quarter: q.quarter,
    label: `${q.quarter}T ${s.year}`,
    invoiceCount: q.invoiceCount,
    incomeCents: q.incomeCents,
    expenseCents: q.expenseCents,
    profitCents: q.incomeCents - q.expenseCents,
    vatOutCents: q.vatOutCents,
    vatInCents: q.vatInCents,
    vat303Cents: s.m303ByQuarter.has(q.quarter) ? toCents(s.m303ByQuarter.get(q.quarter)!.result.finalResult) : null,
    withholdingCents: q.withholdingCents,
    irpf130Cents: s.m130ByQuarter.has(q.quarter) ? toCents(s.m130ByQuarter.get(q.quarter)!.result.amountToPay) : null,
  }));
  const sum = (pick: (r: ReportRow) => number) => rows.reduce((a, r) => a + pick(r), 0);
  const sumOrNull = (pick: (r: ReportRow) => number | null) => (rows.some((r) => pick(r) !== null) ? rows.reduce((a, r) => a + (pick(r) ?? 0), 0) : null);
  const total: ReportRow = {
    quarter: null,
    label: `Ejercicio ${s.year}`,
    invoiceCount: sum((r) => r.invoiceCount),
    incomeCents: sum((r) => r.incomeCents),
    expenseCents: sum((r) => r.expenseCents),
    profitCents: sum((r) => r.profitCents),
    vatOutCents: sum((r) => r.vatOutCents),
    vatInCents: sum((r) => r.vatInCents),
    vat303Cents: sumOrNull((r) => r.vat303Cents),
    withholdingCents: sum((r) => r.withholdingCents),
    irpf130Cents: sumOrNull((r) => r.irpf130Cents),
  };
  return { rows, total };
}

/** Ejercicio (solo los que calcula el motor) y trimestre opcional de un informe; null si no son válidos. */
export function parseReportQuery(rawYear: string | null | undefined, rawQuarter: string | null | undefined, defaultYear: number, supportedYears: readonly number[]): { year: number; quarter: 1 | 2 | 3 | 4 | null } | null {
  let year = defaultYear;
  if (rawYear !== null && rawYear !== undefined && rawYear !== "") {
    if (!/^\d{4}$/.test(rawYear)) return null;
    year = Number(rawYear);
  }
  if (!supportedYears.includes(year)) return null;
  let quarter: 1 | 2 | 3 | 4 | null = null;
  if (rawQuarter !== null && rawQuarter !== undefined && rawQuarter !== "" && rawQuarter !== "all") {
    if (!/^[1-4]$/.test(rawQuarter)) return null;
    quarter = Number(rawQuarter) as 1 | 2 | 3 | 4;
  }
  return { year, quarter };
}

export const REPORT_HEADERS = [
  "Ejercicio",
  "Periodo",
  "Facturas",
  "Ingresos (base)",
  "Gastos deducibles (base)",
  "Beneficio",
  "IVA repercutido",
  "IVA soportado deducible",
  "Resultado modelo 303",
  "Retenciones soportadas",
  "Pago fraccionado modelo 130",
  "Motor fiscal",
] as const;

/**
 * CSV del resumen con el formato y las protecciones de `csv.ts`. Sin `quarter`: los cuatro trimestres y el total del
 * ejercicio; con `quarter`: solo la fila de ese trimestre.
 */
export function reportCsv(year: number, report: { rows: ReportRow[]; total: ReportRow }, engineVersion: string, quarter: 1 | 2 | 3 | 4 | null = null): string {
  const row = (r: ReportRow): CsvCell[] => [
    text(String(year)),
    text(r.quarter ? `${r.quarter}T` : "Total"),
    text(String(r.invoiceCount)),
    cents(r.incomeCents),
    cents(r.expenseCents),
    cents(r.profitCents),
    cents(r.vatOutCents),
    cents(r.vatInCents),
    cents(r.vat303Cents),
    cents(r.withholdingCents),
    cents(r.irpf130Cents),
    text(engineVersion),
  ];
  const lines = quarter ? report.rows.filter((r) => r.quarter === quarter).map(row) : [...report.rows.map(row), row(report.total)];
  return toCsv(REPORT_HEADERS, lines);
}
