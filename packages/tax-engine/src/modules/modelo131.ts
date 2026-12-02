/**
 * Modelo 131 — pago fraccionado del IRPF en estimación objetiva (módulos).
 * Porcentajes y deducciones del art. 110 del Reglamento del IRPF; casillas e instrucciones de la AEAT.
 * Los porcentajes salen de los parámetros del ejercicio; el plazo, del calendario fiscal del motor.
 */
import { z } from "zod";
import { Trace, envelope } from "../core";
import { ZERO, cents, clampZero, d, esAmount, esRate, eur, min, pct } from "../money";
import { getParams } from "../params";
import { FiscalYearSchema, MoneySchema } from "../schemas";
import { src } from "../sources";
import type { CalculationResult, FiscalYear } from "../types";
import { quarterDueDate } from "./calendar";
import { laPalmaPaymentApplies } from "./lapalma";

export const Modelo131InputSchema = z.object({
  fiscalYear: FiscalYearSchema,
  quarter: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
  /**
   * Casilla 01: rendimiento neto anual de módulos «a efectos del pago fraccionado», con los datos-base del 1 de enero
   * (o del inicio de la actividad) y las reducciones generales que apliquen las instrucciones. No se divide entre cuatro.
   */
  netIncome: MoneySchema.default(0).describe(
    "Casilla 01: rendimiento neto anual de módulos a efectos del pago fraccionado (datos-base del 1 de enero, con las reducciones generales de la orden de módulos), sin dividir entre cuatro",
  ),
  /** Unidades del módulo «personal asalariado» en la fecha de los datos-base: decide el 2 %, 3 % o 4 %. */
  employeeUnits: z
    .number()
    .min(0)
    .max(10_000)
    .default(0)
    .describe("Unidades del módulo personal asalariado en la fecha de cómputo de los datos-base (0: sin asalariados; 0,01 a 1: una persona; más de 1: varias). Se redondea a dos decimales (mitad hacia arriba; la AEAT las expresa con dos decimales y no precisa otro redondeo)"),
  /** Casilla 03: ventas o ingresos del trimestre si no puede determinarse ningún dato-base. */
  salesWithoutDataBase: MoneySchema.default(0).describe("Casilla 03: ventas o ingresos del trimestre solo si no puede determinarse ningún dato-base (2 %)"),
  /** Casilla 05: ingresos del trimestre de actividades agrícolas, ganaderas o forestales (el art. 110.1.c) incluye también las pesqueras; la casilla del impreso, no). */
  agriculturalRevenue: MoneySchema.default(0).describe("Casilla 05: ingresos del trimestre de actividades agrícolas, ganaderas o forestales, sin subvenciones de capital ni indemnizaciones (2 %)"),
  /** Joven agricultor o asalariado agrario con derecho a la reducción del 25 % de la casilla 06. */
  youngFarmer: z.boolean().default(false).describe("Joven agricultor o asalariado agrario con derecho a la reducción del 25 % de la casilla 06 (disposición adicional sexta de la Ley del IRPF)"),
  /** Actividades con derecho a la deducción del art. 68.4 LIRPF (Ceuta y Melilla): porcentajes reducidos un 60 %. */
  ceutaMelilla: z.boolean().default(false).describe("Las actividades declaradas tienen derecho a la deducción del art. 68.4 LIRPF (Ceuta y Melilla): porcentajes reducidos un 60 %"),
  /**
   * Residente con actividad en La Palma (DA 57.ª LIRPF, RDL 13/2025 y RDL 23/2026): mismos porcentajes reducidos que Ceuta y Melilla,
   * solo en los pagos fraccionados cuyo plazo no había empezado al entrar en vigor el real decreto-ley (4T de 2025; 3T y 4T de 2026).
   */
  laPalma: z.boolean().default(false).describe("Actividad con derecho a la deducción del art. 68.4 LIRPF por residir en La Palma (DA 57.ª LIRPF): porcentajes reducidos un 60 % solo en el 4T de 2025 y en el 3T y 4T de 2026; en otros trimestres no se aplica"),
  /** Casilla 08: retenciones e ingresos a cuenta soportados en el trimestre. */
  withholdings: MoneySchema.default(0).describe("Casilla 08: retenciones e ingresos a cuenta soportados en el trimestre sobre las ventas de la actividad"),
  /** Casilla 09: rendimiento neto de actividades económicas del ejercicio anterior (0 si no había actividad). */
  previousYearNetIncome: z.number().min(-10_000_000).max(100_000_000).optional().describe("Rendimiento neto de actividades económicas del ejercicio anterior, para la minoración de la casilla 09 (0 si no tenías actividad)"),
  /**
   * La minoración (art. 110.3.c) es única por pago: se reparte entre el 130 (casilla 13) y el 131 (casilla 09) sin superar su importe.
   * Importe de la minoración que ya has aplicado en el modelo 130 del mismo trimestre.
   */
  minorationUsedInModelo130: MoneySchema.default(0).describe("Importe de la minoración del art. 110.3.c que ya aplicas en el modelo 130 del mismo trimestre (casilla 13 del 130): entre el 130 y el 131 no puede superar el importe de la minoración"),
  /** Casilla 11: resultados negativos de trimestres anteriores del mismo ejercicio pendientes de deducir. */
  previousNegativeResults: MoneySchema.default(0).describe("Casilla 11: resultados negativos («a deducir») de trimestres anteriores del mismo ejercicio todavía no aplicados"),
  /** Casilla 14: solo en una complementaria. */
  previousResult: MoneySchema.default(0).describe("Casilla 14, solo en una complementaria: resultado a ingresar de la autoliquidación anterior del mismo periodo"),
});
export type Modelo131Input = z.input<typeof Modelo131InputSchema>;

export type Modelo131DeclarationType = "ingreso" | "a_deducir" | "negativa";

export interface Modelo131Result {
  boxes: Record<string, number>;
  /** Porcentaje aplicado a la casilla 01 según el personal asalariado (con la reducción de Ceuta y Melilla si procede). */
  rate: number;
  amountToPay: number;
  isNegative: boolean;
  /** Tipo de declaración: a ingresar, negativa «a deducir» (1T a 3T) o negativa (4T o resultado cero). */
  declarationType: Modelo131DeclarationType;
  /** Importe negativo que se podrá deducir en los siguientes pagos fraccionados del ejercicio (solo 1T a 3T). */
  amountToDeductLater: number;
  dueDate: string;
}

/** Porcentaje del art. 110.1.b) RIRPF según las unidades del módulo de personal asalariado. */
export function modelo131Rate(employeeUnits: number, fiscalYear: FiscalYear): number {
  const m = getParams(fiscalYear).modelo131;
  const u = d(employeeUnits).toDecimalPlaces(2);
  if (u.isZero()) return m.rateNoEmployees;
  return u.lte(1) ? m.rateOneEmployee : m.rateMoreThanOne;
}

export function calculateModelo131(raw: Modelo131Input): CalculationResult<Modelo131Result> {
  const i = Modelo131InputSchema.parse(raw);
  const p = getParams(i.fiscalYear);
  const m = p.modelo131;
  const t = new Trace();
  // Ceuta y Melilla (art. 110.2 RIRPF) y La Palma (DA 57.ª LIRPF, solo en los trimestres que fija el parámetro del ejercicio): mismo -60 %, sin acumularse.
  const laPalmaApplies = i.laPalma && laPalmaPaymentApplies(p, i.quarter);
  const reduced = i.ceutaMelilla || laPalmaApplies;
  const keep = reduced ? d(100).minus(m.ceutaMelillaReduction).div(100) : d(1);
  const units = d(i.employeeUnits).toDecimalPlaces(2);
  const baseRate = d(modelo131Rate(i.employeeUnits, i.fiscalYear));
  const rate = baseRate.times(keep);

  // Apartado I: actividades en módulos con datos-base (casillas 01 y 02).
  const c01 = cents(i.netIncome);
  const c02 = cents(c01.times(pct(rate)));
  t.add("M131.C01", "Casilla 01 · Rendimiento neto de módulos a efectos del pago fraccionado", c01);
  t.add("M131.PORCENTAJE", `Porcentaje según personal asalariado (${esRate(units)} unidades)`, rate.toDecimalPlaces(2).toNumber(), "%");
  t.add("M131.C02", `Casilla 02 · Pago fraccionado del trimestre (${esRate(rate)} % de la casilla 01)`, c02, "EUR", `${esAmount(c01)} × ${esRate(rate)} / 100`);

  // Apartado II: ningún dato-base determinable (casillas 03 y 04).
  const rateNoBase = d(m.rateNoDataBase).times(keep);
  const c03 = cents(i.salesWithoutDataBase);
  const c04 = cents(c03.times(pct(rateNoBase)));
  if (c03.gt(0)) {
    t.add("M131.C03", "Casilla 03 · Ventas o ingresos del trimestre sin datos-base", c03);
    t.add("M131.C04", `Casilla 04 · ${esRate(rateNoBase)} % de la casilla 03`, c04, "EUR", `${esAmount(c03)} × ${esRate(rateNoBase)} / 100`);
  }

  // Apartado III: actividades agrícolas, ganaderas, forestales o pesqueras (casillas 05 y 06).
  const rateAgri = d(m.rateAgricultural).times(keep);
  const c05 = cents(i.agriculturalRevenue);
  const rawC06 = c05.times(pct(rateAgri));
  const c06 = cents(i.youngFarmer ? rawC06.times(d(100).minus(m.youngFarmerReduction).div(100)) : rawC06);
  if (c05.gt(0)) {
    t.add("M131.C05", "Casilla 05 · Ingresos del trimestre de actividades agrícolas, ganaderas o forestales", c05);
    t.add("M131.C06", `Casilla 06 · ${esRate(rateAgri)} % de la casilla 05${i.youngFarmer ? ` con la reducción del ${m.youngFarmerReduction} %` : ""}`, c06, "EUR", `${esAmount(c05)} × ${esRate(rateAgri)} / 100${i.youngFarmer ? ` × ${esRate(d(100).minus(m.youngFarmerReduction))} / 100` : ""}`);
  }

  // Apartado IV: liquidación.
  const c07 = c02.plus(c04).plus(c06);
  t.add("M131.C07", "Casilla 07 · Suma de las casillas 02, 04 y 06", c07);
  const c08 = cents(i.withholdings);
  if (c08.gt(0)) t.add("M131.C08", "Casilla 08 · Retenciones e ingresos a cuenta del trimestre", c08.neg());
  // Minoración del art. 110.3.c): única por pago, repartida entre el 130 (casilla 13) y el 131 (casilla 09).
  let minoracion = ZERO;
  if (i.previousYearNetIncome !== undefined) {
    const row = p.modelo130.minoracion.find(([limit]) => i.previousYearNetIncome! <= limit);
    if (row) minoracion = d(row[1]);
  }
  const usedIn130 = cents(i.minorationUsedInModelo130);
  const c09 = clampZero(minoracion.minus(usedIn130));
  if (c09.gt(0)) t.add("M131.C09", "Casilla 09 · Minoración por rendimientos netos del ejercicio anterior (art. 110.3.c RIRPF)", c09.neg());
  const c10 = c07.minus(c08).minus(c09);
  t.add("M131.C10", "Casilla 10 · Casilla 07 − casilla 08 − casilla 09", c10);
  const c11 = c10.gt(0) ? min(cents(i.previousNegativeResults), c10) : ZERO;
  if (c11.gt(0)) t.add("M131.C11", "Casilla 11 · Resultados negativos de trimestres anteriores del mismo ejercicio", c11.neg());
  const c12 = ZERO;
  const c13 = c10.minus(c11).minus(c12);
  const c14 = cents(i.previousResult);
  if (c14.gt(0)) t.add("M131.C14", "Casilla 14 · Resultado de autoliquidaciones anteriores (complementaria)", c14.neg());
  const c15 = c13.minus(c14);
  t.add("M131.C15", c15.gt(0) ? "Casilla 15 · Resultado a ingresar" : "Casilla 15 · Resultado negativo o cero (nada que ingresar)", c15);

  // Una complementaria con resultado no positivo no procede: no se clasifica como «a deducir» ni se arrastra nada.
  const invalidComplementary = c14.gt(0) && c15.lte(0);
  const declarationType: Modelo131DeclarationType = c15.gt(0) ? "ingreso" : c15.lt(0) && i.quarter < 4 && !invalidComplementary ? "a_deducir" : "negativa";
  const warnings: string[] = [];
  if (i.laPalma && !laPalmaApplies) {
    warnings.push(`La reducción para La Palma (DA 57.ª de la Ley del IRPF) solo se aplica a los pagos fraccionados del ${p.laPalma.fromQuarter}T y posteriores de ${i.fiscalYear}: en este trimestre no se ha aplicado.`);
  }
  if (minoracion.gt(0)) {
    warnings.push(`La minoración de ${esAmount(minoracion)} € es única por pago: si también presentas el modelo 130 del trimestre, la casilla 13 del 130 y la 09 del 131 no pueden sumar más que ese importe${usedIn130.gt(0) ? ` (aquí se han descontado ${esAmount(usedIn130)} € ya aplicados en el 130)` : ""}.`);
  }
  if (c01.isZero() && c03.isZero() && c05.isZero()) {
    warnings.push("No has indicado ninguna base (casilla 01, 03 ni 05): el pago fraccionado sale cero. Si tienes actividad en módulos, indica el rendimiento neto de la casilla 01.");
  }
  if (c01.gt(0) && i.employeeUnits !== units.toNumber()) warnings.push(`Las unidades de personal asalariado se han redondeado a dos decimales (${esRate(units)}).`);
  if (i.previousYearNetIncome === undefined) {
    warnings.push("No has indicado el rendimiento neto del ejercicio anterior: si fue de 12.000 € o menos, o no tenías actividad (se considera cero), tienes derecho a una minoración de 25 a 100 € en cada pago (casilla 09).");
  }
  if (c05.gt(0)) {
    warnings.push("Las actividades agrícolas, ganaderas y forestales no presentan el 131 si en el año anterior al menos el 70 % de sus ingresos tuvo retención o ingreso a cuenta (art. 109.3 y 109.4 del Reglamento del IRPF).");
  }
  if (invalidComplementary) warnings.push("Una autoliquidación complementaria solo procede si el resultado es una cantidad a ingresar superior a la ya ingresada: con este resultado no hay nada que presentar. Revisa el importe de la anterior.");
  if (declarationType === "a_deducir") warnings.push("Resultado negativo en el 1T, 2T o 3T: se marca «A deducir» y el importe se resta en los siguientes pagos fraccionados del mismo ejercicio (casilla 11).");
  if (declarationType === "negativa" && c15.lt(0) && !invalidComplementary) warnings.push("Resultado negativo en el 4T: se presenta como negativa («resultado cero/sin actividad»); el exceso no se devuelve con el 131, se regulariza en la renta.");

  return envelope({
    calculation: "modelo_131",
    input: i,
    params: p,
    regime: "IRPF estimación objetiva (módulos) — pago fraccionado",
    trace: t,
    result: {
      boxes: Object.fromEntries(
        Object.entries({ "01": c01, "02": c02, "03": c03, "04": c04, "05": c05, "06": c06, "07": c07, "08": c08, "09": c09, "10": c10, "11": c11, "12": c12, "13": c13, "14": c14, "15": c15 }).map(([k, v]) => [k, eur(v)]),
      ),
      rate: rate.toDecimalPlaces(2).toNumber(),
      amountToPay: eur(clampZero(c15)),
      isNegative: c15.lte(0),
      declarationType,
      amountToDeductLater: declarationType === "a_deducir" ? eur(c15.neg()) : 0,
      dueDate: quarterDueDate(i.fiscalYear, i.quarter),
    },
    sources: [
      ...src("AEAT_131", "ORDEN_130_131"),
      { ...src("RIRPF")[0], reference: "Arts. 109 (obligados), 110.1.b) y c), 110.2, 110.3 y 110.4 (importe y deducciones) y 111 (plazos)" },
      ...(i.laPalma ? [{ ...src("LIRPF")[0], reference: "Disposición adicional 57.ª (La Palma), en la redacción del RDL 13/2025 (ejercicio 2025) y del RDL 23/2026 (ejercicio 2026)" }] : []),
      ...src("AEAT_CALENDARIO"),
    ],
    assumptions: [
      `El porcentaje de la casilla 02 es el del art. 110.1.b) del Reglamento del IRPF según las unidades del módulo de personal asalariado: ${m.rateNoEmployees} % con 0, ${m.rateOneEmployee} % de 0,01 a 1 y ${m.rateMoreThanOne} % con más de 1 unidad. Puedes aplicar uno superior, nunca uno inferior (art. 110.4).`,
      "La casilla 01 es el rendimiento neto anual de módulos con los datos-base del 1 de enero, no dividido entre cuatro: cada trimestre se aplica el mismo porcentaje sobre la misma cifra. Debes calcularla tú (o tu gestor) con la orden de módulos del ejercicio; el motor no la deriva.",
      "La minoración de la casilla 09 se aplica en cada trimestre (art. 110.3.c) y el exceso sobre el pago se arrastra a los siguientes pagos del mismo ejercicio mediante la casilla 11. Si presentas también el modelo 130, la minoración es única: la casilla 13 del 130 y la 09 del 131 no pueden sumar más que su importe; indica en `minorationUsedInModelo130` lo que ya aplicas en el 130.",
      "Las unidades de personal asalariado se redondean a dos decimales (mitad hacia arriba): la AEAT las expresa con dos decimales y no precisa otro redondeo.",
      ...(reduced ? [`Los porcentajes se reducen un ${m.ceutaMelillaReduction} % (art. 110.2 del Reglamento del IRPF${laPalmaApplies && !i.ceutaMelilla ? "; La Palma, DA 57.ª de la Ley del IRPF" : ""}) en todas las casillas calculadas; si solo parte de tus actividades tiene derecho, calcula el resto aparte.`] : []),
    ],
    limitations: [
      "Una actividad en módulos con datos-base (casilla 01) más, si procede, ventas sin datos-base (03) y actividades agrícolas, ganaderas o forestales (05). Con varias actividades con distinto personal asalariado, calcula la casilla 02 de cada una y suma los importes.",
      "No calcula el rendimiento neto de módulos (signos, índices correctores, amortización, minoraciones por incentivos y reducciones): se introduce ya calculado.",
      "No incluye la casilla 12 (deducción por adquisición de vivienda habitual con financiación ajena, disposición transitoria decimoctava de la Ley del IRPF, solo para viviendas adquiridas antes de 2013): se deja a cero.",
      "En actividades de temporada el rendimiento y el trimestre se calculan según las instrucciones de la AEAT (unidades del año anterior y días de actividad en el trimestre): introduce el importe que corresponda a tu trimestre.",
      "La reducción para La Palma solo cubre el 4T de 2025 y el 3T y 4T de 2026 (pagos cuyo plazo no había empezado al entrar en vigor el RDL 13/2025 y el RDL 23/2026).",
      "No sustituye la presentación: es un borrador de cálculo para revisar antes de presentar.",
    ],
    warnings,
  });
}
