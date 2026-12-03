import { z } from "zod";
import { Trace, envelope } from "../core";
import { type Dec, ZERO, cents, clampZero, d, esAmount, esRate, eur, min, pct, sum } from "../money";
import { getParams } from "../params";
import { FiscalYearSchema, MoneySchema } from "../schemas";
import { src } from "../sources";
import type { CalculationResult, FiscalYear } from "../types";
import { buildCalendar, quarterDueDate } from "./calendar";
import { laPalmaPaymentApplies } from "./lapalma";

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
  /** Actividades con derecho a la deducción del art. 68.4 LIRPF (Ceuta y Melilla): el porcentaje del art. 110.1.a) se reduce un 60 % (art. 110.2 RIRPF). */
  ceutaMelilla: z.boolean().default(false).describe("Las actividades tienen derecho a la deducción del art. 68.4 LIRPF (Ceuta y Melilla): el 20 % se reduce un 60 % (8 %, art. 110.2 RIRPF)"),
  /**
   * Residente con actividad en La Palma (DA 57.ª LIRPF, RDL 13/2025 y RDL 23/2026): mismo porcentaje reducido que Ceuta y Melilla,
   * solo en los pagos fraccionados cuyo plazo no había empezado al entrar en vigor el real decreto-ley (4T de 2025; 3T y 4T de 2026).
   */
  laPalma: z.boolean().default(false).describe("Actividades con derecho a la deducción del art. 68.4 LIRPF por residir en La Palma (DA 57.ª LIRPF): el 20 % se reduce un 60 % (8 %) solo en el 4T de 2025 y en el 3T y 4T de 2026; en otros trimestres no se aplica"),
});
export type Modelo130Input = z.input<typeof Modelo130InputSchema>;

export interface Modelo130Result {
  boxes: Record<string, number>;
  /** Porcentaje aplicado al rendimiento neto (casilla 04): 20 %, o 8 % con la reducción de Ceuta y Melilla o de La Palma. */
  rate: number;
  amountToPay: number;
  isNegative: boolean;
  dueDate: string;
}

export function calculateModelo130(raw: Modelo130Input): CalculationResult<Modelo130Result> {
  const i = Modelo130InputSchema.parse(raw);
  const p = getParams(i.fiscalYear);
  const t = new Trace();
  // Ceuta y Melilla (art. 110.2 RIRPF) y La Palma (DA 57.ª LIRPF, solo en los trimestres que fija el parámetro del ejercicio): mismo -60 %, sin acumularse.
  const laPalmaApplies = i.laPalma && laPalmaPaymentApplies(p, i.quarter);
  const reduced = i.ceutaMelilla || laPalmaApplies;
  const rate = reduced ? d(p.modelo130.rate).times(d(100).minus(p.modelo130.ceutaMelillaReduction)).div(100) : d(p.modelo130.rate);
  const c01 = d(i.cumulativeIncome);
  let c02 = d(i.cumulativeExpenses);
  if (i.includeHardToJustify) {
    const pre = c01.minus(c02);
    if (pre.gt(0)) c02 = c02.plus(min(pre.times(pct(p.irpf.edsHardToJustifyRate)), p.irpf.edsHardToJustifyCap));
  }
  const c03 = c01.minus(c02);
  const c04 = c03.gt(0) ? c03.times(pct(rate)) : ZERO;
  t.add("M130.C01", "Casilla 01 · Ingresos computables acumulados", c01);
  t.add("M130.C02", "Casilla 02 · Gastos fiscalmente deducibles acumulados", c02);
  t.add("M130.C03", "Casilla 03 · Rendimiento neto acumulado", c03);
  t.add("M130.C04", `Casilla 04 · ${esRate(rate)} % del rendimiento neto`, c04, "EUR", `${esAmount(c03)} × ${esRate(rate)} / 100`);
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
      rate: rate.toDecimalPlaces(2).toNumber(),
      amountToPay: eur(clampZero(c19)),
      isNegative: c19.lt(0),
      dueDate: quarterDueDate(i.fiscalYear, i.quarter),
    },
    sources: [
      ...src("LIRPF", "RIRPF", "AEAT_130").map((s) => {
        if (s.id === "RIRPF" && reduced) return { ...s, reference: "Art. 110.1.a) y 110.2 (porcentaje del 20 % y reducción del 60 % con la deducción del art. 68.4 LIRPF)" };
        if (s.id === "LIRPF" && i.laPalma) return { ...s, reference: "Disposición adicional 57.ª (La Palma), en la redacción del RDL 13/2025 (ejercicio 2025) y del RDL 23/2026 (ejercicio 2026)" };
        return s;
      }),
    ],
    assumptions: [
      ...(reduced
        ? [`El porcentaje de la casilla 04 es el ${esRate(rate)} % (el ${p.modelo130.rate} % del art. 110.1.a del Reglamento del IRPF reducido un ${p.modelo130.ceutaMelillaReduction} %, art. 110.2${laPalmaApplies && !i.ceutaMelilla ? "; La Palma, DA 57.ª de la Ley del IRPF" : ""}). Si solo parte de tus actividades tiene derecho a la deducción, calcula el resto aparte.`]
        : []),
      "Todos los importes son acumulados del 1 de enero al último día del trimestre.",
      i.includeHardToJustify
        ? "Se incluye la provisión de gastos de difícil justificación en el rendimiento."
        : "No se incluye la provisión de gastos de difícil justificación (criterio prudente: se aplicará en la renta anual).",
    ],
    limitations: [
      "No contempla actividades agrícolas, ganaderas o forestales (pago del 2 %) ni la deducción por adquisición de vivienda (casilla 16).",
      "No sustituye la presentación: es un borrador de cálculo para revisar antes de presentar.",
      "Están exonerados del modelo 130 quienes ejercen una actividad profesional y en el año anterior tuvieron retención en al menos el 70 % de sus ingresos de esa actividad (art. 109.2 del Reglamento del IRPF); la excepción no alcanza a las actividades empresariales.",
    ],
    warnings: [
      ...(i.laPalma && !laPalmaApplies
        ? [`La reducción para La Palma (DA 57.ª de la Ley del IRPF) solo se aplica a los pagos fraccionados del ${p.laPalma.fromQuarter}T y posteriores de ${i.fiscalYear}: en este trimestre no se ha aplicado.`]
        : []),
      ...(laPalmaApplies && !i.ceutaMelilla && c05.gt(0)
        ? ["Los pagos de trimestres anteriores (casilla 05) se ingresaron al 20 %, sin la reducción de La Palma: al aplicar ahora el 8 % sobre el rendimiento acumulado el resultado puede salir negativo. Si la casilla 07 sale negativa, la casilla 12 se pone a cero: no va a la casilla 15. El exceso se absorbe solo en los trimestres siguientes, porque la casilla 05 sigue sumando lo ingresado; lo que quede al cierre del año se regulariza en la renta."]
        : []),
      ...(c19.lt(0) ? ["Resultado negativo: no hay que ingresar nada este trimestre y el importe podrá restarse en los siguientes del mismo año."] : []),
    ],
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
  /** Base de los bienes de inversión (valor de adquisición superior a 3.005,06 €, art. 108 LIVA): casilla 30; su cuota va en `investmentVat` (casilla 31). */
  investmentBase: MoneySchema.default(0),
  /** Cuotas a compensar de periodos anteriores (casilla 110). */
  previousCompensation: MoneySchema.default(0),
  /** En el 4T: solicitar devolución si sale a devolver (si no, se compensa en el siguiente año). */
  requestRefund: z.boolean().default(false),
});
export type Modelo303Input = z.input<typeof Modelo303InputSchema>;

export interface Modelo303Result {
  /**
   * Casillas del formulario (importes en euros; los «tipo» y el 65 son porcentajes): 01-09 base, tipo y cuota devengada al 4, 10 y 21 %,
   * 27 total cuota devengada, 28-29 base y cuota soportada en operaciones interiores corrientes, 31 cuota en bienes de inversión,
   * 45 total a deducir, 46 resultado del régimen general, 64 suma de resultados, 65 % del volumen en territorio común (100),
   * 66 atribuible a la Administración del Estado, 78 cuotas a compensar aplicadas, 69 resultado y 71 resultado de la liquidación.
   */
  boxes: Record<string, number>;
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

/**
 * ENTRADA INTERNA (no forma parte de la API pública, REST ni MCP): el 303 que calcula el panel del
 * cliente a partir de su libro registro. Cada línea es la suma, por tipo, de las facturas del
 * periodo: la base y la CUOTA REGISTRADA en ellas (suma de las cuotas de cada factura). Esa cuota
 * se usa tal cual en lugar de recalcular tipo × base, así el 303 coincide al céntimo con el libro.
 * Los topes son los de una suma de hasta 100 000 asientos de 100 M€ (ver ledger.ts).
 */
const MAX_LINE_EUR = 1e13;
export const Vat303InvoiceLineSchema = z
  .object({
    base: z.number().min(-MAX_LINE_EUR).max(MAX_LINE_EUR),
    rate: z.union([z.literal(21), z.literal(10), z.literal(4), z.literal(0)]),
    quota: z.number().min(-MAX_LINE_EUR).max(MAX_LINE_EUR),
  })
  // Una operación al 0 % no tiene cuota: si la tiene, el tipo no es 0 y hay que corregir el dato, no esconderlo.
  .refine((l) => l.rate !== 0 || l.quota === 0, { message: "Una línea al 0 % no puede llevar cuota", path: ["quota"] });

export const Modelo303FromInvoicesInputSchema = Modelo303InputSchema.extend({
  sales: z.array(Vat303InvoiceLineSchema).max(500).default([]),
  purchases: z.array(Vat303InvoiceLineSchema).max(500).default([]),
});
export type Modelo303FromInvoicesInput = z.input<typeof Modelo303FromInvoicesInputSchema>;

function groupByRate(lines: Array<{ base: number; rate: number; quota?: number }>) {
  const map = new Map<number, { base: Dec; unquotedBase: Dec; quota: Dec }>();
  for (const l of lines) {
    const g = map.get(l.rate) ?? { base: ZERO, unquotedBase: ZERO, quota: ZERO };
    g.base = g.base.plus(l.base);
    // Con cuota registrada se suma tal cual; sin ella, se calcula sobre la suma de bases del tipo.
    if (l.quota === undefined) g.unquotedBase = g.unquotedBase.plus(l.base);
    else g.quota = g.quota.plus(l.quota);
    map.set(l.rate, g);
  }
  return [...map.entries()]
    .sort(([a], [b]) => b - a)
    // Cuota de cada tipo redondeada a céntimos; el total es la suma de esas cuotas, como en el formulario.
    .map(([rate, g]) => ({ rate, base: g.base, quota: cents(g.quota.plus(cents(g.unquotedBase.times(pct(rate))))) }));
}

export function calculateModelo303(raw: Modelo303Input): CalculationResult<Modelo303Result> {
  return run303(Modelo303InputSchema.parse(raw));
}

/** 303 del panel a partir del libro registro (cuotas registradas por línea). Uso interno: ver Vat303InvoiceLineSchema. */
export function calculateModelo303FromInvoices(raw: Modelo303FromInvoicesInput): CalculationResult<Modelo303Result> {
  return run303(Modelo303FromInvoicesInputSchema.parse(raw));
}

interface Parsed303 {
  fiscalYear: FiscalYear;
  quarter: 1 | 2 | 3 | 4;
  sales: Array<{ base: number; rate: number; quota?: number }>;
  purchases: Array<{ base: number; rate: number; quota?: number }>;
  investmentVat: number;
  investmentBase: number;
  previousCompensation: number;
  requestRefund: boolean;
}

function run303(i: Parsed303): CalculationResult<Modelo303Result> {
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

  // Casillas del formulario 303 (instrucciones de la AEAT para 2026): 01-03, 04-06 y 07-09 son base, tipo y cuota al 4, 10 y 21 %;
  // 28/29 base y cuota de las operaciones interiores corrientes; 31 cuota de bienes de inversión; 64 = 46 (sin régimen simplificado ni 76);
  // 65 = 100 % (territorio común); 66 = 64 × 65 / 100; 69 = 66 - 78 (sin 77, 68 ni 108); 71 = 69 (sin 70 ni 109).
  const outBox = (rate: 4 | 10 | 21, base: string, tipo: string, quota: string) => {
    const g = out.find((x) => x.rate === rate);
    return { [base]: g ? g.base : ZERO, [tipo]: d(rate), [quota]: g ? g.quota : ZERO };
  };
  const boxValues: Record<string, Dec> = {
    ...outBox(4, "01", "02", "03"),
    ...outBox(10, "04", "05", "06"),
    ...outBox(21, "07", "08", "09"),
    "27": totalOut,
    "28": sum(inp.filter((g) => g.rate > 0).map((g) => g.base)),
    "29": sum(inp.map((g) => g.quota)),
    "30": d(i.investmentBase),
    "31": inv,
    "45": totalIn,
    "46": c46,
    "64": c46,
    "65": d(100),
    "66": c46,
    "78": comp,
    "69": final,
    "71": final,
    // 110: cuotas a compensar pendientes de periodos anteriores; 87: las que quedan para periodos posteriores (solo si se indicaron).
    ...(d(i.previousCompensation).gt(0) ? { "110": d(i.previousCompensation), "87": d(i.previousCompensation).minus(comp) } : {}),
  };
  const fmt = (gs: ReturnType<typeof groupByRate>) => gs.map((g) => ({ rate: g.rate, base: eur(g.base), quota: eur(g.quota) }));
  return envelope({
    calculation: "modelo_303",
    input: i,
    params: p,
    regime: "IVA régimen general",
    trace: t,
    result: {
      boxes: Object.fromEntries(Object.entries(boxValues).map(([k, v]) => [k, eur(v)])),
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
    assumptions: [
      "Todo el IVA soportado indicado es deducible al 100 % (sin prorrata, afectación plena).",
      ...([...i.sales, ...i.purchases].some((l) => l.quota !== undefined) ? ["Las cuotas indicadas en las líneas son las registradas en las facturas y se usan tal cual (no se recalculan como base × tipo)."] : []),
    ],
    limitations: [
      "No incluye operaciones intracomunitarias, inversión del sujeto pasivo, recargo de equivalencia, criterio de caja ni prorrata.",
      "Las ventas exentas o no sujetas deben introducirse con tipo 0 % solo a efectos informativos.",
    ],
    warnings: [
      ...(outcome === "a_compensar" && i.quarter !== 4
        ? ["Resultado negativo: se compensa en los trimestres siguientes. Solo puedes pedir la devolución en el 4T (o en el REDEME)."]
        : []),
      // Abonos y rectificativas: en el formulario no van restando de las casillas 01-09 sino en «Modificación de bases y cuotas».
      ...([...i.sales, ...i.purchases].some((l) => l.base < 0 || (l.quota ?? 0) < 0)
        ? ["Hay importes negativos (abonos o facturas rectificativas). Se restan de la base y la cuota de su tipo, pero en el formulario las rectificaciones se declaran en las casillas 14 y 15 (modificación de bases y cuotas): revisa cómo presentarlas."]
        : []),
      // Las operaciones al 0 % no llevan cuota: no van a las casillas de devengo.
      ...(i.sales.some((l) => l.rate === 0 && l.base !== 0)
        ? ["Hay facturas emitidas al 0 % (exentas o no sujetas): no entran en las casillas de IVA devengado. Decláralas en la casilla que corresponda: 59 o 60 (exentas con derecho a deducción, como entregas intracomunitarias y exportaciones), 120 (exentas sin derecho a deducción) o 122 (no sujetas por reglas de localización). El panel no las calcula."]
        : []),
      ...(i.previousCompensation > 0
        ? ["Has indicado cuotas a compensar de periodos anteriores: la casilla 110 es el importe pendiente y la 78 lo aplicado en este periodo; lo que quede sin aplicar va a la casilla 87 para periodos posteriores."]
        : []),
      ...(d(i.investmentBase).gt(0)
        ? ["La base de los bienes de inversión (casilla 30) y su cuota (31) llevan una regularización por años posteriores (art. 107 y siguientes de la Ley del IVA) que el panel no calcula."]
        : []),
    ],
  });
}

/* ------------------------------------------------------------------ */
/* Modelo 390 — resumen anual del IVA (régimen general)                */
/* ------------------------------------------------------------------ */

export const Modelo390InputSchema = z.object({
  fiscalYear: FiscalYearSchema,
  /** Bases imponibles del año por tipo (ventas y servicios): suma de los cuatro 303. */
  sales: z.array(VatLineSchema).max(500).default([]),
  /** Bases del año de compras y gastos con IVA deducible. */
  purchases: z.array(VatLineSchema).max(500).default([]),
  /** IVA soportado del año en bienes de inversión (cuota). */
  investmentVat: MoneySchema.default(0),
  /** Cuotas a compensar de ejercicios anteriores aplicadas en el año. */
  previousCompensation: MoneySchema.default(0),
  /**
   * Opcional: resultado del régimen general de cada 303 presentado (antes de compensaciones).
   * Si se indica, se comprueba que el resumen anual cuadra con los trimestres.
   */
  quarterlyResults: z.array(z.number().min(-100_000_000).max(100_000_000)).max(4).optional(),
});
export type Modelo390Input = z.input<typeof Modelo390InputSchema>;

export interface Modelo390Result {
  outputVatByRate: Array<{ rate: number; base: number; quota: number }>;
  inputVatByRate: Array<{ rate: number; base: number; quota: number }>;
  totalOutputVat: number;
  totalInputVat: number;
  generalRegimeResult: number;
  compensationApplied: number;
  finalResult: number;
  /** Diferencia entre el resumen anual y la suma de los 303 (si se indicaron). */
  reconciliationDifference: number | null;
  dueDate: string;
}

/** Fecha límite de una declaración anual según el calendario fiscal del motor. */
export function annualDueDate(model: "390" | "347" | "190" | "180", fiscalYear: number): string {
  const due = buildCalendar({ year: fiscalYear + 1, vat: true, operations3005: true, employees: true, rentsPremises: true }).deadlines.find((x) => x.model === model && x.period === String(fiscalYear));
  if (!due) throw new Error(`Sin plazo del modelo ${model} para ${fiscalYear}`);
  return due.date;
}


export function calculateModelo390(raw: Modelo390Input): CalculationResult<Modelo390Result> {
  const i = Modelo390InputSchema.parse(raw);
  const p = getParams(i.fiscalYear);
  const t = new Trace();
  const out = groupByRate(i.sales);
  const inp = groupByRate(i.purchases);
  for (const g of out) t.add(`M390.DEVENGADO.${g.rate}`, `IVA devengado del año al ${g.rate} % sobre ${esAmount(g.base)} €`, g.quota);
  const totalOut = sum(out.map((g) => g.quota));
  t.add("M390.TOTAL_DEVENGADO", "Total de cuotas de IVA devengado en el año", totalOut);
  for (const g of inp) t.add(`M390.DEDUCIBLE.${g.rate}`, `IVA deducible del año al ${g.rate} % sobre ${esAmount(g.base)} €`, g.quota.neg());
  const inv = d(i.investmentVat);
  if (inv.gt(0)) t.add("M390.BIENES_INVERSION", "IVA deducible en bienes de inversión", inv.neg());
  const totalIn = sum(inp.map((g) => g.quota)).plus(inv);
  t.add("M390.TOTAL_DEDUCIBLE", "Total de deducciones del año", totalIn.neg());
  const general = totalOut.minus(totalIn);
  t.add("M390.RESULTADO_RG", "Resultado del régimen general del año", general);
  const comp = general.gt(0) ? min(general, i.previousCompensation) : ZERO;
  if (comp.gt(0)) t.add("M390.COMPENSACION", "Cuotas a compensar de ejercicios anteriores aplicadas", comp.neg());
  const final = general.minus(comp);
  t.add("M390.RESULTADO", "Resultado de las liquidaciones del año", final);

  const warnings: string[] = [];
  const assumptions: string[] = [];
  let diff: Dec | null = null;
  if (i.quarterlyResults && i.quarterlyResults.length > 0) {
    const declared = sum(i.quarterlyResults);
    diff = cents(general).minus(cents(declared));
    t.add("M390.SUMA_303", "Suma de los resultados de tus 303 del año", declared);
    // Cada 303 redondea sus cuotas por tipo: se admite ±0,01 € por trimestre y por tipo de IVA.
    const rates = new Set([...out, ...inp].map((g) => g.rate).filter((r) => r > 0)).size;
    const tolerance = d("0.01").times(i.quarterlyResults.length).times(Math.max(rates, 1));
    if (diff.abs().gt(tolerance)) {
      warnings.push(
        `El resumen anual no cuadra con tus 303: hay ${esAmount(diff.abs())} € de diferencia. Revisa si falta alguna factura o si necesitas una autoliquidación complementaria o rectificativa.`,
      );
    } else if (!diff.isZero()) {
      assumptions.push(`La diferencia de ${esAmount(diff.abs())} € con tus 303 se debe al redondeo de las cuotas de cada trimestre: está dentro de la tolerancia de ${esAmount(tolerance)} €.`);
    }
  }

  const fmt = (gs: ReturnType<typeof groupByRate>) => gs.map((g) => ({ rate: g.rate, base: eur(g.base), quota: eur(g.quota) }));
  return envelope({
    calculation: "modelo_390",
    input: i,
    params: p,
    regime: "IVA régimen general — resumen anual",
    trace: t,
    result: {
      outputVatByRate: fmt(out),
      inputVatByRate: fmt(inp),
      totalOutputVat: eur(totalOut),
      totalInputVat: eur(totalIn),
      generalRegimeResult: eur(general),
      compensationApplied: eur(comp),
      finalResult: eur(final),
      reconciliationDifference: diff === null ? null : eur(diff),
      dueDate: annualDueDate("390", i.fiscalYear),
    },
    sources: src("LIVA", "AEAT_390", "AEAT_CALENDARIO"),
    assumptions: [
      "Las bases son la suma del año (los cuatro trimestres) y todo el IVA soportado indicado es deducible al 100 %.",
      "El 390 es informativo: con él no se ingresa nada. Lo que haya que pagar se paga en el 303 del cuarto trimestre.",
      ...assumptions,
    ],
    limitations: [
      "No incluye operaciones intracomunitarias, inversión del sujeto pasivo, recargo de equivalencia, criterio de caja, prorrata ni regímenes especiales.",
      "No genera el fichero de presentación ni sustituye al formulario de la Agencia Tributaria: es un borrador para revisar las cifras.",
      "No presentan el 390 quienes llevan los libros por el SII ni los sujetos pasivos con periodo de liquidación trimestral que tributan solo en territorio común y realizan actividades en régimen simplificado del IVA y/o de arrendamiento de bienes inmuebles urbanos (Orden EHA/3111/2009): estos completan el resumen anual en el 303 del cuarto trimestre.",
    ],
    warnings,
  });
}

/* ------------------------------------------------------------------ */
/* Modelo 347 — operaciones con terceras personas (comprobador)         */
/* ------------------------------------------------------------------ */

export const Modelo347InputSchema = z.object({
  fiscalYear: FiscalYearSchema,
  /** Ventas a un cliente (clave B) o compras a un proveedor (clave A). */
  operationType: z.enum(["sales", "purchases"]).default("sales").describe("sales: cliente (clave B); purchases: proveedor (clave A)"),
  /** Importes de cada trimestre con este tercero, IVA incluido. */
  amountQ1: MoneySchema.default(0).describe("Importe del primer trimestre con este tercero, IVA incluido"),
  amountQ2: MoneySchema.default(0).describe("Importe del segundo trimestre, IVA incluido"),
  amountQ3: MoneySchema.default(0).describe("Importe del tercer trimestre, IVA incluido"),
  amountQ4: MoneySchema.default(0).describe("Importe del cuarto trimestre, IVA incluido"),
  /** Operaciones con retención de IRPF (p. ej. facturas de profesionales): se excluyen del 347. */
  withholdingApplied: z.boolean().default(false).describe("Las facturas con este tercero llevan retención de IRPF"),
  /** Cobros en efectivo de este cliente en el año. */
  cashReceived: MoneySchema.default(0).describe("Importe cobrado en efectivo a este cliente en el año"),
});
export type Modelo347Input = z.input<typeof Modelo347InputSchema>;

export interface Modelo347Result {
  annualAmount: number;
  threshold: number;
  mustDeclare: boolean;
  decision: string;
  key: "A" | "B";
  quarterlyAmounts: number[];
  cashToReport: number;
  dueDate: string;
}

export function checkModelo347(raw: Modelo347Input): CalculationResult<Modelo347Result> {
  const i = Modelo347InputSchema.parse(raw);
  const p = getParams(i.fiscalYear);
  const t = new Trace();
  const quarters = [i.amountQ1, i.amountQ2, i.amountQ3, i.amountQ4].map((x) => cents(x));
  quarters.forEach((q, n) => t.add(`M347.T${n + 1}`, `Importe del ${n + 1}T (IVA incluido)`, q));
  const annual = sum(quarters);
  t.add("M347.ANUAL", "Total anual con este tercero", annual);
  t.add("M347.UMBRAL", "Umbral del modelo 347 (se declara si se supera)", d(p.modelo347.threshold));
  const over = annual.gt(p.modelo347.threshold);
  const mustDeclare = over && !i.withholdingApplied;
  const key = i.operationType === "sales" ? "B" : "A";
  // El efectivo se declara dentro del registro del cliente: si la operación está excluida, tampoco se declara.
  const cash = mustDeclare && i.operationType === "sales" && d(i.cashReceived).gt(p.modelo347.cashThreshold) ? cents(i.cashReceived) : ZERO;
  if (cash.gt(0)) t.add("M347.METALICO", "Cobros en efectivo que se declaran aparte", cash);

  const threshold = esAmount(p.modelo347.threshold);
  let decision: string;
  if (i.withholdingApplied) decision = "No se incluye: las operaciones con retención de IRPF ya se declaran en otros modelos.";
  else if (mustDeclare) decision = `Sí: supera ${threshold} € en el año y se declara con la clave ${key}.`;
  else decision = `No: no supera ${threshold} € en el año.`;
  t.add("M347.DECISION", "¿Hay que incluirlo en el 347?", mustDeclare ? "Sí" : "No", "texto");

  const warnings: string[] = [];
  if (cash.gt(0)) {
    warnings.push(`Has cobrado en efectivo más de ${esAmount(p.modelo347.cashThreshold)} € de este cliente: ese importe se declara también por separado en el 347.`);
  }
  if (i.operationType === "purchases" && i.cashReceived > 0) {
    warnings.push("Los cobros en efectivo solo se declaran respecto de clientes; en compras no se tienen en cuenta.");
  }

  return envelope({
    calculation: "modelo_347",
    input: i,
    params: p,
    regime: "Declaración informativa de operaciones con terceras personas",
    trace: t,
    result: {
      annualAmount: eur(annual),
      threshold: p.modelo347.threshold,
      mustDeclare,
      decision,
      key,
      quarterlyAmounts: quarters.map((q) => eur(q)),
      cashToReport: eur(cash),
      dueDate: annualDueDate("347", i.fiscalYear),
    },
    sources: src("RGAT", "AEAT_347", "AEAT_CALENDARIO"),
    assumptions: [
      "Los importes incluyen el IVA y corresponden a un solo cliente o proveedor durante todo el año.",
      "Se declaran desglosados por trimestres naturales, aunque el umbral se mide con el total del año.",
    ],
    limitations: [
      "No presentan el 347 quienes llevan los libros por el SII. Quienes tributan en estimación objetiva (módulos) y a la vez en el régimen simplificado o de recargo de equivalencia del IVA solo están excluidos por esas actividades; los acogidos al régimen simplificado sí deben declarar las adquisiciones de bienes y servicios que anoten en el libro registro de facturas recibidas (art. 32.b del RD 1065/2007 y art. 40.1 del Reglamento del IVA).",
      "No cubre arrendamientos de locales de negocio, subvenciones, seguros ni agencias de viajes, que tienen reglas propias.",
      "Tampoco se incluyen importaciones, exportaciones ni operaciones declaradas en el modelo 349.",
    ],
    warnings,
  });
}
