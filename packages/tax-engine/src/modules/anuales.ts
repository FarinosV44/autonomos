/**
 * Modelos anuales a partir del libro del cliente: 390 (resumen anual del IVA), 347 (operaciones con terceras personas) y
 * 190 y 180 (resúmenes anuales de retenciones por perceptor).
 *
 * ENTRADAS INTERNAS (no forman parte de la API pública, REST ni MCP): las prepara el área privada con las facturas
 * confirmadas. Todo es entero en céntimos salvo las líneas del 390, que son las mismas que alimentan cada 303.
 *
 * Qué está contrastado con la AEAT y qué no (02/12/2026):
 *  - 390: plazo y casillas 33, 34, 47, 65, 84, 85, 86, 99 y 108 con las instrucciones del ejercicio 2025 (las de 2026 aún no
 *    se han publicado). El número de las casillas por tipo de IVA, el de la «total a deducir» (64) y el papel exacto de 48 a 51 (base y cuota deducibles) NO constan casilla a casilla en el texto leído: la hoja los marca «sin contrastar».
 *  - 347: umbral, exclusiones y contenido con los arts. 31 a 34 del RGAT (texto consolidado del BOE) y las páginas de la AEAT.
 *    Que las operaciones con retención queden fuera se apoya en el art. 33.2.i) (operaciones ya incluidas en otra declaración
 *    específica de contenido coincidente); la AEAT no lo enumera expresamente.
 *  - 190: claves y subclaves con el diseño de registro del ejercicio 2025 (clave G, subclaves 01 y 03). 180: el diseño de registro
 *    no tiene clave de percepción: lleva modalidad (1 dinerario) y situación del inmueble con referencia catastral.
 */
import { z } from "zod";
import { Trace, envelope } from "../core";
import { type Dec, ZERO, d, esAmount, eur, sum } from "../money";
import { getParams } from "../params";
import { FiscalYearSchema, MoneySchema } from "../schemas";
import { src } from "../sources";
import type { CalculationResult } from "../types";
import { ledgerQuarterOf } from "./ledger";
import { Vat303InvoiceLineSchema, annualDueDate, calculateModelo303FromInvoices } from "./modelos";

const QuarterSchema = z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]);
const IsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const Cents = z.number().int().min(-1e12).max(1e12);

/** Estado del NIF de la contraparte, calculado por quien llama (el motor no incluye el validador de NIF). */
export const TaxIdStatusSchema = z.enum(["valid", "invalid", "missing"]);
export type TaxIdStatus = z.infer<typeof TaxIdStatusSchema>;

const norm = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, "").toUpperCase();
const normName = (s: string | null | undefined) => (s ?? "").trim().replace(/\s+/g, " ").toLowerCase();
/** Nombre para emparejar una contraparte sin NIF con otra que sí lo tiene: sin tildes, mayúsculas, puntuación ni espacios («Cliente X, S.L.» = «cliente x sl»). */
const matchName = (s: string | null | undefined) => (s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");

/* ------------------------------------------------------------------ */
/* 390                                                                 */
/* ------------------------------------------------------------------ */

export const Modelo390FromQuartersInputSchema = z.object({
  fiscalYear: FiscalYearSchema,
  /** Los trimestres que ya han empezado, con las mismas líneas que alimentan su 303. */
  quarters: z
    .array(
      z.object({
        quarter: QuarterSchema,
        sales: z.array(Vat303InvoiceLineSchema).max(500).default([]),
        purchases: z.array(Vat303InvoiceLineSchema).max(500).default([]),
        investmentBase: MoneySchema.default(0),
        investmentVat: MoneySchema.default(0),
      }),
    )
    .max(4)
    .refine((qs) => new Set(qs.map((q) => q.quarter)).size === qs.length, { message: "Trimestre repetido" }),
  /** Cuotas a compensar de ejercicios anteriores aplicadas en el año (suma de la casilla 78 de los 303). */
  compensationApplied: MoneySchema.default(0),
});
export type Modelo390FromQuartersInput = z.input<typeof Modelo390FromQuartersInputSchema>;

export interface Modelo390AnnualResult {
  /** Casillas del 390 (euros). Contrastadas: 33, 34, 47, 65, 84, 85, 86, 99, 108; sin contrastar casilla a casilla: 48-51 y 64. */
  boxes: Record<string, number>;
  outputVatByRate: Array<{ rate: number; base: number; quota: number }>;
  inputVatByRate: Array<{ rate: number; base: number; quota: number }>;
  /** Operaciones emitidas al 0 % (exentas o no sujetas): no entran en las casillas de devengo. */
  zeroRatedBase: number;
  quarterly: Array<{ quarter: 1 | 2 | 3 | 4; totalOutputVat: number; totalInputVat: number; generalRegimeResult: number; finalResult: number }>;
  totalOutputVat: number;
  totalInputVat: number;
  generalRegimeResult: number;
  finalResult: number;
  dueDate: string;
}

/**
 * 390 del panel: suma de los 303 del año. Cada trimestre se calcula con `calculateModelo303FromInvoices` (el mismo cálculo que
 * ve el cliente en su 303), así el resumen anual coincide al céntimo con la suma de los trimestres.
 */
export function calculateModelo390FromQuarters(raw: Modelo390FromQuartersInput): CalculationResult<Modelo390AnnualResult> {
  const i = Modelo390FromQuartersInputSchema.parse(raw);
  const p = getParams(i.fiscalYear);
  const t = new Trace();
  const quarters = [...i.quarters].sort((a, b) => a.quarter - b.quarter);
  const calcs = quarters.map((q) => ({
    quarter: q.quarter,
    zero: sum(q.sales.filter((l) => l.rate === 0).map((l) => l.base)),
    calc: calculateModelo303FromInvoices({ fiscalYear: i.fiscalYear, quarter: q.quarter, sales: q.sales, purchases: q.purchases, investmentBase: q.investmentBase, investmentVat: q.investmentVat }),
  }));

  const byRate = (pick: (r: (typeof calcs)[number]["calc"]["result"]) => Array<{ rate: number; base: number; quota: number }>) => {
    const m = new Map<number, { base: Dec; quota: Dec }>();
    for (const c of calcs) for (const l of pick(c.calc.result)) {
      const g = m.get(l.rate) ?? { base: ZERO, quota: ZERO };
      m.set(l.rate, { base: g.base.plus(l.base), quota: g.quota.plus(l.quota) });
    }
    return [...m.entries()].sort(([a], [b]) => b - a).map(([rate, g]) => ({ rate, base: g.base, quota: g.quota }));
  };
  const out = byRate((r) => r.outputVatByRate);
  const inp = byRate((r) => r.inputVatByRate);
  for (const g of out) t.add(`M390A.DEVENGADO.${g.rate}`, `IVA devengado del año al ${g.rate} % sobre ${esAmount(g.base)} €`, g.quota);
  const outTaxed = out.filter((g) => g.rate > 0);
  const c33 = sum(outTaxed.map((g) => g.base));
  const c34 = sum(outTaxed.map((g) => g.quota));
  t.add("M390A.C34", "Casilla 34 · Total cuotas de IVA devengado del año (suma de los 303)", c34);
  t.add("M390A.C47", "Casilla 47 · Total cuotas de IVA y recargo de equivalencia devengadas", c34);
  const c48 = sum(calcs.map((c) => c.calc.result.boxes["28"] ?? 0));
  const c49 = sum(calcs.map((c) => c.calc.result.boxes["29"] ?? 0));
  const c50 = sum(calcs.map((c) => c.calc.result.boxes["30"] ?? 0));
  const c51 = sum(calcs.map((c) => c.calc.result.boxes["31"] ?? 0));
  for (const g of inp) t.add(`M390A.DEDUCIBLE.${g.rate}`, `IVA soportado deducible del año al ${g.rate} % sobre ${esAmount(g.base)} €`, g.quota.neg());
  const c64 = c49.plus(c51);
  t.add("M390A.C64", "Total a deducir del año (cuotas deducibles corrientes y de bienes de inversión)", c64.neg());
  const c65 = c34.minus(c64);
  t.add("M390A.C65", "Casilla 65 · Resultado del régimen general del año", c65);
  const requested = d(i.compensationApplied);
  const c85 = c65.gt(0) ? (requested.lt(c65) ? requested : c65) : ZERO;
  if (c85.gt(0)) t.add("M390A.C85", "Casilla 85 · Compensación de cuotas de ejercicios anteriores aplicada", c85.neg());
  const c84 = c65;
  const c86 = c84.minus(c85);
  t.add("M390A.C86", "Casilla 86 · Resultado de la liquidación anual", c86);
  const zero = sum(calcs.map((c) => c.zero));
  const c99 = c33;
  const c108 = c33.plus(zero);

  const warnings: string[] = [];
  if (calcs.length < 4) warnings.push(`Solo hay ${calcs.length === 1 ? "un trimestre" : `${calcs.length} trimestres`} con datos del ejercicio ${i.fiscalYear}: el resumen anual está incompleto hasta que termine el año.`);
  if (zero.gt(0)) warnings.push(`Hay ${esAmount(zero)} € de base en facturas emitidas al 0 % (exentas o no sujetas): no entran en las casillas de IVA devengado. Decláralas en las casillas del volumen de operaciones que correspondan (103, 104, 105 o 110); la casilla 108 las suma todas y debes ajustarla si alguna no es exenta ni no sujeta por reglas de localización.`);
  const negative = quarters.some((q) => [...q.sales, ...q.purchases].some((l) => l.base < 0 || l.quota < 0));
  if (negative) warnings.push("Hay abonos o facturas rectificativas: se restan de la base y la cuota de su tipo, pero en el formulario las modificaciones de bases y cuotas van en casillas propias (29 y 30 del 390): revisa cómo presentarlas.");
  if (requested.gt(c85)) warnings.push("Las cuotas a compensar indicadas superan el resultado del año: solo se aplica lo que cabe.");

  const fmt = (gs: typeof out) => gs.map((g) => ({ rate: g.rate, base: eur(g.base), quota: eur(g.quota) }));
  const boxValues: Record<string, Dec> = { "33": c33, "34": c34, "47": c34, "48": c48, "49": c49, "50": c50, "51": c51, "64": c64, "65": c65, "84": c84, "85": c85, "86": c86, "99": c99, "108": c108 };
  return envelope({
    calculation: "modelo_390_trimestres",
    input: i,
    params: p,
    regime: "IVA régimen general — resumen anual (suma de los 303 del libro)",
    trace: t,
    result: {
      boxes: Object.fromEntries(Object.entries(boxValues).map(([k, v]) => [k, eur(v)])),
      outputVatByRate: fmt(out),
      inputVatByRate: fmt(inp),
      zeroRatedBase: eur(zero),
      quarterly: calcs.map((c) => ({ quarter: c.quarter, totalOutputVat: c.calc.result.totalOutputVat, totalInputVat: c.calc.result.totalInputVat, generalRegimeResult: c.calc.result.generalRegimeResult, finalResult: c.calc.result.finalResult })),
      totalOutputVat: eur(c34),
      totalInputVat: eur(c64),
      generalRegimeResult: eur(c65),
      finalResult: eur(c86),
      dueDate: annualDueDate("390", i.fiscalYear),
    },
    sources: src("LIVA", "AEAT_390", "AEAT_390_INSTR", "AEAT_CALENDARIO"),
    assumptions: [
      "El 390 es informativo: no se ingresa nada con él. Lo que haya que pagar se pagó en los 303.",
      "Cada trimestre se calcula con el mismo cálculo que tu 303 (cuotas registradas en las facturas, parte deducible de los gastos) y el año es la suma de los cuatro.",
      "Las casillas de devengo y de IVA deducible por tipo se muestran sin número porque las instrucciones del 390 que hemos podido leer no indican qué casilla corresponde a cada tipo; la «total a deducir» se identifica como 64 por deducción (65 = 47 − 64), sin confirmarla en el texto.",
    ],
    limitations: [
      "No incluye operaciones intracomunitarias, inversión del sujeto pasivo, recargo de equivalencia, criterio de caja, prorrata ni regímenes especiales; el volumen de operaciones (99 y 108) solo recoge las ventas del régimen general.",
      "Las instrucciones del 390 del ejercicio 2026 aún no están publicadas: las casillas se han contrastado con las del ejercicio 2025.",
      "No presentan el 390 quienes llevan los libros por el SII ni los sujetos pasivos con periodo de liquidación trimestral que solo tributan en territorio común y realizan actividades en régimen simplificado y/o de arrendamiento de inmuebles urbanos (instrucciones del modelo 390).",
      "No sustituye al formulario de la Agencia Tributaria: es una hoja para revisar y copiar.",
    ],
    warnings,
  });
}

/* ------------------------------------------------------------------ */
/* 347                                                                 */
/* ------------------------------------------------------------------ */

export const Modelo347InvoiceSchema = z.object({
  id: z.string().min(1).max(100),
  /** sales: ventas a un cliente (clave B); purchases: compras a un proveedor (clave A). */
  side: z.enum(["sales", "purchases"]),
  taxId: z.string().max(30).nullish(),
  taxIdStatus: TaxIdStatusSchema,
  name: z.string().max(200).nullish(),
  date: IsoDate,
  /** Contraprestación total, cuotas incluidas (base + IVA), en céntimos y con signo (los abonos restan). Sin descontar retenciones. */
  totalCents: Cents,
  /** La factura lleva retención de IRPF: va al 190 o al 180 y no al 347. */
  withheld: z.boolean().default(false),
  /** Gasto de alquiler sin retención: el 347 pide declararlo aparte con la referencia catastral. */
  rental: z.boolean().default(false),
});
export type Modelo347Invoice = z.input<typeof Modelo347InvoiceSchema>;

export const Modelo347FromInvoicesInputSchema = z.object({
  fiscalYear: FiscalYearSchema,
  entries: z.array(Modelo347InvoiceSchema).max(100_000),
});
export type Modelo347FromInvoicesInput = z.input<typeof Modelo347FromInvoicesInputSchema>;

export interface Modelo347Party {
  key: string;
  side: "sales" | "purchases";
  /** Clave de operación: A compras, B ventas. */
  operationKey: "A" | "B";
  taxId: string | null;
  taxIdStatus: TaxIdStatus;
  name: string;
  quarterCents: [number, number, number, number];
  annualCents: number;
  invoiceCount: number;
  invoiceIds: string[];
  /** Supera el umbral (estrictamente). */
  overThreshold: boolean;
  /** Se declara: supera el umbral y tiene un NIF válido. */
  declarable: boolean;
  rental: boolean;
  /** Entre el 90 % y el 100 % del umbral: conviene vigilarlo. */
  nearThreshold: boolean;
  issues: string[];
}

export interface Modelo347AnnualResult {
  thresholdCents: number;
  parties: Modelo347Party[];
  excludedWithholding: { count: number; cents: number };
  totals: { declarableSalesCents: number; declarablePurchasesCents: number; declarableParties: number; overWithoutValidTaxId: number };
  dueDate: string;
}

/** Contrapartes del 347 a partir de las facturas confirmadas del año. Importes con IVA, por trimestre natural, ventas y compras por separado. */
export function calculateModelo347FromInvoices(raw: Modelo347FromInvoicesInput): CalculationResult<Modelo347AnnualResult> {
  const i = Modelo347FromInvoicesInputSchema.parse(raw);
  const p = getParams(i.fiscalYear);
  const t = new Trace();
  const thresholdCents = Math.round(p.modelo347.threshold * 100);
  const parties = new Map<string, Modelo347Party>();
  const excluded = { count: 0, cents: 0 };
  let outOfYear = 0;
  for (const e of i.entries) {
    if (!e.date.startsWith(String(i.fiscalYear))) {
      outOfYear += 1;
      continue;
    }
    if (e.withheld) {
      excluded.count += 1;
      excluded.cents += e.totalCents;
      continue;
    }
    const nif = norm(e.taxId);
    const name = normName(e.name);
    const ident = nif ? `nif:${nif}` : name ? `nombre:${name}` : `factura:${e.id}`;
    const key = `${e.side}|${ident}`;
    let g = parties.get(key);
    if (!g) {
      g = {
        key,
        side: e.side,
        operationKey: e.side === "sales" ? "B" : "A",
        taxId: nif || null,
        taxIdStatus: nif ? e.taxIdStatus : "missing",
        name: (e.name ?? "").trim().replace(/\s+/g, " ") || "Sin nombre",
        quarterCents: [0, 0, 0, 0],
        annualCents: 0,
        invoiceCount: 0,
        invoiceIds: [],
        overThreshold: false,
        declarable: false,
        rental: false,
        nearThreshold: false,
        issues: [],
      };
      parties.set(key, g);
    }
    g.quarterCents[ledgerQuarterOf(e.date) - 1] += e.totalCents;
    g.annualCents += e.totalCents;
    g.invoiceCount += 1;
    g.invoiceIds.push(e.id);
    if (e.rental) g.rental = true;
  }
  // Una contraparte con facturas con NIF y otras sin NIF (o con un NIF inválido) se parte en dos grupos y ninguno llegaría al umbral:
  // los grupos sin NIF válido se unen por nombre al ÚNICO grupo con NIF válido del mismo lado que se llame igual. Si hay varios
  // candidatos (dos NIF distintos con el mismo nombre) no se adivina: se avisa y se dejan aparte.
  const mergeWarnings: string[] = [];
  for (const g of [...parties.values()]) {
    if (g.taxIdStatus === "valid" || g.key.includes("|factura:")) continue;
    const mn = matchName(g.name === "Sin nombre" ? "" : g.name);
    if (!mn) continue;
    const targets = [...parties.values()].filter((x) => x !== g && x.side === g.side && x.taxIdStatus === "valid" && matchName(x.name) === mn);
    const what = g.taxIdStatus === "missing" ? "sin NIF" : "con un NIF no válido";
    const n = g.invoiceCount === 1 ? "1 factura" : `${g.invoiceCount} facturas`;
    if (targets.length === 1) {
      const target = targets[0];
      for (let q = 0; q < 4; q += 1) target.quarterCents[q] += g.quarterCents[q];
      target.annualCents += g.annualCents;
      target.invoiceCount += g.invoiceCount;
      target.invoiceIds.push(...g.invoiceIds);
      if (g.rental) target.rental = true;
      target.issues.push(`Incluye ${n} ${what} que se ${g.invoiceCount === 1 ? "ha unido" : "han unido"} por el nombre (${esAmount(g.annualCents / 100)} € con IVA): comprueba que son de la misma persona y pon su NIF en esas facturas.`);
      parties.delete(g.key);
      mergeWarnings.push(`${n[0].toUpperCase()}${n.slice(1)} ${what} de «${g.name}» se ${g.invoiceCount === 1 ? "ha unido" : "han unido"} por el nombre a la contraparte con NIF ${target.taxId}.`);
    } else if (targets.length > 1) {
      g.issues.push(`Su nombre coincide con ${targets.length} contrapartes con NIF distinto (${targets.map((x) => x.taxId).join(", ")}): no se ha podido unir con ninguna. Pon el NIF en estas facturas.`);
      mergeWarnings.push(`Las facturas de «${g.name}» ${what} podrían ser de ${targets.length} contrapartes distintas (${targets.map((x) => x.taxId).join(", ")}) y no se han unido: indica el NIF en cada factura.`);
    }
  }
  const list = [...parties.values()];
  for (const g of list) {
    g.overThreshold = g.annualCents > thresholdCents;
    g.nearThreshold = !g.overThreshold && g.annualCents >= Math.round(thresholdCents * 0.9);
    g.declarable = g.overThreshold && g.taxIdStatus === "valid";
    if (g.overThreshold && g.taxIdStatus === "missing") g.issues.push("Supera el umbral pero no tiene NIF: no se puede declarar sin él. Pídelo a la contraparte y anótalo en sus facturas.");
    if (g.overThreshold && g.taxIdStatus === "invalid") g.issues.push("Supera el umbral pero el NIF no es válido: corrígelo. Si es una operación intracomunitaria, va al 349 y no al 347 (art. 33.2.i del RGAT).");
    if (g.declarable && g.rental) g.issues.push("Es un alquiler de local: el 347 pide declararlo aparte, con la referencia catastral y los datos del inmueble (art. 34.1.d del RGAT), que el panel no tiene.");
  }
  list.sort((a, b) => a.operationKey.localeCompare(b.operationKey) || b.annualCents - a.annualCents || a.name.localeCompare(b.name) || a.key.localeCompare(b.key));
  for (const g of list.filter((x) => x.overThreshold)) t.add(`M347A.ANUAL.${g.operationKey}`, `${g.name}${g.taxId ? ` (${g.taxId})` : ""}: total del año con IVA`, g.annualCents / 100);
  t.add("M347A.UMBRAL", "Umbral del modelo 347: se declara a quien lo supera en el año natural, IVA incluido", p.modelo347.threshold);
  const declarable = list.filter((g) => g.declarable);
  const sumC = (xs: Modelo347Party[]) => xs.reduce((a, g) => a + g.annualCents, 0);
  const overWithout = list.filter((g) => g.overThreshold && g.taxIdStatus !== "valid").length;
  t.add("M347A.DECLARABLES", "Contrapartes que se declaran", declarable.length, "texto");

  const warnings: string[] = [...mergeWarnings];
  if (overWithout > 0) warnings.push(`${overWithout === 1 ? "1 contraparte supera" : `${overWithout} contrapartes superan`} el umbral sin un NIF válido: ${overWithout === 1 ? "no se puede" : "no se pueden"} declarar hasta corregirlo.`);
  if (excluded.count > 0) warnings.push(`${excluded.count === 1 ? "1 factura con retención se ha dejado fuera" : `${excluded.count} facturas con retención se han dejado fuera`} (${esAmount(excluded.cents / 100)} €): ya constan en el 190 o el 180 (art. 33.2.i del RGAT).`);
  if (outOfYear > 0) warnings.push(`${outOfYear === 1 ? "1 factura de otro ejercicio no se ha contado" : `${outOfYear} facturas de otro ejercicio no se han contado`}.`);
  const near = list.filter((g) => g.nearThreshold).length;
  if (near > 0) warnings.push(`${near === 1 ? "1 contraparte está" : `${near} contrapartes están`} entre el 90 % y el 100 % del umbral: no se declara${near === 1 ? "" : "n"} ahora, pero un abono o una factura más lo cambiaría.`);

  return envelope({
    calculation: "modelo_347_facturas",
    input: i,
    params: p,
    regime: "Declaración informativa de operaciones con terceras personas (libro del cliente)",
    trace: t,
    result: {
      thresholdCents,
      parties: list,
      excludedWithholding: excluded,
      totals: { declarableSalesCents: sumC(declarable.filter((g) => g.side === "sales")), declarablePurchasesCents: sumC(declarable.filter((g) => g.side === "purchases")), declarableParties: declarable.length, overWithoutValidTaxId: overWithout },
      dueDate: annualDueDate("347", i.fiscalYear),
    },
    sources: src("RGAT", "AEAT_347", "AEAT_CALENDARIO"),
    assumptions: [
      "Se declara a quien supera 3.005,06 € en el año natural (estrictamente más), con el IVA incluido, y las ventas y las compras con la misma persona se cuentan por separado (art. 33.1 y 34.2 del RGAT).",
      "Cada importe va en el trimestre natural de la fecha de la factura; los abonos restan. En las compras la norma asigna el trimestre por la fecha de anotación en el libro registro (art. 35 del RGAT; no contrastado literalmente aquí): el panel no guarda esa fecha y usa la de la factura, que puede diferir si anotas una factura en un trimestre distinto al suyo.",
      "Las facturas sin NIF o con un NIF no válido se unen por el nombre a la contraparte con NIF válido del mismo lado que se llame igual (si es única); si no, quedan aparte y no se declaran.",
      "Se dejan fuera las facturas con retención de IRPF, porque ya se declaran en el 190 o el 180 (art. 33.2.i del RGAT: operaciones incluidas en otra declaración específica). Es el criterio habitual; la AEAT no lo enumera expresamente.",
    ],
    limitations: [
      "No distingue importaciones y exportaciones, envíos con Canarias, Ceuta o Melilla, operaciones fuera de la actividad ni las que no exigen factura (art. 33.2 del RGAT): el panel solo trabaja con las facturas registradas con NIF.",
      "Las operaciones intracomunitarias van al 349: una contraparte con un NIF-IVA extranjero aparece con NIF no válido y no se declara en el 347.",
      "No calcula el efectivo superior a 6.000 € (art. 34.1.h), el criterio de caja, los alquileres de local (que llevan la referencia catastral) ni las subvenciones.",
      "No presentan el 347 los sujetos al SII, ni quienes tributan en módulos y a la vez en IVA simplificado, agricultura o recargo de equivalencia, salvo por las operaciones con factura emitida (art. 32 del RGAT).",
      "No sustituye al formulario de la Agencia Tributaria: es una hoja para revisar y copiar.",
    ],
    warnings,
  });
}

/* ------------------------------------------------------------------ */
/* 190 y 180                                                           */
/* ------------------------------------------------------------------ */

export const AnnualWithholdingInvoiceSchema = z.object({
  id: z.string().min(1).max(100),
  taxId: z.string().max(30).nullish(),
  taxIdStatus: TaxIdStatusSchema,
  name: z.string().max(200).nullish(),
  /** Trimestre al que se asignó la retención (por la fecha de pago): el mismo que en el 111 o el 115. */
  quarter: QuarterSchema,
  baseCents: Cents,
  withheldCents: Cents,
  rate: z.number().min(0).max(100),
});
export type AnnualWithholdingInvoice = z.input<typeof AnnualWithholdingInvoiceSchema>;

export const AnnualWithholdingsInputSchema = z.object({
  model: z.enum(["190", "180"]),
  fiscalYear: FiscalYearSchema,
  entries: z.array(AnnualWithholdingInvoiceSchema).max(100_000),
});
export type AnnualWithholdingsInput = z.input<typeof AnnualWithholdingsInputSchema>;

export interface AnnualWithholdingPayee {
  key: string;
  taxId: string | null;
  taxIdStatus: TaxIdStatus;
  name: string;
  baseCents: number;
  withheldCents: number;
  quarterBaseCents: [number, number, number, number];
  quarterWithheldCents: [number, number, number, number];
  ratesSeen: number[];
  /** 190: clave de percepción (G, actividades profesionales); 180: no tiene. */
  clave: string | null;
  /** 190: subclave de la clave G (01 tipo general, 03 reducido de inicio de actividad); null si no se puede asignar. */
  subclave: string | null;
  /** 180: modalidad de la renta (1 dineraria). */
  modalidad: string | null;
  invoiceCount: number;
  invoiceIds: string[];
  issues: string[];
}

export interface AnnualWithholdingsResult {
  model: "190" | "180";
  payees: AnnualWithholdingPayee[];
  totals: { payees: number; baseCents: number; withheldCents: number; quarterly: Array<{ quarter: 1 | 2 | 3 | 4; baseCents: number; withheldCents: number }> };
  dueDate: string;
}

/** Resumen anual de retenciones por perceptor (190: profesionales; 180: arrendadores) con el mismo criterio de fecha de pago del 111 y el 115. */
export function calculateAnnualWithholdings(raw: AnnualWithholdingsInput): CalculationResult<AnnualWithholdingsResult> {
  const i = AnnualWithholdingsInputSchema.parse(raw);
  const p = getParams(i.fiscalYear);
  const t = new Trace();
  const payees = new Map<string, AnnualWithholdingPayee>();
  const quarterly = ([1, 2, 3, 4] as const).map((quarter) => ({ quarter, baseCents: 0, withheldCents: 0 }));
  for (const e of i.entries) {
    const nif = norm(e.taxId);
    const name = normName(e.name);
    const key = nif ? `nif:${nif}` : name ? `nombre:${name}` : `factura:${e.id}`;
    let g = payees.get(key);
    if (!g) {
      g = {
        key,
        taxId: nif || null,
        taxIdStatus: nif ? e.taxIdStatus : "missing",
        name: (e.name ?? "").trim().replace(/\s+/g, " ") || "Sin nombre",
        baseCents: 0,
        withheldCents: 0,
        quarterBaseCents: [0, 0, 0, 0],
        quarterWithheldCents: [0, 0, 0, 0],
        ratesSeen: [],
        clave: null,
        subclave: null,
        modalidad: null,
        invoiceCount: 0,
        invoiceIds: [],
        issues: [],
      };
      payees.set(key, g);
    }
    g.baseCents += e.baseCents;
    g.withheldCents += e.withheldCents;
    g.quarterBaseCents[e.quarter - 1] += e.baseCents;
    g.quarterWithheldCents[e.quarter - 1] += e.withheldCents;
    if (!g.ratesSeen.includes(e.rate)) g.ratesSeen.push(e.rate);
    g.invoiceCount += 1;
    g.invoiceIds.push(e.id);
    quarterly[e.quarter - 1].baseCents += e.baseCents;
    quarterly[e.quarter - 1].withheldCents += e.withheldCents;
  }
  const generalRate = p.irpf.professionalWithholdingRate;
  const newRate = p.irpf.professionalWithholdingNewRate;
  const list = [...payees.values()];
  for (const g of list) {
    g.ratesSeen.sort((a, b) => a - b);
    if (g.taxIdStatus === "missing") g.issues.push("Sin NIF: el perceptor debe ir identificado con su NIF; anótalo en la factura.");
    else if (g.taxIdStatus === "invalid") g.issues.push("El NIF no es válido: corrígelo antes de presentar.");
    if (i.model === "190") {
      g.clave = "G";
      const rates = g.ratesSeen.filter((r) => r > 0);
      if (rates.length === 1 && Math.abs(rates[0] - generalRate) < 0.005) g.subclave = "01";
      else if (rates.length === 1 && Math.abs(rates[0] - newRate) < 0.005) {
        g.subclave = "03";
        // Dudoso: el diseño de registro de 2025 tiene más de una subclave para retenciones reducidas y no hemos podido descartar la G02.
        g.issues.push(`Subclave G03 propuesta para la retención del ${String(newRate).replace(".", ",")} %: revísala en el diseño de registro del modelo 190 antes de presentar (podría corresponder otra, p. ej. la G02).`);
      }
      else g.issues.push(`Retención del ${rates.map((r) => String(r).replace(".", ",")).join(" y ")} %: ${rates.length > 1 ? "mezcla tipos y cada tipo lleva su propia subclave, en registros separados" : "no es el tipo general ni el reducido de inicio de actividad"}. Asigna la subclave a mano (G01 tipo general del art. 95.1 RIRPF, G03 reducido, G02 y G04 casos específicos).`);
    } else {
      g.modalidad = "1";
      g.issues.push("Faltan la situación del inmueble (clave 1 a 4) y la referencia catastral: son datos del 180 que la factura no recoge.");
      if (g.baseCents <= Math.round(p.retenciones.rentalMinAnnual * 100)) g.issues.push(`No supera ${esAmount(p.retenciones.rentalMinAnnual)} € al año: en ese caso no hay obligación de retener (art. 75.3.g del RIRPF); revisa si procedía la retención.`);
    }
  }
  list.sort((a, b) => b.baseCents - a.baseCents || a.name.localeCompare(b.name) || a.key.localeCompare(b.key));
  const baseTotal = list.reduce((a, g) => a + g.baseCents, 0);
  const withheldTotal = list.reduce((a, g) => a + g.withheldCents, 0);
  t.add(`M${i.model}A.PERCEPTORES`, i.model === "190" ? "Perceptores distintos (por NIF)" : "Arrendadores distintos (por NIF)", list.length, "texto");
  t.add(`M${i.model}A.BASE`, i.model === "190" ? "Percepciones íntegras del año (suma de las bases sin IVA)" : "Base de las retenciones del año (suma de las bases sin IVA)", baseTotal / 100);
  t.add(`M${i.model}A.RETENCIONES`, "Retenciones e ingresos a cuenta del año", withheldTotal / 100);

  const warnings: string[] = [];
  const noNif = list.filter((g) => g.taxIdStatus !== "valid").length;
  if (noNif > 0) warnings.push(`${noNif === 1 ? "1 perceptor no tiene" : `${noNif} perceptores no tienen`} un NIF válido: ${noNif === 1 ? "hay que corregirlo" : "hay que corregirlos"} antes de presentar el ${i.model}.`);
  if (list.some((g) => g.baseCents < 0 || g.withheldCents < 0)) warnings.push("Hay perceptores con abonos que dejan la suma en negativo: revisa sus facturas.");

  return envelope({
    calculation: i.model === "190" ? "modelo_190_facturas" : "modelo_180_facturas",
    input: i,
    params: p,
    regime: i.model === "190" ? "Resumen anual de retenciones: actividades profesionales (facturas registradas)" : "Resumen anual de retenciones por arrendamiento de inmuebles urbanos (facturas registradas)",
    trace: t,
    result: { model: i.model, payees: list, totals: { payees: list.length, baseCents: baseTotal, withheldCents: withheldTotal, quarterly }, dueDate: annualDueDate(i.model, i.fiscalYear) },
    sources: i.model === "190" ? src("AEAT_111", "AEAT_190_DR", "RIRPF", "AEAT_CALENDARIO") : src("AEAT_115", "ORDEN_115_180", "AEAT_180_DR", "RIRPF", "AEAT_CALENDARIO"),
    assumptions: [
      "Las retenciones son las mismas que en tus 111 o 115 del año: cada factura va al trimestre de su fecha de pago (art. 78.1 del Reglamento del IRPF) y la suma por perceptor es la del año.",
      "La base es el importe sin IVA de cada factura y la retención la que consta en ella.",
      ...(i.model === "190" ? ["Todas las facturas son de actividades profesionales (clave G). La subclave se asigna por el tipo: 15 % general (G01) y 7 % de inicio de actividad (G03), según el diseño de registro del ejercicio 2025."] : ["No hay clave de percepción en el 180: cada arrendador lleva la modalidad 1 (renta dineraria) y los datos del inmueble."]),
    ],
    limitations: [
      i.model === "190"
        ? "Solo cubre las retenciones a profesionales de tus facturas recibidas: las nóminas (clave A) y demás claves no salen de facturas, y los campos de provincia del perceptor y año de devengo no se recogen."
        : "Solo cubre arrendamientos de inmuebles urbanos de arrendadores residentes; faltan la situación del inmueble, la referencia catastral y la dirección.",
      `El diseño de registro contrastado es el vigente a 02/12/2026 (${i.model === "190" ? "ejercicio 2025" : "ejercicio 2021, el último publicado"}); el del ejercicio ${i.fiscalYear} puede cambiar.`,
      "No sustituye al formulario ni genera el fichero de presentación: es una hoja para revisar y copiar.",
    ],
    warnings,
  });
}
