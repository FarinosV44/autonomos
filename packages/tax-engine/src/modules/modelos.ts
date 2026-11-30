import { z } from "zod";
import { Trace, envelope } from "../core";
import { type Dec, ZERO, clampZero, d, eur, min, pct, sum } from "../money";
import { getParams } from "../params";
import { FiscalYearSchema, MoneySchema } from "../schemas";
import { src } from "../sources";
import type { CalculationResult } from "../types";
import { quarterDueDate } from "./calendar";

/* ------------------------------------------------------------------ */
/* Modelo 130 — pago fraccionado IRPF, estimación directa              */
/* ------------------------------------------------------------------ */

export const Modelo130InputSchema = z.object({
  fiscalYear: FiscalYearSchema,
  quarter: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
  /** Ingresos computables acumulados desde el 1 de enero hasta el fin del trimestre. */
  cumulativeIncome: MoneySchema,
  /** Gastos deducibles acumulados (incluida la cuota de autónomos). */
  cumulativeExpenses: MoneySchema.default(0),
  /** Suma de los pagos fraccionados positivos de trimestres anteriores del mismo año. */
  previousPayments: MoneySchema.default(0),
  /** Retenciones e ingresos a cuenta acumulados en el año. */
  cumulativeWithholdings: MoneySchema.default(0),
  /** Resultados negativos de trimestres anteriores pendientes de deducir (casilla 15). */
  previousNegativeResults: MoneySchema.default(0),
  /** Rendimiento neto de actividades del año anterior (para la minoración del art. 110.3.c RIRPF). */
  previousYearNetIncome: z.number().min(-10_000_000).max(100_000_000).optional(),
  /** Incluir la provisión del 5 % de gastos de difícil justificación en estimación directa simplificada. */
  includeHardToJustify: z.boolean().default(false),
});
export type Modelo130Input = z.input<typeof Modelo130InputSchema>;

export interface Modelo130Result {
  boxes: Record<string, number>;
  amountToPay: number;
  isNegative: boolean;
  dueDate: string;
}

export function calculateModelo130(raw: Modelo130Input): CalculationResult<Modelo130Result> {
  const i = Modelo130InputSchema.parse(raw);
  const p = getParams(i.fiscalYear);
  const t = new Trace();
  const c01 = d(i.cumulativeIncome);
  let c02 = d(i.cumulativeExpenses);
  if (i.includeHardToJustify) {
    const pre = c01.minus(c02);
    if (pre.gt(0)) c02 = c02.plus(min(pre.times(pct(p.irpf.edsHardToJustifyRate)), p.irpf.edsHardToJustifyCap));
  }
  const c03 = c01.minus(c02);
  const c04 = c03.gt(0) ? c03.times(pct(p.modelo130.rate)) : ZERO;
  t.add("M130.C01", "Casilla 01 · Ingresos computables acumulados", c01);
  t.add("M130.C02", "Casilla 02 · Gastos fiscalmente deducibles acumulados", c02);
  t.add("M130.C03", "Casilla 03 · Rendimiento neto acumulado", c03);
  t.add("M130.C04", `Casilla 04 · ${p.modelo130.rate} % del rendimiento neto`, c04);
  const c05 = d(i.previousPayments);
  const c06 = d(i.cumulativeWithholdings);
  t.add("M130.C05", "Casilla 05 · Pagos fraccionados de trimestres anteriores", c05.neg());
  t.add("M130.C06", "Casilla 06 · Retenciones e ingresos a cuenta", c06.neg());
  const c07 = c04.minus(c05).minus(c06);
  t.add("M130.C07", "Casilla 07 · Pago fraccionado previo", c07);

  let c13: Dec = ZERO;
  if (i.previousYearNetIncome !== undefined) {
    const row = p.modelo130.minoracion.find(([limit]) => i.previousYearNetIncome! <= limit);
    if (row) c13 = d(row[1]);
  }
  const c12 = clampZero(c07);
  if (c13.gt(0)) t.add("M130.C13", "Casilla 13 · Minoración art. 110.3.c) RIRPF", c13.neg());
  const c14 = c12.minus(c13);
  const c15 = d(i.previousNegativeResults);
  if (c15.gt(0)) t.add("M130.C15", "Casilla 15 · Resultados negativos de trimestres anteriores", c15.neg());
  const c17 = c14.minus(c15);
  const c19 = c17;
  t.add("M130.C19", c19.gt(0) ? "Casilla 19 · Resultado a ingresar" : "Casilla 19 · Resultado negativo (cero a ingresar)", c19);

  return envelope({
    calculation: "modelo_130",
    input: i,
    params: p,
    regime: "IRPF estimación directa — pago fraccionado",
    trace: t,
    result: {
      boxes: Object.fromEntries(
        Object.entries({ "01": c01, "02": c02, "03": c03, "04": c04, "05": c05, "06": c06, "07": c07, "12": c12, "13": c13, "14": c14, "15": c15, "17": c17, "19": c19 }).map(([k, v]) => [k, eur(v)]),
      ),
      amountToPay: eur(clampZero(c19)),
      isNegative: c19.lt(0),
      dueDate: quarterDueDate(i.fiscalYear, i.quarter),
    },
    sources: src("LIRPF", "RIRPF", "AEAT_130"),
    assumptions: [
      "Todos los importes son acumulados del 1 de enero al último día del trimestre.",
      i.includeHardToJustify
        ? "Se incluye la provisión de gastos de difícil justificación en el rendimiento."
        : "No se incluye la provisión de gastos de difícil justificación (criterio prudente: se aplicará en la renta anual).",
    ],
    limitations: [
      "No contempla actividades agrícolas, ganaderas o forestales (pago del 2 %) ni la deducción por adquisición de vivienda (casilla 16).",
      "No sustituye la presentación: es un borrador de cálculo para revisar antes de presentar.",
      "Están exonerados del modelo 130 quienes en el año anterior tuvieron retención en al menos el 70 % de sus ingresos.",
    ],
    warnings: c19.lt(0)
      ? ["Resultado negativo: no hay que ingresar nada este trimestre y el importe podrá restarse en los siguientes del mismo año."]
      : [],
  });
}

/* ------------------------------------------------------------------ */
/* Modelo 303 / IVA trimestral — régimen general                       */
/* ------------------------------------------------------------------ */

const VatLineSchema = z.object({
  base: z.number().min(-100_000_000).max(100_000_000),
  rate: z.union([z.literal(21), z.literal(10), z.literal(4), z.literal(0)]),
});

export const Modelo303InputSchema = z.object({
  fiscalYear: FiscalYearSchema,
  quarter: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
  /** Ventas/servicios: bases imponibles por tipo (IVA repercutido). */
  sales: z.array(VatLineSchema).max(500).default([]),
  /** Compras y gastos con IVA deducible: bases por tipo (IVA soportado en operaciones interiores corrientes). */
  purchases: z.array(VatLineSchema).max(500).default([]),
  /** IVA soportado en bienes de inversión (cuota, no base). */
  investmentVat: MoneySchema.default(0),
  /** Cuotas a compensar de periodos anteriores (casilla 110). */
  previousCompensation: MoneySchema.default(0),
  /** En el 4T: solicitar devolución si sale a devolver (si no, se compensa en el siguiente año). */
  requestRefund: z.boolean().default(false),
});
export type Modelo303Input = z.input<typeof Modelo303InputSchema>;

export interface Modelo303Result {
  outputVatByRate: Array<{ rate: number; base: number; quota: number }>;
  inputVatByRate: Array<{ rate: number; base: number; quota: number }>;
  totalOutputVat: number;
  totalInputVat: number;
  generalRegimeResult: number;
  compensationApplied: number;
  finalResult: number;
  outcome: "a_ingresar" | "a_compensar" | "a_devolver" | "sin_actividad";
  dueDate: string;
}

function groupByRate(lines: Array<{ base: number; rate: number }>) {
  const map = new Map<number, Dec>();
  for (const l of lines) map.set(l.rate, (map.get(l.rate) ?? ZERO).plus(l.base));
  return [...map.entries()]
    .sort(([a], [b]) => b - a)
    .map(([rate, base]) => ({ rate, base, quota: base.times(pct(rate)) }));
}

export function calculateModelo303(raw: Modelo303Input): CalculationResult<Modelo303Result> {
  const i = Modelo303InputSchema.parse(raw);
  const p = getParams(i.fiscalYear);
  const t = new Trace();
  const out = groupByRate(i.sales);
  const inp = groupByRate(i.purchases);
  for (const g of out) t.add(`M303.DEVENGADO.${g.rate}`, `IVA repercutido al ${g.rate} % sobre ${eur(g.base)} €`, g.quota);
  const totalOut = sum(out.map((g) => g.quota));
  t.add("M303.C27", "Casilla 27 · Total cuota devengada", totalOut);
  for (const g of inp) t.add(`M303.DEDUCIBLE.${g.rate}`, `IVA soportado al ${g.rate} % sobre ${eur(g.base)} €`, g.quota.neg());
  const inv = d(i.investmentVat);
  if (inv.gt(0)) t.add("M303.BIENES_INVERSION", "IVA soportado en bienes de inversión", inv.neg());
  const totalIn = sum(inp.map((g) => g.quota)).plus(inv);
  t.add("M303.C45", "Casilla 45 · Total a deducir", totalIn.neg());
  const c46 = totalOut.minus(totalIn);
  t.add("M303.C46", "Casilla 46 · Resultado régimen general", c46);
  const comp = c46.gt(0) ? min(c46, i.previousCompensation) : ZERO;
  if (comp.gt(0)) t.add("M303.C78", "Casilla 78 · Cuotas a compensar de periodos anteriores aplicadas", comp.neg());
  const final = c46.minus(comp);
  t.add("M303.C71", "Casilla 71 · Resultado de la liquidación", final);

  let outcome: Modelo303Result["outcome"];
  if (i.sales.length === 0 && i.purchases.length === 0 && inv.isZero()) outcome = "sin_actividad";
  else if (final.gt(0)) outcome = "a_ingresar";
  else if (final.isZero()) outcome = "sin_actividad";
  else outcome = i.quarter === 4 && i.requestRefund ? "a_devolver" : "a_compensar";

  const fmt = (gs: ReturnType<typeof groupByRate>) => gs.map((g) => ({ rate: g.rate, base: eur(g.base), quota: eur(g.quota) }));
  return envelope({
    calculation: "modelo_303",
    input: i,
    params: p,
    regime: "IVA régimen general",
    trace: t,
    result: {
      outputVatByRate: fmt(out),
      inputVatByRate: fmt(inp),
      totalOutputVat: eur(totalOut),
      totalInputVat: eur(totalIn),
      generalRegimeResult: eur(c46),
      compensationApplied: eur(comp),
      finalResult: eur(final),
      outcome,
      dueDate: quarterDueDate(i.fiscalYear, i.quarter),
    },
    sources: src("LIVA", "AEAT_303"),
    assumptions: ["Todo el IVA soportado indicado es deducible al 100 % (sin prorrata, afectación plena)."],
    limitations: [
      "No incluye operaciones intracomunitarias, inversión del sujeto pasivo, recargo de equivalencia, criterio de caja ni prorrata.",
      "Las ventas exentas o no sujetas deben introducirse con tipo 0 % solo a efectos informativos.",
    ],
    warnings:
      outcome === "a_compensar" && i.quarter !== 4
        ? ["Resultado negativo: se compensa en los trimestres siguientes. Solo puedes pedir la devolución en el 4T (o en el REDEME)."]
        : [],
  });
}
