/**
 * Comprobador de requisitos de la cuota reducida por inicio de actividad («tarifa plana»),
 * art. 38 ter de la Ley 20/2007 en la redacción del RDL 13/2022. Las condiciones salen del texto
 * consolidado del BOE; la cuantía de 80 € se fijó para altas de 2023 a 2025 (disposición transitoria
 * quinta del RDL 13/2022) y desde 2026 la fija la Ley de Presupuestos (ver advertencias).
 */
import { z } from "zod";
import { Trace, envelope } from "../core";
import { cents, d, esAmount, esRate, eur, pct } from "../money";
import { getParams } from "../params";
import { FiscalYearSchema, MoneySchema } from "../schemas";
import { src } from "../sources";
import type { CalculationResult, FiscalYear } from "../types";
import { computeReta } from "./reta";

/**
 * SMI mensual (14 pagas) del año si el motor tiene sus parámetros DEFINITIVOS. Un año provisional (2027) copia el SMI del anterior
 * mientras no se publica el real decreto: no es el SMI de ese año y no puede pasar por tal en el requisito del segundo periodo.
 */
function knownSmi(year: number): number | null {
  try {
    const p = getParams(year as FiscalYear);
    return p.status === "provisional" ? null : p.generalRegime.smiMonthly14;
  } catch {
    return null;
  }
}

const MEI_KEY = "Mecanismo de Equidad Intergeneracional";

export const FlatRateInputSchema = z.object({
  /** Año natural en que se daría de alta (determina la cuantía y el SMI de referencia). */
  fiscalYear: FiscalYearSchema.describe("Año del alta (2025 o 2026)"),
  timeWithoutAlta: z
    .enum(["never", "under_2y", "2_to_3y", "3y_or_more"])
    .default("never")
    .describe(
      "Tiempo sin estar de alta en el RETA, desde la fecha de efectos de tu última baja hasta la fecha de efectos del nuevo alta: never (nunca has sido autónomo), under_2y (menos de 2 años), 2_to_3y (entre 2 y 3 años) o 3y_or_more (3 años o más)",
    ),
  previouslyEnjoyed: z.boolean().default(false).describe("En tu alta anterior en el RETA disfrutaste de la tarifa plana o de reducciones de inicio de actividad"),
  familyMember: z.boolean().default(false).describe("Eres familiar hasta el segundo grado de un autónomo y te incorporas al RETA"),
  specialGroup: z.boolean().default(false).describe("Tienes discapacidad igual o superior al 33 %, o eres víctima de violencia de género o de terrorismo"),
  expectedNetIncome: MoneySchema.optional().describe(
    "Rendimientos económicos netos anuales que prevés como autónomo (euros al año). Sin este dato no se evalúa el segundo periodo ni se calcula el ahorro",
  ),
});
export type FlatRateInput = z.input<typeof FlatRateInputSchema>;

export interface FlatRateResult {
  eligible: boolean;
  /** Motivos, en lenguaje llano, por los que se cumple o no se cumple cada requisito. */
  reasons: string[];
  /** Años sin alta exigidos para volver a acogerse. */
  yearsWithoutAltaRequired: number;
  firstPeriodMonths: number;
  /** null si no cumples los requisitos. */
  firstPeriodMonthlyFee: number | null;
  /** Cuota ordinaria de comparación, sin MEI; null si no indicas rendimientos. */
  ordinaryMonthlyFee: number | null;
  firstPeriodSavings: number | null;
  annualMinimumWage: number;
  /** Año del SMI usado: el siguiente al alta si el motor lo conoce; si no, el del alta. */
  minimumWageYear: number;
  /** ¿Se ha evaluado el segundo periodo? (necesita los rendimientos previstos). */
  extensionEvaluated: boolean;
  extensionEligible: boolean;
  extensionMonths: number;
  extensionMonthlyFee: number | null;
  extensionSavings: number | null;
  totalMonths: number;
  totalSavings: number | null;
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
  const yearsOk = i.timeWithoutAlta === "never" || i.timeWithoutAlta === "3y_or_more" || (i.timeWithoutAlta === "2_to_3y" && !i.previouslyEnjoyed);
  t.add("TP.AÑOS_SIN_ALTA", "Años sin alta exigidos", required, "texto", `${r.flatRateYearsWithoutAlta} años, o ${r.flatRateYearsWithoutAltaRepeat} si ya disfrutaste de las reducciones`);
  if (yearsOk) {
    reasons.push(i.timeWithoutAlta === "never" ? "Cumples: es tu alta inicial en el RETA." : `Cumples: llevas al menos ${required} años sin estar de alta en el RETA.`);
  } else if (i.timeWithoutAlta === "under_2y") {
    reasons.push(`No cumples: tienen que pasar ${required} años desde la fecha de efectos de tu última baja en el RETA hasta tu nueva alta.`);
  } else {
    reasons.push(`No cumples: como ya disfrutaste de las reducciones, tienen que pasar ${r.flatRateYearsWithoutAltaRepeat} años desde tu última baja en el RETA hasta tu nueva alta.`);
  }

  const familyOk = !i.familyMember;
  if (!familyOk) reasons.push("No cumples: las reducciones no se aplican a familiares de autónomos hasta el segundo grado de consanguinidad o afinidad (o por adopción) que se incorporan al RETA.");

  const eligible = yearsOk && familyOk;
  t.add("TP.ELEGIBLE", "¿Puedes pedir la cuota reducida?", eligible ? "Sí" : "No", "texto");

  const firstMonths = i.specialGroup ? r.flatRateSpecialMonths : r.flatRateMonths;
  const extMonths = i.specialGroup ? r.flatRateSpecialExtensionMonths : r.flatRateExtensionMonths;
  const fee = d(r.flatRateMonthly);
  const extFee = i.specialGroup ? d(r.flatRateSpecialExtensionMonthly) : fee;
  // El SMI que cuenta en el segundo periodo es el de sus años (art. 38 ter.2): el del año siguiente al alta si el motor lo
  // conoce y, si no, el del año del alta como referencia (con aviso).
  const nextSmi = knownSmi(i.fiscalYear + 1);
  const smiYear = nextSmi !== null ? i.fiscalYear + 1 : i.fiscalYear;
  const smiAnnual = d(nextSmi ?? p.generalRegime.smiMonthly14).times(14);
  t.add("TP.SMI", `Salario mínimo interprofesional anual de ${smiYear} (14 pagas)`, smiAnnual, "EUR");

  const hasIncome = i.expectedNetIncome !== undefined;
  const income = d(i.expectedNetIncome ?? 0);

  // Cuota ordinaria de comparación: la del sistema por ingresos reales con el rendimiento previsto, SIN el MEI.
  // El MEI no se bonifica (se paga además de la cuota reducida), así que se excluye de las dos cifras.
  let ordinary: ReturnType<typeof cents> | null = null;
  // Rendimientos medidos como en el cálculo de la cuota (art. 308.1.c LGSS): tras la deducción por gastos genéricos del 7 %.
  let measured = income;
  if (hasIncome) {
    const reta = computeReta({ fiscalYear: i.fiscalYear, annualNetIncomeBeforeSocialSecurity: income.toNumber() });
    measured = reta.values.monthly.times(12);
    t.add("TP.RENDIMIENTO_COMPUTABLE", "Rendimientos netos computables al año (tras la deducción del 7 %)", measured, "EUR");
    const meiRate = r.rateBreakdown[MEI_KEY] ?? 0;
    ordinary = cents(reta.values.fullFee.minus(cents(reta.values.base.times(pct(meiRate)))));
    t.add("TP.CUOTA_ORDINARIA", "Cuota ordinaria con tus rendimientos previstos, sin MEI", ordinary, "EUR/mes", `Base ${esAmount(reta.values.base)} € × ${esRate(d(r.totalRate).minus(meiRate))} %`);
  }
  if (eligible) t.add("TP.CUOTA_REDUCIDA", `Cuota reducida durante ${firstMonths} meses (sin MEI)`, fee, "EUR/mes");

  const firstSavings = eligible && ordinary ? ordinary.minus(fee).times(firstMonths) : null;
  if (firstSavings) t.add("TP.AHORRO_1", `Ahorro durante los primeros ${firstMonths} meses`, firstSavings);

  // Segundo periodo: solo se evalúa con los rendimientos previstos.
  const extensionEvaluated = eligible && hasIncome;
  const extensionEligible = extensionEvaluated && measured.lt(smiAnnual);
  if (eligible && !hasIncome) {
    reasons.push("Segundo periodo: no evaluado, porque no has indicado tus rendimientos netos previstos.");
  } else if (extensionEvaluated) {
    reasons.push(
      extensionEligible
        ? `Segundo periodo: puedes pedirlo, tus rendimientos computables (${esAmount(measured)} € al año, tras la deducción del 7 % de gastos genéricos) son inferiores al SMI anual (${esAmount(smiAnnual)} €).`
        : `Segundo periodo: no puedes pedirlo, tus rendimientos computables (${esAmount(measured)} € al año, tras la deducción del 7 % de gastos genéricos) no son inferiores al SMI anual (${esAmount(smiAnnual)} €).`,
    );
  }
  const extSavings = extensionEligible && ordinary ? ordinary.minus(extFee).times(extMonths) : null;
  if (extSavings) t.add("TP.AHORRO_2", `Ahorro durante el segundo periodo (${extMonths} meses)`, extSavings);
  const totalMonths = eligible ? firstMonths + (extensionEligible ? extMonths : 0) : 0;
  const totalSavings = eligible && ordinary ? (firstSavings ?? d(0)).plus(extSavings ?? d(0)) : null;
  if (totalSavings) t.add("TP.AHORRO_TOTAL", "Ahorro total estimado", totalSavings);

  if (i.fiscalYear >= 2026) {
    warnings.push(
      "La disposición transitoria quinta del RDL 13/2022 fija los 80 € (y los 160 € del tramo posterior de los casos de discapacidad, violencia de género o terrorismo) para altas de 2023 a 2025 y remite a la Ley de Presupuestos desde 2026. No hay presupuestos nuevos y aplicamos esas cifras, pero no hemos podido confirmarlo en una norma publicada: comprueba la cuantía en la Seguridad Social antes de darte de alta.",
    );
  }
  if (extensionEvaluated && nextSmi === null) {
    warnings.push(
      `El requisito del segundo periodo se mide con el SMI de los años que abarca ese periodo (para un alta de ${i.fiscalYear}, a partir de ${i.fiscalYear + 1}), que aún no se conoce: usamos el SMI de ${smiYear} (${esAmount(smiAnnual)} €) como referencia y puede ser distinto.`,
    );
  }
  if (extensionEligible) {
    warnings.push("El segundo periodo hay que pedirlo antes de que empiece y con una declaración de que tus rendimientos serán inferiores al SMI; si los superas, la Seguridad Social regulariza las cuotas de ese año.");
  }

  const feeOrNull = (v: ReturnType<typeof d>, on: boolean) => (on ? eur(v) : null);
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
      firstPeriodMonthlyFee: feeOrNull(fee, eligible),
      ordinaryMonthlyFee: ordinary ? eur(ordinary) : null,
      firstPeriodSavings: firstSavings ? eur(firstSavings) : null,
      annualMinimumWage: eur(smiAnnual),
      minimumWageYear: smiYear,
      extensionEvaluated,
      extensionEligible,
      extensionMonths: extensionEligible ? extMonths : 0,
      extensionMonthlyFee: feeOrNull(extFee, extensionEligible),
      extensionSavings: extSavings ? eur(extSavings) : null,
      totalMonths,
      totalSavings: ordinary === null ? null : totalSavings ? eur(totalSavings) : 0,
    },
    sources: [
      { ...src("LETA")[0] },
      { ...src("RDL_13_2022")[0], reference: "Disposición transitoria quinta (cuantía de la cuota reducida, 2023-2025)" },
      { ...src("LGSS")[0], reference: "Art. 127 bis (Mecanismo de Equidad Intergeneracional) y art. 308.1.c) (rendimientos y regularización)" },
      ...src("SS_AUTONOMOS"),
    ],
    assumptions: [
      "Se compara la cuota reducida con la cuota ordinaria que te correspondería en el sistema de cotización por ingresos reales con tus rendimientos previstos (tramo y base mínima del tramo), sin tarifa plana.",
      `El Mecanismo de Equidad Intergeneracional (MEI, ${esRate(r.rateBreakdown[MEI_KEY] ?? 0)} % en ${i.fiscalYear}) no está bonificado: se paga además de la cuota reducida. Para comparar lo mismo con lo mismo, queda fuera de las dos cifras (la ordinaria y la reducida) y del ahorro; tu pago real mensual es la cuota reducida más el MEI.`,
      "La cuota reducida cubre contingencias comunes y profesionales y exime de cotizar por cese de actividad y formación profesional (art. 38 ter.1).",
      "Se usa el mismo rendimiento previsto para todo el periodo. El rendimiento que se compara con el SMI se mide como en el cálculo de la cuota (art. 308.1.c de la Ley General de la Seguridad Social): el importe previsto menos la deducción del 7 % por gastos genéricos.",
    ],
    limitations: [
      "No comprueba si estás al corriente de pago con la Seguridad Social ni otros requisitos de tramitación: no figuran en el art. 38 ter y no los hemos verificado en otra norma.",
      "No contempla las bonificaciones autonómicas ni locales (cuota cero, municipios pequeños) ni las del art. 38 bis para reincorporaciones tras la maternidad.",
      "Los autónomos societarios y los del grupo primero del Mar pueden acogerse en los términos del apartado 9 del art. 38 ter; este comprobador no los distingue.",
    ],
    warnings,
  });
}
