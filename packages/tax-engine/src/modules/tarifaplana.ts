/**
 * Comprobador de requisitos de la cuota reducida por inicio de actividad («tarifa plana»),
 * art. 38 ter de la Ley 20/2007 en la redacción del RDL 13/2022. Las condiciones salen del texto
 * consolidado del BOE; la cuantía de 80 € se fijó para altas de 2023 a 2025 (disposición transitoria
 * quinta del RDL 13/2022) y desde 2026 la fija la Ley de Presupuestos (ver advertencias).
 */
import { z } from "zod";
import { Trace, envelope } from "../core";
import { cents, d, esAmount, eur, pct } from "../money";
import { getParams } from "../params";
import { FiscalYearSchema, MoneySchema } from "../schemas";
import { src } from "../sources";
import type { CalculationResult } from "../types";

export const FlatRateInputSchema = z.object({
  /** Año natural en que se daría de alta (determina la cuantía y el SMI). */
  fiscalYear: FiscalYearSchema.describe("Año del alta (2025 o 2026)"),
  previousAlta: z
    .enum(["never", "under_2y", "2_to_3y", "over_3y"])
    .default("never")
    .describe("Última vez de alta como autónomo: never (nunca), under_2y (hace menos de 2 años), 2_to_3y (entre 2 y 3 años) u over_3y (hace 3 años o más)"),
  previouslyEnjoyed: z.boolean().default(false).describe("En esa alta anterior disfrutaste de la tarifa plana o de reducciones de inicio de actividad"),
  familyMember: z.boolean().default(false).describe("Eres familiar hasta el segundo grado de un autónomo y te incorporas al RETA"),
  specialGroup: z.boolean().default(false).describe("Tienes discapacidad igual o superior al 33 %, o eres víctima de violencia de género o de terrorismo"),
  expectedNetIncome: MoneySchema.default(0).describe("Rendimientos económicos netos anuales que prevés en el segundo periodo (euros al año)"),
});
export type FlatRateInput = z.input<typeof FlatRateInputSchema>;

export interface FlatRateResult {
  eligible: boolean;
  /** Motivos, en lenguaje llano, por los que se cumple o no se cumple cada requisito. */
  reasons: string[];
  /** Años que deben haber pasado desde la baja anterior para volver a acogerse. */
  yearsWithoutAltaRequired: number;
  firstPeriodMonths: number;
  firstPeriodMonthlyFee: number;
  ordinaryMonthlyFee: number;
  firstPeriodSavings: number;
  annualMinimumWage: number;
  extensionEligible: boolean;
  extensionMonths: number;
  extensionMonthlyFee: number;
  extensionSavings: number;
  totalMonths: number;
  totalSavings: number;
}

export function checkFlatRate(raw: FlatRateInput): CalculationResult<FlatRateResult> {
  const i = FlatRateInputSchema.parse(raw);
  const p = getParams(i.fiscalYear);
  const r = p.reta;
  const t = new Trace();
  const reasons: string[] = [];
  const warnings: string[] = [];

  // Años sin alta: 2, o 3 si ya se disfrutó de las reducciones en el alta anterior (art. 38 ter, apartado 4).
  const required = i.previouslyEnjoyed ? r.flatRateYearsWithoutAltaRepeat : r.flatRateYearsWithoutAlta;
  const yearsOk =
    i.previousAlta === "never" ||
    i.previousAlta === "over_3y" ||
    (i.previousAlta === "2_to_3y" && !i.previouslyEnjoyed);
  t.add("TP.AÑOS_SIN_ALTA", `Años sin alta exigidos`, required, "texto", `${r.flatRateYearsWithoutAlta} años, o ${r.flatRateYearsWithoutAltaRepeat} si ya disfrutaste de las reducciones`);
  if (yearsOk) {
    reasons.push(
      i.previousAlta === "never"
        ? "Cumples: es tu alta inicial en el RETA."
        : `Cumples: han pasado al menos ${required} años desde tu última alta.`,
    );
  } else if (i.previousAlta === "under_2y") {
    reasons.push(`No cumples: tienes que pasar ${required} años sin estar de alta en el RETA desde tu última baja.`);
  } else {
    reasons.push(`No cumples: como ya disfrutaste de las reducciones, tienes que pasar ${r.flatRateYearsWithoutAltaRepeat} años sin estar de alta en el RETA.`);
  }

  const familyOk = !i.familyMember;
  if (!familyOk) reasons.push("No cumples: las reducciones no se aplican a familiares de autónomos hasta el segundo grado de consanguinidad o afinidad (o por adopción) que se incorporan al RETA.");

  const eligible = yearsOk && familyOk;
  t.add("TP.ELEGIBLE", "¿Puedes pedir la cuota reducida?", eligible ? "Sí" : "No", "texto");

  const firstMonths = i.specialGroup ? r.flatRateSpecialMonths : r.flatRateMonths;
  const extMonths = i.specialGroup ? r.flatRateSpecialExtensionMonths : r.flatRateExtensionMonths;
  const fee = d(r.flatRateMonthly);
  const extFee = i.specialGroup ? d(r.flatRateSpecialExtensionMonthly) : fee;

  // Cuota ordinaria de comparación: la base mínima del primer tramo de la tabla general (art. 38 ter.5).
  const ordinary = cents(d(r.brackets[0].baseMin).times(pct(r.totalRate)));
  const smiAnnual = d(p.generalRegime.smiMonthly14).times(14);
  t.add("TP.CUOTA_REDUCIDA", `Cuota reducida durante ${firstMonths} meses`, fee, "EUR/mes");
  t.add("TP.CUOTA_ORDINARIA", "Cuota ordinaria con la base mínima del primer tramo", ordinary, "EUR/mes", `${esAmount(r.brackets[0].baseMin)} × ${r.totalRate} / 100`);
  t.add("TP.SMI", "Salario mínimo interprofesional anual (14 pagas)", smiAnnual, "EUR");

  const firstSavings = eligible ? ordinary.minus(fee).times(firstMonths) : d(0);
  if (eligible) t.add("TP.AHORRO_1", `Ahorro durante los primeros ${firstMonths} meses`, firstSavings);

  const incomeUnderSmi = d(i.expectedNetIncome).lt(smiAnnual);
  const extensionEligible = eligible && incomeUnderSmi;
  if (eligible) {
    reasons.push(
      incomeUnderSmi
        ? `Segundo periodo: puedes pedirlo, tus rendimientos previstos (${esAmount(i.expectedNetIncome)} €) son inferiores al SMI anual (${esAmount(smiAnnual)} €).`
        : `Segundo periodo: no puedes pedirlo, tus rendimientos previstos (${esAmount(i.expectedNetIncome)} €) no son inferiores al SMI anual (${esAmount(smiAnnual)} €).`,
    );
  }
  const extSavings = extensionEligible ? ordinary.minus(extFee).times(extMonths) : d(0);
  if (extensionEligible) t.add("TP.AHORRO_2", `Ahorro durante el segundo periodo (${extMonths} meses)`, extSavings);
  const totalMonths = eligible ? firstMonths + (extensionEligible ? extMonths : 0) : 0;
  const totalSavings = firstSavings.plus(extSavings);
  t.add("TP.AHORRO_TOTAL", "Ahorro total estimado", totalSavings);

  if (i.fiscalYear >= 2026) {
    warnings.push(
      "La disposición transitoria quinta del RDL 13/2022 fija los 80 € para altas de 2023 a 2025 y remite a la Ley de Presupuestos desde 2026. No hay presupuestos nuevos y aplicamos 80 €, pero no hemos podido confirmarlo en una norma publicada: comprueba la cuantía en la Seguridad Social antes de darte de alta.",
    );
  }
  if (extensionEligible) {
    warnings.push("El segundo periodo hay que pedirlo antes de que empiece y con una declaración de que tus rendimientos serán inferiores al SMI; si los superas, la Seguridad Social regulariza las cuotas de ese año.");
  }

  return envelope({
    calculation: "flat_rate_check",
    input: i,
    params: p,
    regime: "RETA — cuota reducida por inicio de actividad",
    trace: t,
    result: {
      eligible,
      reasons,
      yearsWithoutAltaRequired: required,
      firstPeriodMonths: eligible ? firstMonths : 0,
      firstPeriodMonthlyFee: eur(fee),
      ordinaryMonthlyFee: eur(ordinary),
      firstPeriodSavings: eur(firstSavings),
      annualMinimumWage: eur(smiAnnual),
      extensionEligible,
      extensionMonths: extensionEligible ? extMonths : 0,
      extensionMonthlyFee: eur(extFee),
      extensionSavings: eur(extSavings),
      totalMonths,
      totalSavings: eur(totalSavings),
    },
    sources: [
      { ...src("LETA")[0] },
      { ...src("RDL_13_2022")[0], reference: "Disposición transitoria quinta (cuantía de la cuota reducida, 2023-2025)" },
      ...src("SS_AUTONOMOS"),
    ],
    assumptions: [
      "Se compara con la cuota ordinaria que resulta de la base mínima del primer tramo de la tabla general, que es la de quien empieza con rendimientos muy bajos.",
      "El ahorro es una estimación: la cuota reducida cubre contingencias comunes y profesionales y exime de cotizar por cese de actividad y formación profesional (art. 38 ter.1).",
      "Los rendimientos económicos netos se miden como indica el art. 308.1.c) de la Ley General de la Seguridad Social; aquí se toma el importe anual previsto que indicas.",
    ],
    limitations: [
      "No comprueba si estás al corriente de pago con la Seguridad Social ni otros requisitos de tramitación: no figuran en el art. 38 ter y no los hemos verificado en otra norma.",
      "No contempla las bonificaciones autonómicas ni locales (cuota cero, municipios pequeños) ni las del art. 38 bis para reincorporaciones tras la maternidad.",
      "Los autónomos societarios y los del grupo primero del Mar pueden acogerse en los términos del apartado 9 del art. 38 ter; este comprobador no los distingue.",
      "El plazo exacto para pedir el segundo periodo no figura en la ley: consúltalo en Import@ss.",
    ],
    warnings,
  });
}
