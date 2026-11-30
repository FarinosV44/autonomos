/**
 * Modelos de retenciones que ingresa un autónomo como pagador: el 111 (trabajadores y profesionales)
 * y el 115 (alquiler de local). Los tipos salen de los parámetros del ejercicio; los plazos, del
 * calendario fiscal del motor.
 */
import { z } from "zod";
import { Trace, envelope } from "../core";
import { type Dec, ZERO, cents, clampZero, d, esAmount, esRate, eur, pct } from "../money";
import { getParams } from "../params";
import { FiscalYearSchema, MoneySchema } from "../schemas";
import { src } from "../sources";
import type { CalculationResult } from "../types";
import { quarterDueDate } from "./calendar";
import { laPalmaEntryLabel, laPalmaWithholdingPeriod } from "./lapalma";
import { annualDueDate } from "./modelos";

const QuarterSchema = z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]);
const CountSchema = z.number().int().min(0).max(1_000_000);

/* ------------------------------------------------------------------ */
/* Modelo 111 — retenciones de trabajadores y profesionales            */
/* ------------------------------------------------------------------ */

export const Modelo111InputSchema = z
  .object({
    fiscalYear: FiscalYearSchema,
    quarter: QuarterSchema,
    /** Casilla 01: trabajadores a los que has pagado retribuciones dinerarias sujetas a retención. */
    employeesCount: CountSchema.default(0).describe("Número de trabajadores con retribuciones dinerarias en el trimestre"),
    /** Casilla 02: importe íntegro de las percepciones (sin restar la retención). */
    employeesPaid: MoneySchema.default(0).describe("Importe íntegro pagado a trabajadores en el trimestre (antes de la retención)"),
    /** Casilla 03: retenciones practicadas en las nóminas (el importe sale de cada nómina). */
    employeesWithheld: MoneySchema.default(0).describe("Retenciones de IRPF practicadas en las nóminas del trimestre"),
    /** Casilla 07: profesionales a los que has pagado facturas con retención. */
    professionalsCount: CountSchema.default(0).describe("Número de profesionales a los que has pagado con retención"),
    /** Base de las facturas de profesionales con retención del tipo general (15 %). */
    professionalsPaidGeneral: MoneySchema.default(0).describe("Base de las facturas de profesionales con retención general (sin IVA)"),
    /** Base de las facturas con retención del 7 %: inicio de actividad y demás supuestos del art. 95.1 RIRPF. */
    professionalsPaidNewActivity: MoneySchema.default(0).describe(
      "Base (sin IVA) de las facturas con retención del tipo reducido del 7 %: profesionales en inicio de actividad con comunicación firmada y demás supuestos del art. 95.1 del Reglamento del IRPF",
    ),
    /** Rentas con derecho a la deducción del art. 68.4 LIRPF (Ceuta y Melilla): los tipos se reducen un 60 %. */
    ceutaMelilla: z.boolean().default(false).describe("Las rentas pagadas tienen derecho a la deducción del art. 68.4 LIRPF (Ceuta y Melilla): tipos reducidos un 60 %"),
    /**
     * Profesional con residencia habitual y efectiva en La Palma (DA 57.ª LIRPF, RDL 13/2025 y RDL 23/2026): mismos tipos reducidos que
     * Ceuta y Melilla, solo en los rendimientos satisfechos desde la entrada en vigor del real decreto-ley del año (27/11/2025; 10/09/2026).
     */
    laPalma: z
      .boolean()
      .default(false)
      .describe("Los profesionales tienen derecho a la deducción del art. 68.4.1.º LIRPF por residir en La Palma (DA 57.ª LIRPF): tipos reducidos un 60 % solo en lo satisfecho desde el 27/11/2025 (2025) o el 10/09/2026 (2026); no se acumula con Ceuta y Melilla"),
    /** Solo en el trimestre que contiene la entrada en vigor: parte de las facturas del tipo general pagada antes de esa fecha (mantiene el tipo normal). */
    generalPaidBeforeLaPalma: MoneySchema.default(0).describe(
      "Solo con La Palma en el trimestre que contiene la entrada en vigor (4T de 2025, 3T de 2026): parte de la base de las facturas del tipo general pagada antes de esa fecha, que mantiene el tipo normal",
    ),
    /** Idem para las facturas del tipo reducido del 7 %. */
    newActivityPaidBeforeLaPalma: MoneySchema.default(0).describe(
      "Solo con La Palma en el trimestre que contiene la entrada en vigor (4T de 2025, 3T de 2026): parte de la base de las facturas del 7 % pagada antes de esa fecha, que mantiene el tipo normal",
    ),
    /** Casilla 29: resultado de la autoliquidación anterior (solo si presentas una complementaria). */
    previousResult: MoneySchema.default(0).describe("Solo en una complementaria: resultado de la autoliquidación anterior del mismo periodo"),
  })
  .refine((v) => v.employeesWithheld <= v.employeesPaid, { path: ["employeesWithheld"], message: "La retención no puede superar lo pagado" })
  .refine((v) => v.generalPaidBeforeLaPalma <= v.professionalsPaidGeneral, { path: ["generalPaidBeforeLaPalma"], message: "No puede superar la base de las facturas del tipo general" })
  .refine((v) => v.newActivityPaidBeforeLaPalma <= v.professionalsPaidNewActivity, { path: ["newActivityPaidBeforeLaPalma"], message: "No puede superar la base de las facturas del 7 %" });
export type Modelo111Input = z.input<typeof Modelo111InputSchema>;

export interface Modelo111Result {
  boxes: Record<string, number>;
  /** Tipo general de la retención de profesionales; si hay reducción (Ceuta y Melilla o La Palma), el tipo reducido que se aplica a las facturas con derecho. */
  professionalWithholdingRate: number;
  professionalWithholdingNewRate: number;
  /** La reducción de La Palma ha alcanzado a alguna factura (no cuenta si ya se aplica la de Ceuta y Melilla). */
  laPalmaApplied: boolean;
  totalWithheld: number;
  amountToPay: number;
  isNegative: boolean;
  dueDate: string;
  annualSummaryDueDate: string;
}

export function calculateModelo111(raw: Modelo111Input): CalculationResult<Modelo111Result> {
  const i = Modelo111InputSchema.parse(raw);
  const p = getParams(i.fiscalYear);
  const t = new Trace();
  const keep = d(100).minus(p.retenciones.ceutaMelillaReduction).div(100);
  // Ceuta y Melilla (art. 95.1 RIRPF) y La Palma (DA 57.ª LIRPF, solo en lo satisfecho desde la entrada en vigor del RDL del año): mismo -60 %, sin acumularse.
  const period = laPalmaWithholdingPeriod(p, i.fiscalYear, i.quarter);
  const laPalmaFull = i.laPalma && !i.ceutaMelilla && period === "full";
  const laPalmaPartial = i.laPalma && !i.ceutaMelilla && period === "partial";
  const laPalmaApplied = laPalmaFull || laPalmaPartial;
  const allReduced = i.ceutaMelilla || laPalmaFull;
  const entry = laPalmaEntryLabel(p);
  const normalGeneral = d(p.irpf.professionalWithholdingRate);
  const normalNew = d(p.irpf.professionalWithholdingNewRate);
  const reducedGeneral = normalGeneral.times(keep);
  const reducedNew = normalNew.times(keep);
  const anyReduced = allReduced || laPalmaPartial;
  const rateGeneral = (anyReduced ? reducedGeneral : normalGeneral).toNumber();
  const rateNew = (anyReduced ? reducedNew : normalNew).toNumber();

  const c02 = cents(i.employeesPaid);
  const c03 = cents(i.employeesWithheld);
  t.add("M111.C01", "Casilla 01 · Perceptores de rendimientos del trabajo", i.employeesCount, "texto");
  t.add("M111.C02", "Casilla 02 · Importe de las percepciones dinerarias del trabajo", c02);
  t.add("M111.C03", "Casilla 03 · Retenciones sobre rendimientos del trabajo", c03);

  const gen = cents(i.professionalsPaidGeneral);
  const nw = cents(i.professionalsPaidNewActivity);
  const c08 = gen.plus(nw);
  t.add("M111.C07", "Casilla 07 · Perceptores de rendimientos de actividades profesionales", i.professionalsCount, "texto");
  t.add("M111.C08", "Casilla 08 · Importe de las contraprestaciones a profesionales", c08);

  // Cada bucket se parte, solo en el trimestre que contiene la entrada en vigor de La Palma, entre lo pagado antes (tipo normal) y desde la fecha (tipo reducido).
  const portions = (id: string, base: Dec, before: Dec, normal: Dec, reduced: Dec, name: string): Array<{ id: string; label: string; base: Dec; rate: Dec }> => {
    if (allReduced) return [{ id, label: name, base, rate: reduced }];
    if (laPalmaPartial) {
      return [
        { id: `${id}_ANTES`, label: `${name} (pagadas antes del ${entry})`, base: before, rate: normal },
        { id: `${id}_LA_PALMA`, label: `${name} (pagadas desde el ${entry}, La Palma)`, base: base.minus(before), rate: reduced },
      ];
    }
    return [{ id, label: name, base, rate: normal }];
  };
  const parts = [
    ...portions("M111.RETENCION_GENERAL", gen, cents(i.generalPaidBeforeLaPalma), normalGeneral, reducedGeneral, ""),
    ...portions("M111.RETENCION_INICIO", nw, cents(i.newActivityPaidBeforeLaPalma), normalNew, reducedNew, " (tipo reducido)"),
  ];
  let c09 = ZERO;
  for (const part of parts) {
    if (part.base.lte(0)) continue;
    const wh = cents(part.base.times(pct(part.rate)));
    c09 = c09.plus(wh);
    t.add(part.id, `Retención del ${esRate(part.rate)} %${part.label} sobre ${esAmount(part.base)} €`, wh, "EUR", `${esAmount(part.base)} × ${esRate(part.rate)} / 100`);
  }
  t.add("M111.C09", "Casilla 09 · Retenciones sobre actividades profesionales", c09);

  const c28 = c03.plus(c09);
  const c29 = cents(i.previousResult);
  const c30 = c28.minus(c29);
  t.add("M111.C28", "Casilla 28 · Suma de retenciones e ingresos a cuenta", c28);
  if (c29.gt(0)) t.add("M111.C29", "Casilla 29 · Resultado de autoliquidaciones anteriores (complementaria)", c29.neg());
  t.add("M111.C30", "Casilla 30 · Resultado de la autoliquidación (a ingresar)", c30);

  const warnings: string[] = [];
  const noRents = c02.isZero() && c08.isZero();
  if (noRents) warnings.push("No has indicado pagos sujetos a retención este trimestre: si no has pagado nada a trabajadores ni a profesionales, no tienes que presentar el 111.");
  if (!noRents && c28.isZero()) {
    warnings.push("Has pagado rentas pero la retención es cero: se presenta el 111 con resultado negativo (a ingresar 0 €), marcando la casilla de autoliquidación negativa.");
  }
  if (i.employeesPaid > 0 && i.employeesCount === 0) warnings.push("Has indicado un importe pagado a trabajadores sin indicar cuántos son (casilla 01).");
  if (c08.gt(0) && i.professionalsCount === 0) warnings.push("Has indicado facturas de profesionales sin indicar cuántos son (casilla 07).");
  if (c29.gt(0) && c30.lte(0)) warnings.push("Una autoliquidación complementaria solo procede si el resultado es una cantidad a ingresar positiva: revisa el importe de la anterior.");
  if (i.laPalma && period === "before") {
    warnings.push(`La reducción para La Palma (DA 57.ª de la Ley del IRPF) solo alcanza a los rendimientos satisfechos desde el ${entry}: en este trimestre no se ha aplicado.`);
  }
  if (laPalmaPartial) {
    warnings.push(`En este trimestre la reducción de La Palma solo alcanza a los rendimientos satisfechos desde el ${entry}: lo que pagaste antes mantiene el tipo normal. Indica en los campos «pagadas antes» la base de esas facturas (ahora: ${esAmount(cents(i.generalPaidBeforeLaPalma).plus(cents(i.newActivityPaidBeforeLaPalma)))} €).`);
  }
  if (i.laPalma && !laPalmaPartial && (i.generalPaidBeforeLaPalma > 0 || i.newActivityPaidBeforeLaPalma > 0)) {
    warnings.push("Los importes «pagadas antes de la entrada en vigor» solo cuentan en el trimestre que contiene esa fecha: en este trimestre se han ignorado.");
  }
  if (i.laPalma && i.ceutaMelilla) warnings.push("La reducción de Ceuta y Melilla y la de La Palma no se acumulan: se ha aplicado una sola, del 60 %.");
  if (i.laPalma && c02.gt(0)) {
    warnings.push(`La retención de las nóminas (casilla 03) es la que calcula tu programa de nóminas: con residencia en La Palma el pagador debe tenerla en cuenta en los rendimientos satisfechos desde el ${entry} (art. 82 del Reglamento del IRPF), regularizándola en las primeras nóminas.`);
  }

  return envelope({
    calculation: "modelo_111",
    input: i,
    params: p,
    regime: "Retenciones e ingresos a cuenta del IRPF — trabajadores y profesionales",
    trace: t,
    result: {
      boxes: Object.fromEntries(
        Object.entries({ "02": c02, "03": c03, "08": c08, "09": c09, "28": c28, "29": c29, "30": c30 }).map(([k, v]) => [k, eur(v)]),
      ),
      professionalWithholdingRate: rateGeneral,
      professionalWithholdingNewRate: rateNew,
      laPalmaApplied,
      totalWithheld: eur(c28),
      amountToPay: eur(clampZero(c30)),
      isNegative: c28.isZero() && !noRents,
      dueDate: quarterDueDate(i.fiscalYear, i.quarter, 20),
      annualSummaryDueDate: annualDueDate("190", i.fiscalYear),
    },
    sources: [
      ...src("AEAT_111"),
      { ...src("RIRPF")[0], reference: "Arts. 75 y 76 (rentas sujetas y obligados a retener) y 95.1 (tipos de las actividades profesionales y reducción del 60 % con la deducción del art. 68.4 LIRPF)" },
      {
        ...src("LIRPF")[0],
        reference: `Art. 101.5 (retenciones sobre rendimientos de actividades económicas)${i.laPalma ? " y disposición adicional 57.ª (La Palma), en la redacción del RDL 13/2025 (ejercicio 2025) y del RDL 23/2026 (ejercicio 2026)" : ""}`,
      },
      ...src("AEAT_CALENDARIO"),
    ],
    assumptions: [
      "La retención de los trabajadores es la que figura en cada nómina: el motor no la recalcula, la suma tal y como la indicas.",
      `Las facturas de profesionales llevan retención del ${esRate(rateGeneral)} % (tipo general) o del ${esRate(rateNew)} % (tipo reducido: inicio de actividad con comunicación firmada del profesional y demás supuestos del art. 95.1 del Reglamento del IRPF).`,
      "El tipo se aplica sobre el total de las bases que indicas (sin IVA) y el resultado se redondea a céntimos. Sin las facturas no se puede redondear una a una: la casilla 09 debe coincidir con la suma de las retenciones realmente practicadas en cada factura, que puede diferir en unos céntimos.",
      ...(i.ceutaMelilla ? ["Los tipos se reducen un 60 % porque las rentas tienen derecho a la deducción del art. 68.4 de la Ley del IRPF (Ceuta y Melilla)."] : []),
      ...(laPalmaApplied
        ? [`Los tipos de las facturas de profesionales se reducen un ${p.retenciones.ceutaMelillaReduction} % por la DA 57.ª de la Ley del IRPF (La Palma): el profesional debe tener su residencia habitual y efectiva en la isla y la actividad efectivamente realizada en ella, y solo cuenta lo satisfecho desde el ${entry}${laPalmaPartial ? "; lo pagado antes mantiene el tipo normal" : ""}.`]
        : []),
    ],
    limitations: [
      "Solo recoge rentas dinerarias de trabajo y de actividades profesionales (casillas 01 a 03 y 07 a 09). No incluye retribuciones en especie, actividades agrícolas, ganaderas o forestales, estimación objetiva, premios, aprovechamientos forestales ni derechos de imagen.",
      "Solo se retiene a profesionales (epígrafes de las secciones segunda y tercera del IAE): no a empresarios, ni a sociedades, ni a quienes no tienen que recibir retención.",
      "El tipo del 7 % se aplica también a recaudadores municipales, mediadores de seguros con auxiliares externos, delegados comerciales de Loterías y Apuestas del Estado y a ciertas actividades (grupos 851, 852, 853, 861, 862, 864 y 869 del IAE y artistas y técnicos) con límites de rendimientos y comunicación firmada: indícalas en el campo del 7 %.",
      "Las grandes empresas y las Administraciones públicas con presupuesto superior a 6 millones de euros presentan el 111 cada mes; aquí se calcula el trimestral.",
      "No sustituye la presentación: es un borrador de cálculo para revisar antes de presentar.",
    ],
    warnings,
  });
}

/* ------------------------------------------------------------------ */
/* Modelo 115 — retenciones por alquiler de inmuebles urbanos          */
/* ------------------------------------------------------------------ */

export const Modelo115InputSchema = z.object({
  fiscalYear: FiscalYearSchema,
  quarter: QuarterSchema,
  /** Renta mensual que pagas por el local, sin IVA (incluye otros conceptos que el arrendador te repercuta, salvo el IVA). */
  monthlyRent: MoneySchema.describe("Renta mensual del local sin IVA (con los demás conceptos que te repercute el arrendador)"),
  /** Meses del trimestre en que has pagado alquiler (3 si pagas todo el trimestre). */
  monthsInQuarter: z.number().int().min(1).max(3).default(3).describe("Meses del trimestre en que pagas alquiler (1 a 3)"),
  /** Casilla 01: arrendadores a los que pagas. */
  landlords: z.number().int().min(1).max(1000).default(1).describe("Número de arrendadores a los que pagas"),
  /** Supuestos en los que no se retiene (art. 75.3.g RIRPF). */
  exemption: z
    .enum(["none", "iae_861", "housing_employees"])
    .default("none")
    .describe("Supuesto sin retención: none (se retiene), iae_861 (el arrendador acredita ejercer una actividad de arrendamiento cuya cuota no es cero) o housing_employees (vivienda alquilada por la empresa para sus empleados)"),
  /** Inmueble en Ceuta o Melilla: el tipo se reduce un 60 % (art. 100 RIRPF). */
  ceutaMelilla: z.boolean().default(false).describe("El inmueble está en Ceuta o Melilla"),
  /**
   * Inmueble de un arrendador con residencia habitual y efectiva en La Palma (DA 57.ª LIRPF, RDL 13/2025 y RDL 23/2026): mismo tipo reducido
   * que Ceuta y Melilla, solo en los alquileres satisfechos desde la entrada en vigor del real decreto-ley del año (27/11/2025; 10/09/2026).
   */
  laPalma: z
    .boolean()
    .default(false)
    .describe("El inmueble está en La Palma y el arrendador tiene derecho a la deducción del art. 68.4.1.º LIRPF por residir en la isla (DA 57.ª LIRPF): tipo reducido un 60 % solo en lo satisfecho desde el 27/11/2025 (2025) o el 10/09/2026 (2026); no se acumula con Ceuta y Melilla"),
  /** Solo en el trimestre que contiene la entrada en vigor: mensualidades pagadas antes de esa fecha (mantienen el tipo normal). */
  monthsPaidBeforeLaPalma: z
    .number()
    .int()
    .min(0)
    .max(3)
    .default(0)
    .describe("Solo con La Palma en el trimestre que contiene la entrada en vigor (4T de 2025, 3T de 2026): mensualidades del trimestre pagadas antes de esa fecha, que mantienen el tipo normal"),
  /** Casilla 04: resultado de la autoliquidación anterior (solo complementaria). */
  previousResult: MoneySchema.default(0).describe("Solo en una complementaria: resultado de la autoliquidación anterior del mismo periodo"),
}).refine((v) => v.monthsPaidBeforeLaPalma <= v.monthsInQuarter, { path: ["monthsPaidBeforeLaPalma"], message: "No puede superar los meses del trimestre en que pagas alquiler" });
export type Modelo115Input = z.input<typeof Modelo115InputSchema>;


export interface Modelo115Result {
  boxes: Record<string, number>;
  /** Tipo de retención; si hay reducción (Ceuta y Melilla o La Palma), el tipo reducido que se aplica a lo satisfecho con derecho. */
  withholdingRate: number;
  /** La reducción de La Palma ha alcanzado a alguna mensualidad (no cuenta si ya se aplica la de Ceuta y Melilla). */
  laPalmaApplied: boolean;
  withholdingApplies: boolean;
  exemptionReason: string | null;
  amountToPay: number;
  /** Retención mensual aproximada, para provisionar el pago del trimestre. */
  monthlyWithholding: number;
  dueDate: string;
  annualSummaryDueDate: string;
}

export function calculateModelo115(raw: Modelo115Input): CalculationResult<Modelo115Result> {
  const i = Modelo115InputSchema.parse(raw);
  const p = getParams(i.fiscalYear);
  const t = new Trace();
  const R = p.retenciones;
  const normalRate = d(R.rentalRate);
  const reducedRate = normalRate.times(d(100).minus(R.ceutaMelillaReduction)).div(100);
  // Ceuta y Melilla (art. 100 RIRPF) y La Palma (DA 57.ª LIRPF, solo en lo satisfecho desde la entrada en vigor del RDL del año): mismo -60 %, sin acumularse.
  const period = laPalmaWithholdingPeriod(p, i.fiscalYear, i.quarter);
  const laPalmaFull = i.laPalma && !i.ceutaMelilla && period === "full";
  const laPalmaPartial = i.laPalma && !i.ceutaMelilla && period === "partial";
  const laPalmaApplied = laPalmaFull || laPalmaPartial;
  const entry = laPalmaEntryLabel(p);
  const monthsReduced = i.ceutaMelilla || laPalmaFull ? i.monthsInQuarter : laPalmaPartial ? i.monthsInQuarter - i.monthsPaidBeforeLaPalma : 0;
  const monthsNormal = i.monthsInQuarter - monthsReduced;
  const rate = monthsReduced > 0 ? reducedRate : normalRate;

  const monthly = cents(i.monthlyRent);
  const base = monthly.times(i.monthsInQuarter);
  // El umbral de 900 € se mide por arrendador y año: se estima con 12 mensualidades repartidas entre los arrendadores.
  const annualPerLandlord = monthly.times(12).div(i.landlords);
  const underMin = annualPerLandlord.lte(R.rentalMinAnnual);

  let exemptionReason: string | null = null;
  if (i.exemption === "housing_employees") exemptionReason = "Vivienda alquilada por la empresa para sus empleados: sin retención (art. 75.3.g.1.º del Reglamento del IRPF).";
  else if (i.exemption === "iae_861") exemptionReason = "El arrendador ejerce una actividad de arrendamiento (grupo 861 del IAE o epígrafe equivalente) y su cuota no sale cero: sin retención (art. 75.3.g.3.º del Reglamento del IRPF).";
  else if (underMin) exemptionReason = `Las rentas anuales por arrendador no superan los ${esAmount(R.rentalMinAnnual)} €: sin retención (art. 75.3.g.2.º del Reglamento del IRPF).`;
  const applies = exemptionReason === null;

  const c02 = base;
  const c03 = applies ? cents(monthly.times(monthsReduced).times(pct(reducedRate))).plus(cents(monthly.times(monthsNormal).times(pct(normalRate)))) : ZERO;
  const c04 = cents(i.previousResult);
  const c05 = c03.minus(c04);
  t.add("M115.C01", "Casilla 01 · Número de perceptores (arrendadores)", i.landlords, "texto");
  t.add("M115.C02", `Casilla 02 · Base de las retenciones (${i.monthsInQuarter} ${i.monthsInQuarter === 1 ? "mes" : "meses"} de renta sin IVA)`, c02, "EUR", `${esAmount(monthly)} × ${i.monthsInQuarter}`);
  t.add("M115.TIPO", laPalmaPartial && monthsReduced > 0 && monthsNormal > 0 ? `Tipo de retención (${monthsNormal} ${monthsNormal === 1 ? "mes" : "meses"} al ${esRate(normalRate)} %, pagados antes del ${entry}; ${monthsReduced} al ${esRate(reducedRate)} % en La Palma)` : "Tipo de retención", rate.toDecimalPlaces(2).toNumber(), "%");
  t.add("M115.C03", applies ? `Casilla 03 · Retención del ${rate.toDecimalPlaces(2).toString().replace(".", ",")} %${monthsReduced > 0 && monthsNormal > 0 ? " (con parte de las mensualidades al tipo normal)" : ""}` : "Casilla 03 · Retención (no procede)", c03);
  if (c04.gt(0)) t.add("M115.C04", "Casilla 04 · Resultado de autoliquidaciones anteriores (complementaria)", c04.neg());
  t.add("M115.C05", "Casilla 05 · Resultado a ingresar", c05);

  const warnings: string[] = [];
  if (!applies) warnings.push("En este caso no hay que retener ni presentar el 115 por este alquiler. Conserva la acreditación del arrendador si tu caso es el del epígrafe del IAE.");
  if (c04.gt(0) && c05.lte(0)) warnings.push("Una autoliquidación complementaria solo procede si el resultado es una cantidad a ingresar positiva: revisa el importe de la anterior.");
  if (i.ceutaMelilla) warnings.push(`El tipo del ${R.rentalRate} % se reduce un ${R.ceutaMelillaReduction} % para inmuebles con derecho a la deducción del art. 68.4 de la Ley del IRPF, en Ceuta y Melilla (art. 100 del Reglamento del IRPF).`);
  if (i.laPalma && period === "before") {
    warnings.push(`La reducción para La Palma (DA 57.ª de la Ley del IRPF) solo alcanza a los alquileres satisfechos desde el ${entry}: en este trimestre no se ha aplicado.`);
  }
  if (laPalmaPartial) {
    warnings.push(`En este trimestre la reducción de La Palma solo alcanza a los alquileres satisfechos desde el ${entry}: las mensualidades pagadas antes mantienen el tipo normal. Indica cuántas pagaste antes (ahora: ${i.monthsPaidBeforeLaPalma} de ${i.monthsInQuarter}).`);
  }
  if (i.laPalma && !laPalmaPartial && i.monthsPaidBeforeLaPalma > 0) {
    warnings.push("Las mensualidades «pagadas antes de la entrada en vigor» solo cuentan en el trimestre que contiene esa fecha: en este trimestre se han ignorado.");
  }
  if (i.laPalma && i.ceutaMelilla) warnings.push("La reducción de Ceuta y Melilla y la de La Palma no se acumulan: se ha aplicado una sola, del 60 %.");

  return envelope({
    calculation: "modelo_115",
    input: i,
    params: p,
    regime: "Retenciones sobre arrendamientos de inmuebles urbanos",
    trace: t,
    result: {
      boxes: Object.fromEntries(Object.entries({ "02": c02, "03": c03, "04": c04, "05": c05 }).map(([k, v]) => [k, eur(v)])),
      withholdingRate: rate.toDecimalPlaces(2).toNumber(),
      laPalmaApplied,
      withholdingApplies: applies,
      exemptionReason,
      amountToPay: eur(clampZero(c05)),
      monthlyWithholding: applies ? eur(cents(monthly.times(pct(rate)))) : 0,
      dueDate: quarterDueDate(i.fiscalYear, i.quarter, 20),
      annualSummaryDueDate: annualDueDate("180", i.fiscalYear),
    },
    sources: [
      ...src("AEAT_115", "ORDEN_115_180"),
      { ...src("RIRPF")[0], reference: "Arts. 75.2.a) y 75.3.g) (sujeción y supuestos sin retención), 76 (obligados) y 100 (19 % sin IVA, reducido un 60 % con la deducción del art. 68.4 LIRPF)" },
      ...(i.laPalma ? [{ ...src("LIRPF")[0], reference: "Art. 101.8 y disposición adicional 57.ª (La Palma), en la redacción del RDL 13/2025 (ejercicio 2025) y del RDL 23/2026 (ejercicio 2026)" }] : []),
      ...src("AEAT_CALENDARIO"),
    ],
    assumptions: [
      `La retención es el ${R.rentalRate} % de todos los conceptos que pagas al arrendador, excluido el IVA (art. 100 del Reglamento del IRPF).`,
      ...(i.ceutaMelilla ? ["El tipo se reduce un 60 % porque el inmueble da derecho a la deducción del art. 68.4 de la Ley del IRPF (Ceuta y Melilla)."] : []),
      ...(laPalmaApplied
        ? [`El tipo se reduce un ${R.ceutaMelillaReduction} % por la DA 57.ª de la Ley del IRPF (La Palma): el arrendador debe tener su residencia habitual y efectiva en la isla y el inmueble estar en ella, y solo cuenta lo satisfecho desde el ${entry}${laPalmaPartial ? "; las mensualidades pagadas antes mantienen el tipo normal" : ""}.`]
        : []),
      "La renta es la misma todos los meses del año para comprobar el umbral anual de 900 € por arrendador.",
      "El arrendador es residente en España. Si no lo es, la retención se ingresa con el modelo 216 y no con el 115.",
    ],
    limitations: [
      "Solo cubre inmuebles urbanos (locales, oficinas, viviendas). No incluye el arrendamiento de bienes muebles o de negocios ni los inmuebles del País Vasco o Navarra, que tienen normativa foral propia.",
      "El modelo 115 se calcula siempre sobre la base sin IVA, aunque la factura del arrendador lleve IVA.",
      "No sustituye la presentación: es un borrador de cálculo para revisar antes de presentar.",
    ],
    warnings,
  });
}
