/**
 * Facturas emitidas: cobros pendientes (con su IVA) y numeración por serie.
 *
 * Funciones puras y deterministas que no dependen de parámetros fiscales. Trabajan en céntimos enteros y
 * con fechas ISO (aaaa-mm-dd, sin zona horaria: «hoy» lo fija quien llama, en hora de Madrid).
 *
 * CRITERIO DE DEVENGO: el IVA de una factura se devenga al prestar el servicio o entregar el bien (art. 75 de la
 * Ley del IVA), no al cobrar. Por eso el IVA de una factura emitida y aún no cobrada ya cuenta en el 303 del
 * trimestre aunque el dinero no esté en la cuenta: aquí se aísla ese importe («IVA de facturas aún no cobradas»).
 * La excepción del régimen especial del criterio de caja (arts. 163 decies y siguientes) no está modelada.
 *
 * NUMERACIÓN: la numeración de las facturas de una misma serie debe ser correlativa (art. 6 del Reglamento de
 * facturación, RD 1619/2012). Aquí solo se DETECTAN saltos y repetidos para que el cliente los revise: una factura
 * anulada ocupa su número (no es un salto) y no cuenta como repetida frente a la que la sustituye.
 */
import { z } from "zod";
import { ENGINE_VERSION } from "../core";
import type { LegalSource } from "../types";

const MAX_CENTS = 1e10;
const Cents = z.number().int().min(-MAX_CENTS).max(MAX_CENTS);
const IsoDate = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, "Fecha ISO yyyy-mm-dd");

const LIVA_75: LegalSource = {
  id: "LIVA",
  title: "Ley 37/1992, del Impuesto sobre el Valor Añadido",
  url: "https://www.boe.es/buscar/act.php?id=BOE-A-1992-28740",
  reference: "Art. 75 (devengo del impuesto en entregas de bienes y prestaciones de servicios) y art. 80.Cuatro (modificación de la base imponible por impago)",
};
const LIVA_99: LegalSource = {
  id: "LIVA",
  title: "Ley 37/1992, del Impuesto sobre el Valor Añadido",
  url: "https://www.boe.es/buscar/act.php?id=BOE-A-1992-28740",
  reference: "Art. 99 (las cuotas soportadas se deducen en la declaración-liquidación del periodo en que se reciben, no al pagarlas)",
};
const RIRPF_78: LegalSource = {
  id: "RIRPF",
  title: "Real Decreto 439/2007, Reglamento del IRPF",
  url: "https://www.boe.es/buscar/act.php?id=BOE-A-2007-6820",
  reference: "Art. 78.1 (la obligación de retener nace en el momento del pago o abono de los rendimientos)",
};
const RD_1619: LegalSource = {
  id: "RD_1619_2012",
  title: "Real Decreto 1619/2012, Reglamento por el que se regulan las obligaciones de facturación",
  url: "https://www.boe.es/eli/es/rd/2012/11/30/1619/con",
  reference: "Art. 6 (número y, en su caso, serie; numeración correlativa dentro de cada serie)",
};

/* ------------------------------------------------------------------ */
/* Cobros pendientes                                                   */
/* ------------------------------------------------------------------ */

export const ReceivableSchema = z.object({
  id: z.string().min(1).max(100),
  issueDate: IsoDate,
  /** Vencimiento pactado; sin él nunca se considera vencida (no suponemos un plazo). */
  dueDate: IsoDate.nullish(),
  /** unknown se trata como cobrada (el panel lo supone así hoy); solo «pending» cuenta como pendiente. */
  paymentStatus: z.enum(["unknown", "pending", "paid"]),
  vatCents: Cents,
  totalCents: Cents,
});
export type ReceivableInput = z.input<typeof ReceivableSchema>;

export const ReceivablesInputSchema = z.object({
  entries: z.array(ReceivableSchema).max(100_000),
  /** Fecha de hoy (aaaa-mm-dd, hora de Madrid). */
  today: IsoDate,
});
export type ReceivablesInput = z.input<typeof ReceivablesInputSchema>;

export interface ReceivablesResult {
  engineVersion: string;
  pendingCount: number;
  /** Total de las facturas pendientes de cobro (con IVA y ya sin la retención del cliente). */
  pendingTotalCents: number;
  /** IVA de las facturas pendientes de cobro: ya devengado, se ingresa en el 303 aunque no se haya cobrado. */
  pendingVatCents: number;
  overdueCount: number;
  overdueTotalCents: number;
  /** Ids de las facturas vencidas (vencimiento anterior a hoy y sin cobrar). */
  overdueIds: string[];
  /** Días de retraso de cada factura vencida, por id. */
  overdueDays: Record<string, number>;
  sources: LegalSource[];
}

/** Días naturales entre dos fechas ISO (b - a), calculados en UTC para no depender de la zona horaria ni del cambio de hora. */
export function daysBetween(a: string, b: string): number {
  const t = (s: string) => Date.UTC(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10)));
  return Math.round((t(b) - t(a)) / 86_400_000);
}

export function analyzeReceivables(raw: ReceivablesInput): ReceivablesResult {
  const i = ReceivablesInputSchema.parse(raw);
  let pendingCount = 0;
  let pendingTotalCents = 0;
  let pendingVatCents = 0;
  let overdueTotalCents = 0;
  const overdueIds: string[] = [];
  const overdueDays: Record<string, number> = {};
  for (const e of i.entries) {
    if (e.paymentStatus !== "pending") continue;
    pendingCount += 1;
    pendingTotalCents += e.totalCents;
    pendingVatCents += e.vatCents;
    if (e.dueDate && e.dueDate < i.today) {
      overdueIds.push(e.id);
      overdueDays[e.id] = daysBetween(e.dueDate, i.today);
      overdueTotalCents += e.totalCents;
    }
  }
  return { engineVersion: ENGINE_VERSION, pendingCount, pendingTotalCents, pendingVatCents, overdueCount: overdueIds.length, overdueTotalCents, overdueIds, overdueDays, sources: [LIVA_75] };
}

/* ------------------------------------------------------------------ */
/* Pagos pendientes (facturas de gastos recibidas)                      */
/* ------------------------------------------------------------------ */

/** Días de antelación con que un pago próximo se avisa como «vence pronto». */
export const DUE_SOON_DAYS = 7;

export const PayableSchema = z.object({
  id: z.string().min(1).max(100),
  issueDate: IsoDate,
  /** Vencimiento pactado; sin él nunca se considera vencida (no suponemos un plazo). */
  dueDate: IsoDate.nullish(),
  /** unknown se trata como pagada (el panel lo supone así hoy); solo «pending» cuenta como pendiente de pago. */
  paymentStatus: z.enum(["unknown", "pending", "paid"]),
  /** Retención practicada aún NO asignada a ningún 111/115 (gasto pendiente y sin fecha de pago): al pagar, es de Hacienda. */
  withholdingCents: Cents.default(0),
  /** Lo que se paga al proveedor: base + IVA − la retención que se le practica (esa parte se ingresa a Hacienda). */
  totalCents: Cents,
});
export type PayableInput = z.input<typeof PayableSchema>;

export const PayablesInputSchema = z.object({
  entries: z.array(PayableSchema).max(100_000),
  /** Fecha de hoy (aaaa-mm-dd, hora de Madrid). */
  today: IsoDate,
});
export type PayablesInput = z.input<typeof PayablesInputSchema>;

export interface PayablesResult {
  engineVersion: string;
  pendingCount: number;
  /** Retenciones de esos gastos pendientes que aún no figuran en ningún modelo: se deben a Hacienda al pagar. */
  pendingWithholdingCents: number;
  /** Total de las facturas de gastos pendientes de pago (con IVA y ya sin la retención). */
  pendingTotalCents: number;
  overdueCount: number;
  overdueTotalCents: number;
  /** Ids de las facturas vencidas (vencimiento anterior a hoy y sin pagar). */
  overdueIds: string[];
  /** Días de retraso de cada factura vencida, por id. */
  overdueDays: Record<string, number>;
  /** Pendientes que vencen hoy o en los próximos `DUE_SOON_DAYS` días. */
  dueSoonCount: number;
  dueSoonTotalCents: number;
  dueSoonIds: string[];
  sources: LegalSource[];
}

/**
 * Facturas de gastos pendientes de pago. No cambia ningún impuesto: el IVA soportado se deduce al registrar la factura
 * (art. 99 LIVA) y la retención se devenga al pagar (art. 78.1 RIRPF), pero el dinero sigue en tu cuenta hasta que pagas.
 */
export function analyzePayables(raw: PayablesInput): PayablesResult {
  const i = PayablesInputSchema.parse(raw);
  let pendingCount = 0;
  let pendingWithholdingCents = 0;
  let pendingTotalCents = 0;
  let overdueTotalCents = 0;
  let dueSoonTotalCents = 0;
  const overdueIds: string[] = [];
  const dueSoonIds: string[] = [];
  const overdueDays: Record<string, number> = {};
  for (const e of i.entries) {
    if (e.paymentStatus !== "pending") continue;
    pendingCount += 1;
    pendingWithholdingCents += e.withholdingCents;
    pendingTotalCents += e.totalCents;
    if (!e.dueDate) continue;
    if (e.dueDate < i.today) {
      overdueIds.push(e.id);
      overdueDays[e.id] = daysBetween(e.dueDate, i.today);
      overdueTotalCents += e.totalCents;
    } else if (daysBetween(i.today, e.dueDate) <= DUE_SOON_DAYS) {
      dueSoonIds.push(e.id);
      dueSoonTotalCents += e.totalCents;
    }
  }
  return {
    engineVersion: ENGINE_VERSION,
    pendingCount,
    pendingTotalCents,
    pendingWithholdingCents,
    overdueCount: overdueIds.length,
    overdueTotalCents,
    overdueIds,
    overdueDays,
    dueSoonCount: dueSoonIds.length,
    dueSoonTotalCents,
    dueSoonIds,
    sources: [LIVA_99, RIRPF_78],
  };
}

/* ------------------------------------------------------------------ */
/* Numeración por serie                                                */
/* ------------------------------------------------------------------ */

export const NumberedInvoiceSchema = z.object({
  id: z.string().min(1).max(100),
  series: z.string().max(20).nullish(),
  number: z.string().max(60).nullish(),
  issueDate: IsoDate,
  /** Anulada: ocupa su número (no es un salto) y no cuenta como repetida. */
  voided: z.boolean().default(false),
});
export type NumberedInvoiceInput = z.input<typeof NumberedInvoiceSchema>;

export const NumberingInputSchema = z.object({
  entries: z.array(NumberedInvoiceSchema).max(100_000),
});
export type NumberingInput = z.input<typeof NumberingInputSchema>;

export interface NumberingGap {
  /** Primer y último número que faltan (ambos incluidos). */
  from: number;
  to: number;
  /** Texto del primer y del último número que faltan, con su prefijo y ceros (p. ej. «2026/003»). */
  fromLabel: string;
  toLabel: string;
  count: number;
}

export interface NumberingDuplicate {
  label: string;
  ids: string[];
}

export interface NumberingSeriesReport {
  /** Serie (cadena vacía si no tiene) y prefijo del número (lo que precede al contador final), por ejercicio. */
  series: string;
  prefix: string;
  year: number;
  count: number;
  firstLabel: string;
  lastLabel: string;
  gaps: NumberingGap[];
  duplicates: NumberingDuplicate[];
  /** Facturas cuya fecha es anterior a la de una factura de número menor (numeración y fechas no van a la par). */
  outOfOrderIds: string[];
}

export interface NumberingResult {
  engineVersion: string;
  reports: NumberingSeriesReport[];
  /** Facturas sin número o cuyo número no termina en un contador (no se pueden comprobar). */
  unnumberedIds: string[];
  /** Hay algún salto, repetido o desorden. */
  hasIssues: boolean;
  /** Ids con algún problema (para marcarlas en el listado). */
  flaggedIds: string[];
  sources: LegalSource[];
}

const MAX_GAP_RANGES = 50;

/** Separa «2026/003» en prefijo «2026/» y contador 3 (con su anchura, 3). Sin dígitos finales → null. */
function splitNumber(raw: string): { prefix: string; counter: number; width: number } | null {
  const m = /^(.*?)(\d{1,12})$/.exec(raw.trim());
  if (!m) return null;
  return { prefix: m[1], counter: Number(m[2]), width: m[2].length };
}

const label = (prefix: string, counter: number, width: number) => `${prefix}${String(counter).padStart(width, "0")}`;

export function analyzeInvoiceNumbering(raw: NumberingInput): NumberingResult {
  const i = NumberingInputSchema.parse(raw);
  const unnumberedIds: string[] = [];
  type Item = { id: string; counter: number; width: number; date: string; voided: boolean };
  const groups = new Map<string, { series: string; prefix: string; year: number; items: Item[] }>();
  for (const e of i.entries) {
    const parts = e.number && e.number.trim() !== "" ? splitNumber(e.number) : null;
    if (!parts) {
      unnumberedIds.push(e.id);
      continue;
    }
    const series = (e.series ?? "").trim();
    const year = Number(e.issueDate.slice(0, 4));
    const key = `${series}\u0000${parts.prefix}\u0000${year}`;
    const g = groups.get(key) ?? { series, prefix: parts.prefix, year, items: [] };
    g.items.push({ id: e.id, counter: parts.counter, width: parts.width, date: e.issueDate, voided: e.voided });
    groups.set(key, g);
  }

  const flagged = new Set<string>();
  const reports: NumberingSeriesReport[] = [];
  for (const g of groups.values()) {
    const items = [...g.items].sort((a, b) => a.counter - b.counter || a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
    const width = Math.max(...items.map((x) => x.width));
    // Repetidos: mismo contador en facturas no anuladas.
    const byCounter = new Map<number, Item[]>();
    for (const it of items) if (!it.voided) byCounter.set(it.counter, [...(byCounter.get(it.counter) ?? []), it]);
    const duplicates: NumberingDuplicate[] = [];
    for (const [counter, list] of [...byCounter.entries()].sort((a, b) => a[0] - b[0])) {
      if (list.length > 1) {
        duplicates.push({ label: label(g.prefix, counter, width), ids: list.map((x) => x.id) });
        for (const x of list) flagged.add(x.id);
      }
    }
    // Saltos: contadores distintos (anuladas incluidas, ocupan su número) que no son correlativos.
    const distinct = [...new Set(items.map((x) => x.counter))].sort((a, b) => a - b);
    const gaps: NumberingGap[] = [];
    for (let k = 1; k < distinct.length; k++) {
      const prev = distinct[k - 1];
      const cur = distinct[k];
      if (cur - prev > 1) {
        const from = prev + 1;
        const to = cur - 1;
        gaps.push({ from, to, fromLabel: label(g.prefix, from, width), toLabel: label(g.prefix, to, width), count: to - from + 1 });
        for (const x of items) if (x.counter === prev || x.counter === cur) flagged.add(x.id);
      }
    }
    // Desorden: una factura más antigua que la de un número anterior (por contador).
    const outOfOrder: string[] = [];
    let latest = "";
    for (const it of items) {
      if (latest && it.date < latest) {
        outOfOrder.push(it.id);
        flagged.add(it.id);
      }
      if (it.date > latest) latest = it.date;
    }
    reports.push({
      series: g.series,
      prefix: g.prefix,
      year: g.year,
      count: items.length,
      firstLabel: label(g.prefix, distinct[0], width),
      lastLabel: label(g.prefix, distinct[distinct.length - 1], width),
      gaps: gaps.slice(0, MAX_GAP_RANGES),
      duplicates,
      outOfOrderIds: outOfOrder,
    });
  }
  reports.sort((a, b) => a.year - b.year || a.series.localeCompare(b.series) || a.prefix.localeCompare(b.prefix));
  const hasIssues = reports.some((r) => r.gaps.length > 0 || r.duplicates.length > 0 || r.outOfOrderIds.length > 0);
  return { engineVersion: ENGINE_VERSION, reports, unnumberedIds, hasIssues, flaggedIds: [...flagged], sources: [RD_1619] };
}
