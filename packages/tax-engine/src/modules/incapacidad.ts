/**
 * Prestación por incapacidad temporal (baja médica) de un trabajador autónomo del RETA.
 *
 * Reglas contrastadas en el BOE el 08/12/2026:
 * - Base reguladora: base de cotización al RETA del mes inmediatamente anterior al mes previo al del hecho causante,
 *   dividida entre 30, cualquiera que sea la contingencia (art. 318.h LGSS, añadido por el art. 1.13 del RDL 31/2026,
 *   en vigor el 21/10/2026 según su disposición final cuarta). Si el alta en el RETA fue en el mes anterior al de la baja,
 *   la base de ese mes anterior; si fue en el mismo mes, la de ese mes.
 * - Cuantía y nacimiento (RD 1273/2003, arts. 10 y 11): contingencias comunes, nada los tres primeros días, 60 % del día 4
 *   al 20 (ambos inclusive) y 75 % desde el 21; accidente de trabajo o enfermedad profesional, 75 % desde el día siguiente
 *   al de la baja. El art. 318.h tiene por no puestas en el RETA las referencias del art. 173.1 a días a cargo del empresario.
 * - Carencia (art. 172 LGSS): 180 días cotizados en los cinco años anteriores en la enfermedad común; ninguno en el accidente,
 *   sea o no de trabajo, ni en la enfermedad profesional.
 * - Duración máxima: 365 días prorrogables por otros 180 (art. 169.1.a); el subsidio se extingue a los 545 días (art. 174.1).
 * - Cuotas: pasados 60 días de baja desde la baja médica, el pago de las cuotas corresponde a la mutua o, en su caso, al SEPE
 *   (art. 309.2 LGSS). Hasta entonces las paga el autónomo.
 * - IRPF: la prestación es rendimiento del trabajo (art. 17.2.a.1.ª LIRPF). Solo se informa; no se calcula.
 */
import { z } from "zod";
import { Trace, envelope } from "../core";
import { type Dec, cents, d, esAmount, esRate, eur, pct } from "../money";
import { getParams } from "../params";
import { FiscalYearSchema } from "../schemas";
import { src } from "../sources";
import type { CalculationResult } from "../types";
import { retaMonthlyFee } from "./panel";

/** Constantes legales de la incapacidad temporal del RETA (no cambian por ejercicio: cambian por norma). */
export const TEMPORARY_DISABILITY_RULES = {
  /** Divisor de la base de cotización mensual (art. 318.h LGSS). */
  baseDivisor: 30,
  /** Tramos de la prestación por contingencias comunes (RD 1273/2003, arts. 10.a y 11.a). */
  common: [
    { fromDay: 1, toDay: 3, rate: 0 },
    { fromDay: 4, toDay: 20, rate: 60 },
    { fromDay: 21, toDay: null, rate: 75 },
  ],
  /** Accidente de trabajo o enfermedad profesional: desde el día siguiente al de la baja (RD 1273/2003, arts. 10.b y 11.b). */
  professional: [
    { fromDay: 1, toDay: 1, rate: 0 },
    { fromDay: 2, toDay: null, rate: 75 },
  ],
  /** Duración ordinaria (art. 169.1.a LGSS) y máxima con la prórroga (art. 174.1 LGSS). */
  ordinaryMaxDays: 365,
  maxDays: 545,
  /** Días de baja durante los que las cuotas siguen a cargo del autónomo (art. 309.2 LGSS). */
  selfPaidContributionDays: 60,
  /** Carencia de la enfermedad común (art. 172.a LGSS). */
  minContributionDays: 180,
  contributionLookbackYears: 5,
  /** Entrada en vigor del art. 318.h LGSS (RDL 31/2026, disposición final cuarta.1). */
  regulatoryBaseRuleFrom: "2026-10-21",
} as const;

const R = TEMPORARY_DISABILITY_RULES;

export const TEMPORARY_DISABILITY_CONTINGENCIES = ["enfermedad_comun", "accidente_no_laboral", "profesional"] as const;
export type TemporaryDisabilityContingency = (typeof TEMPORARY_DISABILITY_CONTINGENCIES)[number];

const IsoDate = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, "Fecha ISO yyyy-mm-dd");

/** Días naturales entre dos fechas ISO válidas (b - a). null si alguna no existe en el calendario. */
function dayIndex(iso: string): number | null {
  const [y, m, day] = iso.split("-").map(Number);
  const t = Date.UTC(y!, m! - 1, day!);
  const back = new Date(t);
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== m! - 1 || back.getUTCDate() !== day) return null;
  return Math.round(t / 86_400_000);
}

function isoFromIndex(idx: number): string {
  return new Date(idx * 86_400_000).toISOString().slice(0, 10);
}

/** Mes (yyyy-mm) desplazado `offset` meses respecto al de una fecha ISO. */
function monthShift(iso: string, offset: number): string {
  const [y, m] = iso.split("-").map(Number);
  const total = y! * 12 + (m! - 1) + offset;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}`;
}

function baseLimits(fiscalYear: Parameters<typeof getParams>[0]) {
  const p = getParams(fiscalYear);
  const min = Math.min(...p.reta.brackets.map((b) => b.baseMin));
  const max = Math.max(...p.reta.brackets.map((b) => b.baseMax));
  return { min, max };
}

export const TemporaryDisabilityInputSchema = z
  .object({
    fiscalYear: FiscalYearSchema.describe("Año de la base de cotización que se usa (2025, 2026 o 2027): fija las bases mínima y máxima del RETA y el tipo de la cuota"),
    contingency: z
      .enum(TEMPORARY_DISABILITY_CONTINGENCIES)
      .default("enfermedad_comun")
      .describe(
        "Causa de la baja: enfermedad_comun, accidente_no_laboral (contingencias comunes) o profesional (accidente de trabajo o enfermedad profesional)",
      ),
    contributionBase: z
      .number()
      .min(0)
      .max(100_000)
      .describe(
        "Base de cotización mensual al RETA (euros) del mes inmediatamente anterior al mes previo al de la baja: para una baja en diciembre, la de octubre. Si te diste de alta el mes anterior a la baja, la de ese mes; si en el mismo mes, la de ese mes",
      ),
    leaveDays: z
      .number()
      .int()
      .min(1)
      .max(R.maxDays)
      .optional()
      .describe("Días naturales de baja, contando el de la baja médica como día 1 (máximo 545). Alternativa a startDate + endDate"),
    startDate: IsoDate.optional().describe("Fecha de la baja médica (yyyy-mm-dd). Con ella se indica de qué mes es la base que corresponde"),
    endDate: IsoDate.optional().describe("Fecha del alta médica o último día de baja (yyyy-mm-dd), inclusive"),
    registrationTiming: z
      .enum(["earlier", "previous_month", "same_month"])
      .default("earlier")
      .describe("Cuándo te diste de alta en el RETA: earlier (antes del mes anterior a la baja), previous_month (el mes anterior a la baja) o same_month (el mismo mes de la baja)"),
    contributionPeriodMet: z
      .boolean()
      .default(true)
      .describe("Tienes al menos 180 días cotizados en los cinco años anteriores a la baja (solo se exige si es enfermedad común)"),
    flatRate: z.boolean().default(false).describe("Pagas la tarifa plana: la cuota que sigues pagando durante la baja es la cuota reducida"),
  })
  .superRefine((v, ctx) => {
    const { min, max } = baseLimits(v.fiscalYear);
    if (v.contributionBase < min || v.contributionBase > max) {
      ctx.addIssue({
        code: "custom",
        path: ["contributionBase"],
        message: `La base de cotización del RETA en ${v.fiscalYear} va de ${esAmount(min)} € a ${esAmount(max)} € al mes.`,
      });
    }
    const start = v.startDate ? dayIndex(v.startDate) : null;
    const end = v.endDate ? dayIndex(v.endDate) : null;
    if (v.startDate && start === null) ctx.addIssue({ code: "custom", path: ["startDate"], message: "La fecha de la baja no existe." });
    if (v.endDate && end === null) ctx.addIssue({ code: "custom", path: ["endDate"], message: "La fecha del alta no existe." });
    if (v.endDate && !v.startDate) ctx.addIssue({ code: "custom", path: ["startDate"], message: "Indica también la fecha de la baja." });
    if (start !== null && end !== null) {
      const days = end - start + 1;
      if (days < 1) ctx.addIssue({ code: "custom", path: ["endDate"], message: "El alta no puede ser anterior a la baja." });
      else if (days > R.maxDays) ctx.addIssue({ code: "custom", path: ["endDate"], message: `La incapacidad temporal dura como máximo ${R.maxDays} días.` });
      else if (v.leaveDays !== undefined && v.leaveDays !== days) {
        ctx.addIssue({ code: "custom", path: ["leaveDays"], message: `Las fechas suman ${days} días y no ${v.leaveDays}.` });
      }
    }
    if (v.leaveDays === undefined && !(v.startDate && v.endDate)) {
      ctx.addIssue({ code: "custom", path: ["leaveDays"], message: "Indica los días de baja o las fechas de baja y alta." });
    }
  });
export type TemporaryDisabilityInput = z.input<typeof TemporaryDisabilityInputSchema>;

export interface TemporaryDisabilitySegment {
  fromDay: number;
  toDay: number;
  days: number;
  /** Porcentaje de la base reguladora (0 = días sin prestación). */
  rate: number;
  dailyAmount: number;
  amount: number;
}

export interface TemporaryDisabilityResult {
  contingency: TemporaryDisabilityContingency;
  /** Tiene derecho a la prestación (carencia cumplida o no exigida). */
  eligible: boolean;
  /** Explicación en lenguaje llano de lo que se ha aplicado. */
  reasons: string[];
  contributionBase: number;
  /** Base reguladora diaria: base de cotización ÷ 30. */
  dailyRegulatoryBase: number;
  leaveDays: number;
  startDate: string | null;
  endDate: string | null;
  /** Mes (yyyy-mm) cuya base de cotización corresponde, si se indica la fecha de la baja (regla vigente desde el 21/10/2026). */
  baseReferenceMonth: string | null;
  segments: TemporaryDisabilitySegment[];
  /** Desglose por tramos en texto, para mostrar como lista. */
  segmentLines: string[];
  /** Días de baja sin prestación. */
  unpaidDays: number;
  totalGross: number;
  /** Media mensual: total ÷ días de baja × 30. */
  averageMonthly: number;
  /** Cuota mensual de autónomos estimada con esa base (o la tarifa plana). */
  monthlyFee: number;
  /** Días de baja en los que las cuotas siguen a cargo del autónomo (hasta el 60). */
  selfPaidContributionDays: number;
  /** Días de baja con las cuotas a cargo de la mutua o del SEPE (desde el 61). */
  contributionPaidByMutuaDays: number;
  /** Estimación de la cuota a tu cargo durante la baja: cuota mensual ÷ 30 × días hasta el 60. */
  estimatedSelfPaidContribution: number;
  /** Prestación bruta menos la cuota estimada a tu cargo. */
  grossMinusContribution: number;
  contributionNote: string;
  irpfNote: string;
}

const CONTINGENCY_LABEL: Record<TemporaryDisabilityContingency, string> = {
  enfermedad_comun: "enfermedad común",
  accidente_no_laboral: "accidente no laboral",
  profesional: "accidente de trabajo o enfermedad profesional",
};

function segmentLine(s: TemporaryDisabilitySegment): string {
  const range = s.fromDay === s.toDay ? `Día ${s.fromDay}` : `Días ${s.fromDay} a ${s.toDay}`;
  const count = `${s.days} ${s.days === 1 ? "día" : "días"}`;
  if (s.rate === 0) return `${range} (${count}): sin prestación`;
  return `${range} (${count}) al ${s.rate} %: ${esAmount(s.dailyAmount)} € al día, ${esAmount(s.amount)} €`;
}

export function calculateTemporaryDisability(raw: TemporaryDisabilityInput): CalculationResult<TemporaryDisabilityResult> {
  const i = TemporaryDisabilityInputSchema.parse(raw);
  const p = getParams(i.fiscalYear);
  const trace = new Trace();
  const warnings: string[] = [];
  const reasons: string[] = [];

  // Días y fechas.
  const start = i.startDate ? dayIndex(i.startDate)! : null;
  const days = i.startDate && i.endDate ? dayIndex(i.endDate)! - start! + 1 : i.leaveDays!;
  const endDate = start !== null ? isoFromIndex(start + days - 1) : null;

  // Mes de la base (art. 318.h LGSS), solo para bajas desde su entrada en vigor.
  let baseReferenceMonth: string | null = null;
  if (i.startDate) {
    if (i.startDate >= R.regulatoryBaseRuleFrom) {
      const offset = i.registrationTiming === "same_month" ? 0 : i.registrationTiming === "previous_month" ? -1 : -2;
      baseReferenceMonth = monthShift(i.startDate, offset);
      if (Number(baseReferenceMonth.slice(0, 4)) !== i.fiscalYear) {
        warnings.push(`La base que corresponde es la de ${baseReferenceMonth}: comprueba que el ejercicio elegido (${i.fiscalYear}) es el de esa base.`);
      }
    } else {
      warnings.push(
        `La baja empieza antes del ${R.regulatoryBaseRuleFrom.split("-").reverse().join("/")}, cuando entró en vigor la regla actual de la base reguladora (art. 318.h LGSS, RDL 31/2026): no indicamos de qué mes es la base que te corresponde.`,
      );
    }
  }

  const base = d(i.contributionBase);
  trace.add("IT.BASE", "Base de cotización mensual de referencia", base, "EUR/mes");
  const dailyBase = cents(base.div(R.baseDivisor));
  trace.add("IT.BASE_REGULADORA", `Base reguladora diaria (base ÷ ${R.baseDivisor})`, dailyBase, "EUR", "Art. 318.h LGSS");

  const professional = i.contingency === "profesional";
  const carenciaRequired = i.contingency === "enfermedad_comun";
  const eligible = !carenciaRequired || i.contributionPeriodMet;

  if (carenciaRequired) {
    reasons.push(
      i.contributionPeriodMet
        ? `Enfermedad común: se exigen ${R.minContributionDays} días cotizados en los ${R.contributionLookbackYears} años anteriores a la baja y los tienes.`
        : `Enfermedad común: sin ${R.minContributionDays} días cotizados en los ${R.contributionLookbackYears} años anteriores a la baja no hay prestación (art. 172 LGSS).`,
    );
  } else {
    reasons.push(`${professional ? "Accidente de trabajo o enfermedad profesional" : "Accidente no laboral"}: no se exige un periodo mínimo de cotización (art. 172 LGSS).`);
  }
  reasons.push(
    professional
      ? "Cobras el 75 % de la base reguladora desde el día siguiente al de la baja."
      : "Los tres primeros días no se cobran; del día 4 al 20, el 60 % de la base reguladora, y desde el día 21, el 75 %.",
  );

  const schedule = professional ? R.professional : R.common;
  const segments: TemporaryDisabilitySegment[] = [];
  let total: Dec = d(0);
  let unpaidDays = 0;
  for (const s of schedule) {
    if (s.fromDay > days) break;
    const to = s.toDay === null ? days : Math.min(s.toDay, days);
    const n = to - s.fromDay + 1;
    const rate = eligible ? s.rate : 0;
    const dailyAmount = cents(dailyBase.times(pct(rate)));
    const amount = dailyAmount.times(n);
    if (rate === 0) unpaidDays += n;
    total = total.plus(amount);
    segments.push({ fromDay: s.fromDay, toDay: to, days: n, rate, dailyAmount: eur(dailyAmount), amount: eur(amount) });
    trace.add(
      `IT.TRAMO_${s.fromDay}`,
      rate === 0 ? `Días ${s.fromDay}-${to}: sin prestación` : `Días ${s.fromDay}-${to}: ${n} × ${esAmount(dailyAmount)} € (${s.rate} %)`,
      amount,
    );
  }
  trace.add("IT.TOTAL", "Prestación bruta total", total);
  const averageMonthly = total.div(days).times(30);

  // Cuotas durante la baja: el art. 309.2 LGSS solo traslada el pago a la mutua «en la situación de incapacidad temporal con
  // derecho a prestación económica». Sin derecho a la prestación, todas las cuotas siguen a cargo del autónomo.
  const monthlyFee = d(retaMonthlyFee(i.fiscalYear, i.contributionBase, i.flatRate));
  const selfPaidDays = eligible ? Math.min(days, R.selfPaidContributionDays) : days;
  const mutuaDays = eligible ? Math.max(days - R.selfPaidContributionDays, 0) : 0;
  const selfPaid = cents(monthlyFee.div(30).times(selfPaidDays));
  trace.add("IT.CUOTA", i.flatRate ? "Cuota mensual (tarifa plana)" : `Cuota mensual estimada (${esRate(p.reta.totalRate)} % de la base)`, monthlyFee, "EUR/mes");
  trace.add("IT.CUOTA_A_CARGO", `Cuota a tu cargo, días 1 a ${selfPaidDays} (estimación por días)`, selfPaid);

  const contributionNote = !eligible
    ? "Estás sin derecho a la prestación, así que sigues pagando la cuota de autónomos durante toda la baja: la mutua (o el SEPE) solo la asume pasados 60 días cuando hay derecho a la prestación (art. 309.2 LGSS)."
    : mutuaDays > 0
      ? `Sigues pagando la cuota de autónomos los primeros ${R.selfPaidContributionDays} días de baja; desde el día ${R.selfPaidContributionDays + 1} la paga la mutua (o el SEPE), y sigues de alta (art. 309.2 LGSS).`
      : `Durante toda la baja sigues pagando la cuota de autónomos: la mutua (o el SEPE) solo la asume desde el día ${R.selfPaidContributionDays + 1} (art. 309.2 LGSS).`;
  const irpfNote =
    "La prestación tributa en el IRPF como rendimiento del trabajo, no como ingreso de tu actividad (art. 17.2.a.1.ª de la Ley del IRPF). No la incluyas en tus facturas ni en el modelo 130.";

  if (days > R.ordinaryMaxDays) {
    warnings.push(`Pasados ${R.ordinaryMaxDays} días, el INSS decide si prorroga la baja hasta un máximo de ${R.maxDays} días (art. 169.1.a LGSS): el cálculo supone que la prórroga se concede.`);
  }
  if (!eligible) warnings.push("Sin la carencia de 180 días no hay prestación por enfermedad común. El accidente, laboral o no, no la exige.");

  const result: TemporaryDisabilityResult = {
    contingency: i.contingency,
    eligible,
    reasons,
    contributionBase: eur(base),
    dailyRegulatoryBase: eur(dailyBase),
    leaveDays: days,
    startDate: i.startDate ?? null,
    endDate,
    baseReferenceMonth,
    segments,
    segmentLines: segments.map(segmentLine),
    unpaidDays,
    totalGross: eur(total),
    averageMonthly: eur(averageMonthly),
    monthlyFee: eur(monthlyFee),
    selfPaidContributionDays: selfPaidDays,
    contributionPaidByMutuaDays: mutuaDays,
    estimatedSelfPaidContribution: eur(selfPaid),
    grossMinusContribution: eur(total.minus(selfPaid)),
    contributionNote,
    irpfNote,
  };

  return envelope({
    calculation: "temporary-disability",
    input: i,
    params: p,
    regime: `RETA — incapacidad temporal por ${CONTINGENCY_LABEL[i.contingency]}`,
    trace,
    result,
    sources: src("LGSS_IT", "RDL_31_2026", "RD_1273_2003", "LIRPF_PRESTACIONES"),
    assumptions: [
      "La base reguladora diaria y el importe de cada día se redondean al céntimo.",
      "Los días de baja son naturales y seguidos, contando el día de la baja médica como el primero.",
      "La cuota a tu cargo se estima a prorrata por días (cuota mensual ÷ 30); el cargo real va por meses naturales.",
      "La cuota se estima con la misma base de cotización que indicas y el tipo del ejercicio elegido.",
    ],
    limitations: [
      "Para cobrar hay que estar al corriente en el pago de las cuotas (art. 12 del RD 1273/2003); no lo comprobamos.",
      "No calcula recaídas (que suman días al proceso anterior), situaciones especiales de incapacidad temporal, pluriactividad ni la prestación por cese de actividad.",
      "La cuantía es bruta: no calcula el IRPF de la prestación.",
    ],
    // Sin `verifiedScope`: las reglas de la prestación están contrastadas, pero la cuota y las bases mínima y máxima salen de
    // los parámetros del ejercicio y heredan su estado.
    warnings,
  });
}
