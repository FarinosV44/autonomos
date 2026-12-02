/**
 * Cuadro de amortización por bien del inmovilizado material e intangible afecto a la actividad (IRPF, estimación directa).
 *
 * Función pura y determinista: todo en céntimos enteros y aritmética decimal (decimal.js), redondeo half-up al céntimo
 * por bien y ejercicio. La misma entrada da siempre la misma salida.
 *
 * Reglas (cada una con su fuente en `sources` y su explicación en `explain.ts`):
 *  - Estimación directa SIMPLIFICADA: amortización lineal según la tabla simplificada de la Orden de 27/03/1998 (BOE
 *    núm. 75, de 28/03/1998), a la que remite el art. 30.1.ª del Reglamento del IRPF. Sobre esas cuantías se aplican las
 *    normas del régimen de empresas de reducida dimensión (art. 30.1.ª RIRPF), entre ellas el coeficiente ×2 de los
 *    elementos nuevos (art. 103 LIS, opción del cliente).
 *  - Estimación directa NORMAL: la tabla de coeficientes lineales máximos del art. 12.1.a de la Ley 27/2014 del IS (art.
 *    28 LIRPF remite al IS).
 *  - Por días: el primer año se amortiza la parte proporcional a los días desde la puesta en funcionamiento (inclusive)
 *    hasta el 31 de diciembre sobre los días del año. Los años siguientes, el año completo, hasta agotar la base.
 *  - Libertad de amortización: elementos del inmovilizado MATERIAL nuevos de valor unitario ≤ 300 €, hasta 25.000 € por
 *    período impositivo (art. 12.3.e LIS). Se deducen enteros en el año de puesta en funcionamiento. Si en un año la suma
 *    superase 25.000 €, el bien que no cabe entero (por orden de fecha) se amortiza por la tabla.
 *  - La base es el coste de adquisición sin el IVA deducible: base imponible + la parte del IVA que no se deduce.
 *  - Uso parcial: la amortización deducible es la parte afecta (porcentaje de afectación) de la amortización del bien.
 *
 * No incluye: terrenos (no se amortizan: indica solo la construcción), amortización degresiva ni por plan especial, bienes
 * en arrendamiento financiero, ni la regularización de la deducción del IVA de bienes de inversión.
 */
import { z } from "zod";
import { Trace, envelope } from "../core";
import { D, d, type Dec } from "../money";
import { getParams } from "../params";
import { FiscalYearSchema } from "../schemas";
import { SOURCES } from "../sources";
import type { CalculationResult, LegalSource } from "../types";

const IsoDate = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, "Fecha ISO yyyy-mm-dd");
const MAX_CENTS = 1e10;

export const ASSET_KINDS = ["equipos_informaticos", "software", "mobiliario", "instalaciones", "maquinaria", "vehiculo", "herramientas", "edificio", "otros"] as const;
export type AssetKind = (typeof ASSET_KINDS)[number];

export const ASSET_KIND_LABELS: Record<AssetKind, string> = {
  equipos_informaticos: "Ordenadores y equipos informáticos",
  software: "Programas informáticos",
  mobiliario: "Mobiliario y enseres",
  instalaciones: "Instalaciones",
  maquinaria: "Maquinaria",
  vehiculo: "Vehículo (elemento de transporte)",
  herramientas: "Útiles y herramientas",
  edificio: "Edificio o construcción (sin el suelo)",
  otros: "Otro inmovilizado material",
};

export type AmortizationMode = "simplificada" | "normal";

export interface AmortizationRate {
  /** Texto del grupo o tipo de elemento de la tabla. */
  group: string;
  /** Coeficiente lineal máximo (% anual). */
  maxPercent: number;
  /** Período máximo (años). */
  maxYears: number;
}

/**
 * Tabla simplificada de amortización (estimación directa simplificada). Fuente: Orden de 27/03/1998, apartado primero
 * (BOE-A-1998-7200), idéntica a la que publica la AEAT. Contrastada con el BOE y la Sede de la AEAT el 02/12/2026.
 */
export const SIMPLIFIED_TABLE: Record<AssetKind, AmortizationRate> = {
  equipos_informaticos: { group: "Grupo 5: equipos para tratamiento de la información y sistemas y programas informáticos", maxPercent: 26, maxYears: 10 },
  software: { group: "Grupo 5: equipos para tratamiento de la información y sistemas y programas informáticos", maxPercent: 26, maxYears: 10 },
  mobiliario: { group: "Grupo 2: instalaciones, mobiliario, enseres y resto del inmovilizado material", maxPercent: 10, maxYears: 20 },
  instalaciones: { group: "Grupo 2: instalaciones, mobiliario, enseres y resto del inmovilizado material", maxPercent: 10, maxYears: 20 },
  maquinaria: { group: "Grupo 3: maquinaria", maxPercent: 12, maxYears: 18 },
  vehiculo: { group: "Grupo 4: elementos de transporte", maxPercent: 16, maxYears: 14 },
  herramientas: { group: "Grupo 6: útiles y herramientas", maxPercent: 30, maxYears: 8 },
  edificio: { group: "Grupo 1: edificios y otras construcciones", maxPercent: 3, maxYears: 68 },
  otros: { group: "Grupo 2: instalaciones, mobiliario, enseres y resto del inmovilizado material", maxPercent: 10, maxYears: 20 },
};

/**
 * Tabla general del Impuesto sobre Sociedades (estimación directa normal), art. 12.1.a de la Ley 27/2014, texto consolidado
 * contrastado con el BOE el 02/12/2026. Para «edificio» se usa «edificios comerciales, administrativos, de servicios y
 * viviendas» (2 %, 100 años); un edificio industrial es el 3 % (68 años) y se indica con el coeficiente a mano.
 */
export const NORMAL_TABLE: Record<AssetKind, AmortizationRate> = {
  equipos_informaticos: { group: "Equipos para procesos de información", maxPercent: 25, maxYears: 8 },
  software: { group: "Sistemas y programas informáticos", maxPercent: 33, maxYears: 6 },
  mobiliario: { group: "Mobiliario", maxPercent: 10, maxYears: 20 },
  instalaciones: { group: "Resto de instalaciones", maxPercent: 10, maxYears: 20 },
  maquinaria: { group: "Maquinaria", maxPercent: 12, maxYears: 18 },
  vehiculo: { group: "Elementos de transporte externo", maxPercent: 16, maxYears: 14 },
  herramientas: { group: "Útiles y herramientas", maxPercent: 25, maxYears: 8 },
  edificio: { group: "Edificios comerciales, administrativos, de servicios y viviendas", maxPercent: 2, maxYears: 100 },
  otros: { group: "Otros elementos", maxPercent: 10, maxYears: 20 },
};

/** Libertad de amortización: valor unitario máximo (300 €) y límite por período impositivo (25.000 €), art. 12.3.e LIS. */
export const FREE_UNIT_LIMIT_CENTS = 30_000;
export const FREE_YEAR_LIMIT_CENTS = 2_500_000;

/**
 * ¿Es válido un coeficiente anual elegido? No puede superar el máximo de la tabla (el doble con el ×2 de los elementos
 * nuevos) ni ser tan bajo que el bien tarde más del período máximo de la tabla en amortizarse.
 */
export function isCoefficientAllowed(mode: AmortizationMode, kind: AssetKind, doubled: boolean, percent: number): boolean {
  const rate = (mode === "normal" ? NORMAL_TABLE : SIMPLIFIED_TABLE)[kind];
  return percent > 0 && percent <= rate.maxPercent * (doubled ? 2 : 1) && percent * rate.maxYears >= 100 - 1e-9;
}

export const AssetInputSchema = z.object({
  /** Identificador opaco que se devuelve tal cual. */
  id: z.string().min(1).max(100),
  name: z.string().max(120).default(""),
  kind: z.enum(ASSET_KINDS),
  /** Fecha de puesta en funcionamiento (no la de la factura). */
  inServiceDate: IsoDate,
  /** Base imponible de la compra, sin IVA (céntimos). */
  baseCents: z.number().int().min(1).max(MAX_CENTS),
  /** IVA soportado NO deducible: forma parte del coste (céntimos). El IVA que se deduce no entra. */
  nonDeductibleVatCents: z.number().int().min(0).max(MAX_CENTS).default(0),
  /** Unidades de la compra: el valor unitario de la libertad de amortización es coste ÷ unidades. */
  units: z.number().int().min(1).max(100_000).default(1),
  /** Elemento nuevo (condición de la libertad de amortización y del coeficiente ×2). */
  isNew: z.boolean().default(true),
  /** Porcentaje del bien afecto a la actividad (0-100, hasta dos decimales). */
  businessUsePercent: z.number().min(0).max(100).default(100),
  /** Aplicar la libertad de amortización si el bien cumple (se puede renunciar a ella). */
  freeDepreciation: z.boolean().default(true),
  /** Aplicar el coeficiente ×2 de los elementos nuevos de las empresas de reducida dimensión (art. 103 LIS). */
  doubleCoefficient: z.boolean().default(false),
  /** Coeficiente anual elegido (% ≤ máximo de la tabla); sin indicar, el máximo. */
  coefficientPercent: z.number().gt(0).max(100).optional(),
});
export type AssetInput = z.input<typeof AssetInputSchema>;

export const AmortizationInputSchema = z
  .object({
    fiscalYear: FiscalYearSchema,
    mode: z.enum(["simplificada", "normal"]).default("simplificada"),
    assets: z.array(AssetInputSchema).max(1000),
  })
  .superRefine((v, ctx) => {
    const seen = new Set<string>();
    v.assets.forEach((a, i) => {
      if (seen.has(a.id)) ctx.addIssue({ code: "custom", path: ["assets", i, "id"], message: "Identificador repetido." });
      seen.add(a.id);
      if (a.coefficientPercent !== undefined) {
        const rate = (v.mode === "normal" ? NORMAL_TABLE : SIMPLIFIED_TABLE)[a.kind];
        const ceiling = rate.maxPercent * (a.doubleCoefficient && a.isNew ? 2 : 1);
        if (a.coefficientPercent > ceiling) ctx.addIssue({ code: "custom", path: ["assets", i, "coefficientPercent"], message: `El coeficiente máximo de la tabla para este bien es el ${ceiling} %.` });
        else if (!isCoefficientAllowed(v.mode, a.kind, a.doubleCoefficient && a.isNew, a.coefficientPercent)) ctx.addIssue({ code: "custom", path: ["assets", i, "coefficientPercent"], message: `Con ese coeficiente se superaría el período máximo de ${rate.maxYears} años.` });
      }
    });
  });
export type AmortizationInput = z.input<typeof AmortizationInputSchema>;

export interface ScheduleRow {
  year: number;
  /** Días del año en que el bien estuvo en funcionamiento. */
  days: number;
  daysInYear: number;
  /** Amortización del bien entero (céntimos). */
  grossCents: number;
  /** Parte afecta a la actividad, deducible (céntimos). */
  deductibleCents: number;
  /** Amortización acumulada del bien al cierre del año (céntimos, sin aplicar la afectación). */
  accumulatedCents: number;
  /** Valor pendiente de amortizar al cierre del año (céntimos). */
  pendingCents: number;
}

export type AmortizationMethod = "linear" | "free";

export interface AssetResult {
  id: string;
  name: string;
  kind: AssetKind;
  kindLabel: string;
  /** Grupo o tipo de la tabla aplicada. */
  tableGroup: string;
  inServiceDate: string;
  /** Coste de adquisición sin IVA deducible (céntimos). */
  costCents: number;
  unitCostCents: number;
  method: AmortizationMethod;
  /** Por qué no se aplicó la libertad de amortización pese a pedirse (null si se aplicó o no se pidió/aplica). */
  freeDeniedReason: string | null;
  /** Coeficiente anual aplicado (%); 100 en la libertad de amortización. */
  coefficientPercent: number;
  maxCoefficientPercent: number;
  maxYears: number;
  businessUsePercent: number;
  /** Calendario completo hasta agotar la base (no incluye años previos a la puesta en funcionamiento). */
  schedule: ScheduleRow[];
  /** El bien todavía no estaba en funcionamiento en el ejercicio calculado. */
  notStarted: boolean;
  /** Amortización del bien y deducible del ejercicio (céntimos). */
  yearGrossCents: number;
  yearDeductibleCents: number;
  /** Amortización deducible ACUMULADA al cierre de cada trimestre del ejercicio (céntimos). */
  quarterCumulativeDeductibleCents: [number, number, number, number];
  /** Amortización acumulada al cierre del ejercicio y valor pendiente (céntimos, bien entero). */
  accumulatedCents: number;
  pendingCents: number;
}

export interface AmortizationResult {
  fiscalYear: number;
  mode: AmortizationMode;
  assets: AssetResult[];
  /** Total deducible del ejercicio (céntimos): lo que entra como gasto en el 130 (acumulado) y en la renta. */
  totalDeductibleCents: number;
  totalGrossCents: number;
  /** Deducible acumulado al cierre de cada trimestre (casilla 02 del 130) y el de cada trimestre por separado. */
  quarterCumulativeDeductibleCents: [number, number, number, number];
  quarterDeductibleCents: [number, number, number, number];
  /** Libertad de amortización usada en el ejercicio (céntimos) y su límite. */
  freeUsedCents: number;
  freeLimitCents: number;
}

/* ------------------------------------------------------------------ */

const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
const daysInYear = (y: number) => (isLeap(y) ? 366 : 365);
const utc = (y: number, m: number, day: number) => Date.UTC(y, m - 1, day);
const dayNumber = (iso: string) => Math.round(Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))) / 86_400_000);
/** Días de un año natural desde `from` (inclusive) hasta `to` (inclusive), 0 si no se solapan. */
function overlapDays(from: number, to: number, year: number, upToMonthDay?: [number, number]): number {
  const start = Math.max(from, Math.round(utc(year, 1, 1) / 86_400_000));
  const end = Math.min(to, Math.round(utc(year, upToMonthDay?.[0] ?? 12, upToMonthDay?.[1] ?? 31) / 86_400_000));
  return Math.max(0, end - start + 1);
}
const QUARTER_END: Array<[number, number]> = [[3, 31], [6, 30], [9, 30], [12, 31]];
const quarterOf = (iso: string) => Math.floor((Number(iso.slice(5, 7)) - 1) / 3);
const roundCents = (v: Dec) => v.toDecimalPlaces(0, D.ROUND_HALF_UP).toNumber();
const eur = (c: number) => c / 100;

interface Planned {
  a: z.output<typeof AssetInputSchema>;
  costCents: number;
  unitCostCents: number;
  rate: AmortizationRate;
  method: AmortizationMethod;
  freeDeniedReason: string | null;
  coefficient: Dec;
}

/** Amortización bruta de un año, por la fórmula lineal con días (sin tope de lo pendiente). */
function linearYear(costCents: number, coefficient: Dec, days: number, yearDays: number): number {
  return roundCents(d(costCents).times(coefficient).div(100).times(days).div(yearDays));
}

export function calculateAmortization(raw: AmortizationInput): CalculationResult<AmortizationResult> {
  const i = AmortizationInputSchema.parse(raw);
  const p = getParams(i.fiscalYear);
  const t = new Trace();
  const table = i.mode === "normal" ? NORMAL_TABLE : SIMPLIFIED_TABLE;
  const warnings: string[] = [];

  /* 1. Coste, tabla y método de cada bien. La libertad de amortización respeta el límite anual, por orden de fecha. */
  const planned = new Map<string, Planned>();
  const freeUsedByYear = new Map<number, number>();
  const ordered = [...i.assets].sort((x, y) => (x.inServiceDate < y.inServiceDate ? -1 : x.inServiceDate > y.inServiceDate ? 1 : x.id < y.id ? -1 : 1));
  for (const a of ordered) {
    const costCents = a.baseCents + a.nonDeductibleVatCents;
    const unitCostCents = roundCents(d(costCents).div(a.units));
    const rate = table[a.kind];
    const startYear = Number(a.inServiceDate.slice(0, 4));
    let method: AmortizationMethod = "linear";
    let denied: string | null = null;
    // Comparación en enteros (coste ≤ 300 € × unidades): el valor unitario redondeado a céntimos daría libertad a 300,003 €.
    if (a.freeDepreciation && costCents <= FREE_UNIT_LIMIT_CENTS * a.units) {
      if (!a.isNew) denied = "no es un elemento nuevo";
      else if (a.kind === "software") denied = "un programa informático es inmovilizado intangible y la libertad de amortización es solo para el material";
      else {
        const used = freeUsedByYear.get(startYear) ?? 0;
        if (used + costCents > FREE_YEAR_LIMIT_CENTS) denied = "se superaría el límite de 25.000 € al año de la libertad de amortización";
        else {
          method = "free";
          freeUsedByYear.set(startYear, used + costCents);
        }
      }
    }
    // Coeficiente ×2 solo en elementos nuevos y a petición; el elegido a mano no puede pasar del máximo permitido.
    const ceiling = d(rate.maxPercent).times(a.doubleCoefficient && a.isNew ? 2 : 1);
    const coefficient = a.coefficientPercent !== undefined ? D.min(d(a.coefficientPercent), ceiling) : ceiling;
    if (a.doubleCoefficient && !a.isNew) warnings.push(`«${a.name || a.id}»: el coeficiente multiplicado por 2 es solo para elementos nuevos; se aplica el coeficiente normal.`);
    if (denied) warnings.push(`«${a.name || a.id}»: no se aplica la libertad de amortización porque ${denied}; se amortiza con la tabla.`);
    planned.set(a.id, { a, costCents, unitCostCents, rate, method, freeDeniedReason: denied, coefficient });
  }

  /* 2. Calendario, trimestres y trazabilidad de cada bien (en el orden en que llegaron). */
  const results: AssetResult[] = [];
  for (const a of i.assets) {
    const pl = planned.get(a.id)!;
    const label = a.name || a.id;
    const startYear = Number(a.inServiceDate.slice(0, 4));
    const startDay = dayNumber(a.inServiceDate);
    const pctUse = d(a.businessUsePercent);
    const schedule: ScheduleRow[] = [];
    let accumulated = 0;
    for (let y = startYear; y <= 2100 && accumulated < pl.costCents; y++) {
      const yd = daysInYear(y);
      const days = y === startYear ? overlapDays(startDay, Number.MAX_SAFE_INTEGER, y) : yd;
      const remaining = pl.costCents - accumulated;
      const gross = pl.method === "free" ? remaining : Math.min(remaining, linearYear(pl.costCents, pl.coefficient, days, yd));
      accumulated += gross;
      schedule.push({ year: y, days, daysInYear: yd, grossCents: gross, deductibleCents: roundCents(d(gross).times(pctUse).div(100)), accumulatedCents: accumulated, pendingCents: pl.costCents - accumulated });
    }
    const row = schedule.find((r) => r.year === i.fiscalYear);
    const notStarted = i.fiscalYear < startYear;
    const yearGross = row?.grossCents ?? 0;
    const yearDeductible = row?.deductibleCents ?? 0;
    // Acumulado por trimestre: lineal por los días hasta el cierre del trimestre (nunca más que lo del año); libre, en el
    // trimestre de la puesta en funcionamiento.
    const cum: [number, number, number, number] = [0, 0, 0, 0];
    if (row) {
      for (let q = 0; q < 4; q++) {
        let grossToQ: number;
        if (pl.method === "free") grossToQ = quarterOf(a.inServiceDate) <= q && i.fiscalYear === startYear ? yearGross : 0;
        else {
          const days = overlapDays(startDay, Number.MAX_SAFE_INTEGER, i.fiscalYear, QUARTER_END[q]);
          grossToQ = Math.min(yearGross, linearYear(pl.costCents, pl.coefficient, days, row.daysInYear));
        }
        cum[q] = roundCents(d(grossToQ).times(pctUse).div(100));
      }
      cum[3] = yearDeductible;
    }
    const accumulatedEnd = row ? row.accumulatedCents : i.fiscalYear > startYear ? pl.costCents : 0;
    const result: AssetResult = {
      id: a.id,
      name: a.name,
      kind: a.kind,
      kindLabel: ASSET_KIND_LABELS[a.kind],
      tableGroup: pl.rate.group,
      inServiceDate: a.inServiceDate,
      costCents: pl.costCents,
      unitCostCents: pl.unitCostCents,
      method: pl.method,
      freeDeniedReason: pl.freeDeniedReason,
      coefficientPercent: pl.method === "free" ? 100 : pl.coefficient.toNumber(),
      maxCoefficientPercent: pl.rate.maxPercent,
      maxYears: pl.rate.maxYears,
      businessUsePercent: a.businessUsePercent,
      schedule,
      notStarted,
      yearGrossCents: yearGross,
      yearDeductibleCents: yearDeductible,
      quarterCumulativeDeductibleCents: cum,
      accumulatedCents: notStarted ? 0 : accumulatedEnd,
      pendingCents: notStarted ? pl.costCents : pl.costCents - accumulatedEnd,
    };
    results.push(result);

    t.add("AMORT.COSTE", `${label}: coste de adquisición sin IVA deducible`, eur(pl.costCents), "EUR", `Base ${eur(a.baseCents)} + IVA no deducible ${eur(a.nonDeductibleVatCents)}`);
    t.add(pl.method === "free" ? "AMORT.LIBERTAD" : "AMORT.COEFICIENTE", pl.method === "free" ? `${label}: libertad de amortización (valor unitario ${eur(pl.unitCostCents)} €)` : `${label}: coeficiente lineal aplicado`, pl.method === "free" ? 100 : pl.coefficient.toNumber(), "%", `${pl.rate.group} (máximo ${pl.rate.maxPercent} %, ${pl.rate.maxYears} años)`);
    if (row && !notStarted) {
      t.add("AMORT.DIAS", `${label}: días en funcionamiento en ${i.fiscalYear}`, `${row.days} de ${row.daysInYear}`, "texto");
      t.add("AMORT.EJERCICIO", `${label}: amortización de ${i.fiscalYear}`, eur(yearGross), "EUR");
      if (a.businessUsePercent < 100) t.add("AMORT.AFECTO", `${label}: parte afecta a la actividad (${a.businessUsePercent} %)`, eur(yearDeductible), "EUR");
    }
    t.add("AMORT.PENDIENTE", `${label}: pendiente de amortizar al cierre de ${i.fiscalYear}`, eur(result.pendingCents), "EUR");
    if (a.kind === "vehiculo" && a.businessUsePercent > 0) warnings.push(`«${label}»: un turismo solo es elemento afecto si se usa exclusivamente para la actividad, salvo los supuestos del art. 22.4 del Reglamento del IRPF; si no, indica un uso del 0 %.`);
    if (a.kind === "edificio") warnings.push(`«${label}»: el suelo no se amortiza; el coste indicado debe ser solo el de la construcción.`);
    if (notStarted) warnings.push(`«${label}»: se pone en funcionamiento después de ${i.fiscalYear}: no amortiza este ejercicio.`);
  }

  const totalDeductible = results.reduce((s, r) => s + r.yearDeductibleCents, 0);
  const totalGross = results.reduce((s, r) => s + r.yearGrossCents, 0);
  const cumTotal = [0, 1, 2, 3].map((q) => results.reduce((s, r) => s + r.quarterCumulativeDeductibleCents[q], 0)) as [number, number, number, number];
  const perQuarter = cumTotal.map((c, q) => c - (q === 0 ? 0 : cumTotal[q - 1])) as [number, number, number, number];
  const freeUsed = freeUsedByYear.get(i.fiscalYear) ?? 0;
  t.add("AMORT.TOTAL", `Amortización deducible de ${i.fiscalYear} (entra como gasto en el 130 y en la renta)`, eur(totalDeductible), "EUR");
  if (freeUsedByYear.size > 0) t.add("AMORT.LIBERTAD_USADA", `Libertad de amortización usada en ${i.fiscalYear} (límite 25.000 €)`, eur(freeUsed), "EUR");

  const sources: LegalSource[] =
    i.mode === "normal"
      ? [
          { ...SOURCES.LIS, reference: "Art. 12.1.a (tabla de coeficientes lineales máximos), art. 12.3.e (libertad de amortización: elementos nuevos de valor unitario ≤ 300 €, hasta 25.000 € por período) y art. 103 (coeficiente ×2 de los elementos nuevos en empresas de reducida dimensión)" },
          { ...SOURCES.LIRPF, reference: "Art. 28.1 (el rendimiento neto se determina con las normas del Impuesto sobre Sociedades)" },
          { ...SOURCES.RIRPF, reference: "Art. 22.4 (uso privado accesorio y turismos)" },
        ]
      : [
          { ...SOURCES.ORDEN_AMORT_1998, reference: "Apartado primero (tabla de amortización simplificada)" },
          SOURCES.AEAT_TABLA_AMORT,
          { ...SOURCES.RIRPF, reference: "Art. 30, regla 1.ª (amortización lineal con la tabla simplificada y normas de reducida dimensión) y art. 22.4 (uso privado accesorio y turismos)" },
          { ...SOURCES.LIS, reference: "Art. 12.3.e (libertad de amortización: elementos nuevos de valor unitario ≤ 300 €, hasta 25.000 € por período) y art. 103 (coeficiente ×2 de los elementos nuevos en empresas de reducida dimensión)" },
        ];

  return envelope({
    calculation: "amortization",
    input: i,
    params: p,
    regime: i.mode === "normal" ? "IRPF estimación directa normal" : "IRPF estimación directa simplificada",
    trace: t,
    result: {
      fiscalYear: i.fiscalYear,
      mode: i.mode,
      assets: results,
      totalDeductibleCents: totalDeductible,
      totalGrossCents: totalGross,
      quarterCumulativeDeductibleCents: cumTotal,
      quarterDeductibleCents: perQuarter,
      freeUsedCents: freeUsed,
      freeLimitCents: FREE_YEAR_LIMIT_CENTS,
    },
    sources,
    assumptions: [
      "Amortización lineal con el coeficiente máximo de la tabla (o el que elijas, sin pasar del máximo), calculada por días desde la puesta en funcionamiento.",
      "Se da por hecho que en los años anteriores amortizaste con la misma tabla y el mismo coeficiente: el calendario parte del coste completo.",
      "La amortización de cada trimestre es la parte proporcional a los días transcurridos hasta su cierre, de modo que el cuarto trimestre coincide con la del año.",
      "La libertad de amortización se aplica entera en el año de puesta en funcionamiento, por orden de fecha hasta 25.000 € al año; un bien que no cabe entero se amortiza por la tabla.",
      "El coste incluye el IVA que no se deduce; el IVA deducible no forma parte de la base amortizable.",
    ],
    limitations: [
      "No amortiza terrenos, no calcula amortización degresiva ni por plan especial, ni bienes en arrendamiento financiero, y no regulariza el IVA de los bienes de inversión.",
      "El coeficiente ×2 de las empresas de reducida dimensión exige cumplir los requisitos de los arts. 101 y 103 de la Ley del IS (por ejemplo, cifra de negocios inferior a 10 millones): lo confirma quien declara, el motor no lo comprueba.",
      "La afectación parcial y la deducibilidad de un turismo dependen de hechos que solo conoce el titular y que debe poder probar.",
      "Estimación orientativa: el criterio puede requerir revisión profesional, y los equipos electrónicos de otro tipo (móviles, impresoras) se asimilan a equipos informáticos sin confirmación oficial expresa.",
    ],
    warnings,
  });
}

/** Etiquetas de los trimestres (para pantallas y CSV). */
export const AMORTIZATION_QUARTER_LABELS = ["1T", "2T", "3T", "4T"] as const;
