/**
 * Libros registro (ingresos y gastos) y sus totales por trimestre.
 *
 * Función pura y determinista: agrupa asientos ya registrados por trimestre natural y suma
 * importes. NO depende de parámetros fiscales (no hay tipos ni escalas), por eso sirve para
 * cualquier ejercicio. Todo se opera en céntimos enteros; lo único que se redondea es la parte
 * deducible de un gasto de uso mixto (a céntimos, half-up, asiento a asiento, igual que se
 * anotaría en el libro).
 *
 * Es la ÚNICA fuente de las cifras agregadas del panel: el modelo 130 (ingresos, gastos y
 * retenciones acumulados) y el 303 (bases y cuotas por tipo) se alimentan de estos totales, de
 * modo que el libro, el 130 y el 303 nunca discrepan ni en un céntimo. La cuota de IVA es la
 * registrada en cada factura (la que figura en ella), no se recalcula como tipo × suma de bases.
 *
 * Referencia del formato: Orden HAC/773/2019 y «Formatos de los Libros Registro de IVA e IRPF»
 * (AEAT, Especificaciones 2025-2026, V.18.02.2026): libro de ventas e ingresos / facturas
 * expedidas y libro de compras y gastos / facturas recibidas, con «Periodo» 1T-4T según la
 * fecha de la operación (validación 11 del diseño de registro LSI).
 */
import { z } from "zod";
import { ENGINE_VERSION } from "../core";
import { D } from "../money";
import { SOURCES } from "../sources";
import type { LegalSource } from "../types";

export const LEDGER_QUARTERS = [1, 2, 3, 4] as const;
export type LedgerQuarter = (typeof LEDGER_QUARTERS)[number];

/**
 * Céntimos enteros por asiento, con el mismo tope que las líneas del 303/390 (100 M€ = 10^10
 * céntimos). Con 100 000 asientos como máximo, una suma no pasa de 10^15 < 2^53 ≈ 9·10^15, así
 * que todas las sumas son exactas en `number`.
 */
const MAX_CENTS = 1e10;
const Cents = z.number().int().min(-MAX_CENTS).max(MAX_CENTS);
const IsoDate = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, "Fecha ISO yyyy-mm-dd");

export const LedgerEntrySchema = z.object({
  /** Identificador opaco que se devuelve tal cual (para enlazar con la factura de origen). */
  id: z.string().min(1).max(100),
  direction: z.enum(["issued", "received"]),
  /** Fecha de expedición (yyyy-mm-dd, sin zona horaria). */
  date: IsoDate,
  baseCents: Cents,
  vatCents: Cents,
  /** Tipo de IVA de la factura (%), solo para el desglose por tipo. */
  vatRate: z.number().min(0).max(100).default(0),
  withholdingCents: Cents,
  totalCents: Cents,
  /** % del gasto deducible (0-100). Solo se usa en los recibidos; en los emitidos se ignora. */
  deductiblePercent: z.number().min(0).max(100).default(0),
  /**
   * % deducible del IVA soportado de un gasto, si es distinto del del IRPF (p. ej. vehículo de uso mixto: 50 % en el IVA por
   * presunción del art. 95.Tres.2.ª LIVA y 0 % en el IRPF, art. 22.4 RIRPF). Sin indicar, es el mismo que `deductiblePercent`.
   */
  deductibleVatPercent: z.number().min(0).max(100).optional(),
});
export type LedgerEntryInput = z.input<typeof LedgerEntrySchema>;

export const LedgerInputSchema = z.object({
  year: z.number().int().min(2000).max(2100),
  entries: z.array(LedgerEntrySchema).max(100_000),
  /** Si se indica, `rows` solo contiene los asientos de ese trimestre (los totales son siempre completos). */
  quarter: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]).optional(),
});
export type LedgerInput = z.input<typeof LedgerInputSchema>;

/** Totales de un libro en un periodo, en céntimos. */
export interface LedgerTotals {
  count: number;
  baseCents: number;
  vatCents: number;
  withholdingCents: number;
  totalCents: number;
  /** Solo recibidos: base y cuota de IVA deducibles (según el % de deducibilidad de cada asiento). */
  deductibleBaseCents: number;
  deductibleVatCents: number;
  /** Solo recibidos: base sobre la que se deduce el IVA (base × % de IVA deducible): la casilla 28 del 303. */
  deductibleVatBaseCents: number;
}

/** Desglose de un trimestre por tipo de IVA (para las bases y cuotas del 303). */
export interface LedgerRateTotals extends LedgerTotals {
  rate: number;
}

export interface LedgerRow {
  id: string;
  date: string;
  quarter: LedgerQuarter;
  baseCents: number;
  vatCents: number;
  withholdingCents: number;
  totalCents: number;
  deductibleBaseCents: number;
  deductibleVatCents: number;
  deductibleVatBaseCents: number;
}

export interface LedgerBook {
  /** Asientos ordenados por fecha y, a igual fecha, por id (orden estable). */
  rows: LedgerRow[];
  /** Totales por trimestre natural (1T-4T), siempre los cuatro. */
  quarters: Record<LedgerQuarter, LedgerTotals>;
  /** Desglose por tipo de IVA de cada trimestre, del tipo más alto al más bajo. */
  byRate: Record<LedgerQuarter, LedgerRateTotals[]>;
  /** Total del ejercicio. */
  year: LedgerTotals;
  /** Totales de lo seleccionado (el trimestre pedido o, sin trimestre, el ejercicio). */
  selection: LedgerTotals;
}

export interface LedgerResult {
  engineVersion: string;
  fiscalYear: number;
  quarter: LedgerQuarter | null;
  issued: LedgerBook;
  received: LedgerBook;
  /** Asientos fuera del ejercicio pedido (se ignoran). */
  ignoredOutOfYear: number;
  sources: LegalSource[];
}

const emptyTotals = (): LedgerTotals => ({
  count: 0,
  baseCents: 0,
  vatCents: 0,
  withholdingCents: 0,
  totalCents: 0,
  deductibleBaseCents: 0,
  deductibleVatCents: 0,
  deductibleVatBaseCents: 0,
});

/** Trimestre natural de una fecha ISO. */
export function ledgerQuarterOf(isoDate: string): LedgerQuarter {
  return (Math.floor((Number(isoDate.slice(5, 7)) - 1) / 3) + 1) as LedgerQuarter;
}

/** Parte deducible de un importe en céntimos: importe × % / 100, redondeado half-up a céntimo (abonos simétricos). */
export function portionCents(cents: number, percent: number): number {
  return portion(cents, percent);
}
function portion(cents: number, percent: number): number {
  return new D(cents).times(percent).div(100).toDecimalPlaces(0, D.ROUND_HALF_UP).toNumber();
}

interface InternalRow extends LedgerRow {
  rate: number;
}

function add(t: LedgerTotals, r: LedgerRow) {
  t.count += 1;
  t.baseCents += r.baseCents;
  t.vatCents += r.vatCents;
  t.withholdingCents += r.withholdingCents;
  t.totalCents += r.totalCents;
  t.deductibleBaseCents += r.deductibleBaseCents;
  t.deductibleVatCents += r.deductibleVatCents;
  t.deductibleVatBaseCents += r.deductibleVatBaseCents;
}

function buildBook(rows: InternalRow[], quarter: LedgerQuarter | undefined): LedgerBook {
  const sorted = [...rows].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const quarters = { 1: emptyTotals(), 2: emptyTotals(), 3: emptyTotals(), 4: emptyTotals() } as Record<LedgerQuarter, LedgerTotals>;
  const rateMaps: Record<LedgerQuarter, Map<number, LedgerRateTotals>> = { 1: new Map(), 2: new Map(), 3: new Map(), 4: new Map() };
  const year = emptyTotals();
  for (const r of sorted) {
    add(quarters[r.quarter], r);
    add(year, r);
    const m = rateMaps[r.quarter];
    let g = m.get(r.rate);
    if (!g) m.set(r.rate, (g = { rate: r.rate, ...emptyTotals() }));
    add(g, r);
  }
  const byRate = {} as Record<LedgerQuarter, LedgerRateTotals[]>;
  for (const q of LEDGER_QUARTERS) byRate[q] = [...rateMaps[q].values()].sort((a, b) => b.rate - a.rate);
  const shown = (quarter ? sorted.filter((r) => r.quarter === quarter) : sorted).map(({ rate: _rate, ...row }) => row);
  return { rows: shown, quarters, byRate, year, selection: quarter ? quarters[quarter] : year };
}

/**
 * Construye el libro registro de ingresos (facturas expedidas) y el de gastos (facturas
 * recibidas) de un ejercicio, con totales por trimestre. Los importes de entrada son los
 * registrados en cada asiento; la función no recalcula IVA ni retenciones.
 */
export function buildLedger(input: LedgerInput): LedgerResult {
  const { year, entries, quarter } = LedgerInputSchema.parse(input);
  const issued: InternalRow[] = [];
  const received: InternalRow[] = [];
  let ignoredOutOfYear = 0;
  for (const e of entries) {
    if (Number(e.date.slice(0, 4)) !== year) {
      ignoredOutOfYear += 1;
      continue;
    }
    const isReceived = e.direction === "received";
    // Un abono (importes negativos) mantiene su signo: resta de los totales.
    const deductibleBaseCents = isReceived ? portion(e.baseCents, e.deductiblePercent) : 0;
    const vatPercent = e.deductibleVatPercent ?? e.deductiblePercent;
    const deductibleVatCents = isReceived ? portion(e.vatCents, vatPercent) : 0;
    const deductibleVatBaseCents = isReceived ? portion(e.baseCents, vatPercent) : 0;
    (isReceived ? received : issued).push({
      id: e.id,
      date: e.date,
      quarter: ledgerQuarterOf(e.date),
      rate: e.vatRate,
      baseCents: e.baseCents,
      vatCents: e.vatCents,
      withholdingCents: e.withholdingCents,
      totalCents: e.totalCents,
      deductibleBaseCents,
      deductibleVatCents,
      deductibleVatBaseCents,
    });
  }
  return {
    engineVersion: ENGINE_VERSION,
    fiscalYear: year,
    quarter: quarter ?? null,
    issued: buildBook(issued, quarter),
    received: buildBook(received, quarter),
    ignoredOutOfYear,
    sources: [SOURCES.AEAT_LIBROS],
  };
}
