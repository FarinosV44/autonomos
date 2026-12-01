import { z } from "zod";
import { Trace, applyScale, envelope, marginalRate } from "../core";
import { type Dec, ZERO, clampZero, d, eur, min, pct, ratio } from "../money";
import { getParams } from "../params";
import type { Bracket, TaxParameters } from "../params/types";
import { src } from "../sources";
import type { CalculationResult, Region } from "../types";
import { FiscalYearSchema, MoneySchema, RegionSchema } from "../schemas";

export const IrpfInputSchema = z.object({
  fiscalYear: FiscalYearSchema,
  region: RegionSchema,
  age: z.number().int().min(0).max(120).default(40),
  /** Edades de los descendientes que dan derecho a mínimo (menores de 25 o con discapacidad). */
  descendantsAges: z.array(z.number().int().min(0).max(25)).max(15).default([]),
  /** Sueldo bruto anual (rendimientos íntegros del trabajo). */
  workGrossIncome: MoneySchema.default(0),
  /** Cotizaciones a la Seguridad Social del trabajador por cuenta ajena. */
  workSocialSecurity: MoneySchema.default(0),
  /** Rendimiento neto de actividades económicas (ya calculado en estimación directa). */
  activityNetIncome: z.number().min(-10_000_000).max(100_000_000).default(0),
  /** Otros rendimientos que integran la base general (p. ej. alquileres ya reducidos). */
  otherGeneralIncome: z.number().min(-10_000_000).max(100_000_000).default(0),
  /** Base del ahorro: dividendos, intereses, ganancias patrimoniales netas. */
  savingsIncome: MoneySchema.default(0),
  /** Aportaciones propias a planes de pensiones individuales (límite general del art. 52.1.b LIRPF). */
  pensionPlanContributions: MoneySchema.default(0),
  /** Aportaciones propias a planes de empleo de autónomos o sectoriales (incremento del art. 52.1.b.2.º). */
  pensionPlanSelfEmployedContributions: MoneySchema.default(0),
  /** Contribuciones empresariales (incremento del art. 52.1.b.1.º). */
  pensionPlanEmployerContributions: MoneySchema.default(0),
  /** Retenciones e ingresos a cuenta ya soportados (nómina, facturas, modelo 130...). */
  withholdingsAndPayments: MoneySchema.default(0),
});
export type IrpfInput = z.input<typeof IrpfInputSchema>;

export interface IrpfResult {
  workNetIncome: number;
  activityNetIncomeAfterReduction: number;
  generalTaxableBase: number;
  savingsTaxableBase: number;
  personalFamilyMinimum: number;
  stateQuota: number;
  regionalQuota: number;
  savingsQuota: number;
  totalQuota: number;
  withholdingsAndPayments: number;
  /** Positivo: a pagar. Negativo: a devolver. */
  result: number;
  effectiveRate: number;
  marginalRate: number;
}

export function regionalScale(p: TaxParameters, region: Region): Bracket[] {
  return region === "otra" ? p.irpf.stateScale : p.irpf.regionalScales[region];
}

export function personalFamilyMinimum(p: TaxParameters, age: number, descendantsAges: number[]): Dec {
  let m = d(p.irpf.personalMinimum);
  if (age >= 65) m = m.plus(p.irpf.personalMinimumOver65);
  if (age >= 75) m = m.plus(p.irpf.personalMinimumOver75);
  descendantsAges.forEach((a, i) => {
    m = m.plus(p.irpf.descendants[Math.min(i, 3)]);
    if (a < 3) m = m.plus(p.irpf.descendantUnder3);
  });
  return m;
}

export function workReduction(p: TaxParameters, netBeforeReduction: Dec): Dec {
  const r = p.irpf.workReduction;
  if (netBeforeReduction.lte(r.lowerThreshold)) return d(r.maxReduction);
  if (netBeforeReduction.lte(r.upperThreshold))
    return d(r.maxReduction).minus(netBeforeReduction.minus(r.lowerThreshold).times(r.factor1));
  if (netBeforeReduction.lte(r.zeroThreshold))
    return clampZero(d(r.midReduction).minus(netBeforeReduction.minus(r.upperThreshold).times(r.factor2)));
  return ZERO;
}

/** Art. 32.2.3º LIRPF: depende del total de rentas no exentas; nunca deja el rendimiento negativo. */
export function activityReduction(p: TaxParameters, net: Dec, totalIncome: Dec): Dec {
  const r = p.irpf.activityReduction;
  if (net.lte(0) || totalIncome.gte(r.zeroAt)) return ZERO;
  const red = totalIncome.lte(r.fullUpTo)
    ? d(r.maxReduction)
    : clampZero(d(r.maxReduction).minus(totalIncome.minus(r.fullUpTo).times(r.factor)));
  return min(red, net);
}

/** Cálculo interno reutilizable por otros módulos (sueldo neto, autónomo vs SL, alquiler...). */
export function computeIrpf(raw: IrpfInput, trace = new Trace()) {
  const i = IrpfInputSchema.parse(raw);
  const p = getParams(i.fiscalYear);

  // 1. Rendimientos del trabajo
  let workNet: Dec = ZERO;
  if (i.workGrossIncome > 0) {
    const gross = d(i.workGrossIncome);
    trace.add("IRPF.TRABAJO.INTEGRO", "Rendimientos íntegros del trabajo", gross);
    const beforeRed = clampZero(gross.minus(i.workSocialSecurity).minus(p.irpf.workOtherExpenses));
    trace.add("IRPF.TRABAJO.GASTOS", "Seguridad Social y otros gastos (2.000 €)", d(i.workSocialSecurity).plus(p.irpf.workOtherExpenses).neg());
    const red = min(workReduction(p, gross.minus(i.workSocialSecurity)), beforeRed);
    if (red.gt(0)) trace.add("IRPF.TRABAJO.REDUCCION", "Reducción por obtención de rendimientos del trabajo (art. 20)", red.neg());
    workNet = clampZero(beforeRed.minus(red));
    trace.add("IRPF.TRABAJO.NETO", "Rendimiento neto reducido del trabajo", workNet);
  }

  // 2. Actividades económicas
  let activityNet = d(i.activityNetIncome);
  if (!activityNet.isZero()) {
    trace.add("IRPF.ACTIVIDAD.NETO", "Rendimiento neto de la actividad", activityNet);
    // Total de rentas no exentas (aproximación: rendimientos netos y base del ahorro).
    const totalRentas = activityNet.plus(workNet).plus(i.otherGeneralIncome).plus(i.savingsIncome);
    const red = activityReduction(p, activityNet, totalRentas);
    if (red.gt(0)) {
      trace.add("IRPF.ACTIVIDAD.REDUCCION", "Reducción para rentas bajas con actividad económica (art. 32.2.3º)", red.neg());
      activityNet = activityNet.minus(red);
    }
  }

  // 3. Base imponible general y reducciones
  const generalBase = workNet.plus(activityNet).plus(i.otherGeneralIncome);
  trace.add("IRPF.BASE_GENERAL", "Base imponible general", generalBase);
  // Art. 52.1 LIRPF: el menor de (a) el 30 % de los rendimientos netos del trabajo y de actividades y (b) 1.500 € más los
  // incrementos por contribuciones empresariales (8.500 €) y por planes de empleo de autónomos y sectoriales (4.250 €), con un
  // máximo conjunto de los incrementos de 8.500 €.
  const employerExtra = min(i.pensionPlanEmployerContributions, p.irpf.pensionPlanEmployerExtra);
  const selfEmployedExtra = min(i.pensionPlanSelfEmployedContributions, p.irpf.pensionPlanSelfEmployedExtra);
  const extras = min(employerExtra.plus(selfEmployedExtra), p.irpf.pensionPlanExtraMax);
  const pensionLimit = min(clampZero(workNet.plus(activityNet)).times(pct(p.irpf.pensionPlanIncomeRate)), extras.plus(p.irpf.pensionPlanLimit));
  const pensionContributed = d(i.pensionPlanContributions).plus(i.pensionPlanSelfEmployedContributions).plus(i.pensionPlanEmployerContributions);
  const pension = min(pensionContributed, pensionLimit);
  if (pension.gt(0)) trace.add("IRPF.PLAN_PENSIONES", "Reducción por aportaciones a planes de pensiones", pension.neg());
  const generalTaxable = clampZero(generalBase.minus(pension));
  const savingsTaxable = d(i.savingsIncome);
  trace.add("IRPF.BASE_LIQUIDABLE_GENERAL", "Base liquidable general", generalTaxable);
  if (savingsTaxable.gt(0)) trace.add("IRPF.BASE_AHORRO", "Base liquidable del ahorro", savingsTaxable);

  // 4. Mínimo personal y familiar (art. 56): se aplica primero a la base general.
  const mpf = personalFamilyMinimum(p, i.age, i.descendantsAges);
  trace.add("IRPF.MINIMO", "Mínimo personal y familiar", mpf);
  const mpfGeneral = min(mpf, generalTaxable);
  const mpfSavings = min(clampZero(mpf.minus(mpfGeneral)), savingsTaxable);

  // 5. Cuotas íntegras (escala sobre la base menos escala sobre el mínimo)
  const rScale = regionalScale(p, i.region);
  const stateQuota = clampZero(applyScale(generalTaxable, p.irpf.stateScale).minus(applyScale(mpfGeneral, p.irpf.stateScale)));
  const regionalQuota = clampZero(applyScale(generalTaxable, rScale).minus(applyScale(mpfGeneral, rScale)));
  const savingsQuota = clampZero(applyScale(savingsTaxable, p.irpf.savingsScale).minus(applyScale(mpfSavings, p.irpf.savingsScale)));
  trace.add("IRPF.CUOTA_ESTATAL", "Cuota íntegra estatal (base general)", stateQuota);
  trace.add("IRPF.CUOTA_AUTONOMICA", "Cuota íntegra autonómica (base general)", regionalQuota);
  if (savingsTaxable.gt(0)) trace.add("IRPF.CUOTA_AHORRO", "Cuota íntegra del ahorro", savingsQuota);
  const totalQuota = stateQuota.plus(regionalQuota).plus(savingsQuota);
  trace.add("IRPF.CUOTA_TOTAL", "Cuota líquida estimada", totalQuota);
  const paid = d(i.withholdingsAndPayments);
  if (paid.gt(0)) trace.add("IRPF.PAGOS_A_CUENTA", "Retenciones y pagos a cuenta", paid.neg());
  const result = totalQuota.minus(paid);
  trace.add("IRPF.RESULTADO", result.gte(0) ? "Resultado: a pagar" : "Resultado: a devolver", result);

  const totalIncome = d(i.workGrossIncome).plus(clampZero(d(i.activityNetIncome))).plus(clampZero(d(i.otherGeneralIncome))).plus(i.savingsIncome);
  const marginal = marginalRate(generalTaxable, p.irpf.stateScale) + marginalRate(generalTaxable, rScale);

  return {
    input: i,
    params: p,
    trace,
    values: { pension, pensionContributed, pensionLimit, workNet, activityNet, generalTaxable, savingsTaxable, mpf, stateQuota, regionalQuota, savingsQuota, totalQuota, paid, result, totalIncome, marginal },
  };
}

export function calculateIrpf(raw: IrpfInput): CalculationResult<IrpfResult> {
  const c = computeIrpf(raw);
  const v = c.values;
  return envelope({
    calculation: "irpf",
    input: c.input,
    params: c.params,
    region: c.input.region,
    regime: "IRPF — tributación individual",
    trace: c.trace,
    result: {
      workNetIncome: eur(v.workNet),
      activityNetIncomeAfterReduction: eur(v.activityNet),
      generalTaxableBase: eur(v.generalTaxable),
      savingsTaxableBase: eur(v.savingsTaxable),
      personalFamilyMinimum: eur(v.mpf),
      stateQuota: eur(v.stateQuota),
      regionalQuota: eur(v.regionalQuota),
      savingsQuota: eur(v.savingsQuota),
      totalQuota: eur(v.totalQuota),
      withholdingsAndPayments: eur(v.paid),
      result: eur(v.result),
      effectiveRate: ratio(v.totalQuota, v.totalIncome),
      marginalRate: v.marginal,
    },
    sources: src("LIRPF", "RIRPF", "AEAT_MANUAL_RENTA", ...regionSources(c.input.region)),
    assumptions: [
      "Tributación individual, residente fiscal en España durante todo el ejercicio.",
      "Mínimo personal y familiar estatal aplicado también en el tramo autonómico.",
      "Descendientes computados íntegramente por el contribuyente (sin prorrateo con el otro progenitor).",
    ],
    limitations: [
      "No incluye deducciones autonómicas ni estatales (vivienda habitual antigua, maternidad, donativos, familia numerosa, deducción por SMI...).",
      "No modela discapacidad, ascendientes, pensiones compensatorias ni tributación conjunta.",
      "No compensa bases negativas de ejercicios anteriores.",
    ],
  });
}

function regionSources(region: Region) {
  switch (region) {
    case "madrid":
      return ["MADRID_TR"] as const;
    case "cataluna":
      return ["CAT_IRPF"] as const;
    case "valencia":
      return ["CV_IRPF"] as const;
    case "andalucia":
      return ["AND_IRPF"] as const;
    default:
      return [] as const;
  }
}

