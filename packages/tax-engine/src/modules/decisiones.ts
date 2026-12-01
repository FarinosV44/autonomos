/**
 * F4 · Asistente de decisiones 2027 (Real Decreto-ley 43/2026, de 24 de noviembre).
 *
 * Qué decisiones compara, con las cifras del usuario:
 *  1. Régimen especial de declaración anual del IVA (hasta 85.000 € de volumen de operaciones) frente a seguir trimestral.
 *  2. Pagos fraccionados del IRPF de 2027: 19 % (cifra de negocios < 250.000 €), exención (art. 109.2 RIRPF), método de
 *     cuota (art. 110.5 RIRPF) o régimen actual del 20 %.
 *  3. Estimación objetiva (módulos) frente a directa simplificada, cuando el usuario aporta el rendimiento neto de módulos.
 *  4. Autónomo o sociedad limitada (reutiliza `compareAutonomoVsSl`).
 *
 * Cada regla del RDL 43/2026 se contrastó con el texto del BOE (BOE-A-2026-24701) el 01/12/2026; lo que no está en el
 * texto (modelo y plazo de la declaración anual del IVA, convalidación) queda como «pendiente de confirmar». El RDL
 * sigue pendiente de convalidación por el Congreso: ver `DECISIONS_VERSION` y `RDL_43_2026.status`.
 *
 * Los parámetros de 2027 (escalas, cuotas del RETA, Impuesto sobre Sociedades) aún no existen: se usan los de 2026,
 * salvo los gastos de difícil justificación, que en 2027 vuelven al porcentaje y tope base (DA 67.ª solo para 2026).
 */
import { z } from "zod";
import { Trace, envelope } from "../core";
import { type Dec, ZERO, clampZero, d, esAmount, eur, pct } from "../money";
import { getParams } from "../params";
import { MoneySchema, RegionSchema } from "../schemas";
import { SOURCES } from "../sources";
import type { CalculationResult, LegalSource } from "../types";
import { hardToJustifyExpenses } from "./autonomo";
import { nextBusinessDay, quarterDueDate } from "./calendar";
import { CompanyTypeSchema, compareAutonomoVsSl } from "./company";
import { computeIrpf } from "./irpf";
import { computeReta } from "./reta";

/** Sube con cualquier cambio de las reglas del asistente (independiente de ENGINE_VERSION y CALENDAR_VERSION). */
export const DECISIONS_VERSION = "2026.12-d3";

/** Reglas del RDL 43/2026 que usa el asistente, con el artículo del que salen. Fuente única de cifras y fechas. */
export const RDL_43_2026 = {
  boeId: "BOE-A-2026-24701",
  published: "2026-11-25",
  inForce: "2026-11-26",
  /** El RDL debe convalidarse en los 30 días siguientes a su promulgación (art. 86 CE). Estado no confirmado a 01/12/2026. */
  status: "pendiente_de_convalidacion",
  iva: {
    /** Art. 163 novovicies LIVA (art. 3.Dos). */
    volumeLimit: 85_000,
    /** Art. 61 octodecies RIVA (art. 3.Siete): cargo por domiciliación. */
    paymentDays: ["2027-04-20", "2027-07-20", "2027-10-20"],
    /** DT 7.ª RIVA (art. 3.Ocho): opción en marzo de 2027 con efectos en 2027. */
    optionWindow2027: { from: "2027-03-01", to: "2027-03-31" },
    /** Art. 163 tricies LIVA: la renuncia vale como mínimo tres años. */
    minRenunciationYears: 3,
  },
  irpf: {
    /** Art. 101.11.a LIRPF (art. 2.Uno). */
    reducedRate: 19,
    reducedRateTurnoverLimit: 250_000,
    /** Art. 109.2 RIRPF (art. 2.Cuatro). */
    exemptionTurnoverLimit: 85_000,
    /** Art. 110.5 RIRPF (art. 2.Cinco). */
    quotaMethodTurnoverLimit: 250_000,
    quotaMethodShare: 25,
    /** DT 22.ª RIRPF (art. 2.Seis): opción en marzo de 2027 para los pagos de 2027. */
    optionWindow2027: { from: "2027-03-01", to: "2027-03-31" },
  },
  modulos: {
    /** DT única: renuncias y revocaciones desde el día siguiente a la publicación hasta el 31/12/2026. */
    renunciationWindow: { from: "2026-11-26", to: "2026-12-31" },
    /** DT 32.ª LIRPF (art. 2.Tres): límites de la estimación objetiva prorrogados a 2026 y 2027. */
    limits: { revenue: 250_000, revenueToBusinesses: 125_000, purchases: 250_000 },
  },
} as const;

const IsoDate = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, "Fecha ISO aaaa-mm-dd");

export const Decisions2027InputSchema = z.object({
  region: RegionSchema,
  /** Ingresos de la actividad de 2026 (ejercicio de referencia), sin IVA. */
  annualRevenue: MoneySchema,
  /** Gastos deducibles de 2026, sin IVA y sin la cuota de autónomos. */
  annualExpenses: MoneySchema.default(0),
  /** IVA repercutido en 2026. Si se omite, se estima con el tipo general sobre los ingresos. */
  vatCollected: MoneySchema.optional(),
  /** IVA soportado deducible en 2026. Si se omite, se estima con el tipo general sobre los gastos. */
  vatDeductible: MoneySchema.optional(),
  /** Variación esperada de ingresos, gastos e IVA en 2027 respecto a 2026 (%). */
  expectedGrowthPercent: z.number().min(-90).max(500).default(0),
  /** Meses de actividad en 2026 (si empezaste en 2026, la cifra de negocios se eleva al año). */
  activityMonthsInReferenceYear: z.number().int().min(1).max(12).default(12),
  /** Empiezas la actividad en 2027: sin ejercicio de referencia. */
  startsIn2027: z.boolean().default(false),
  /** Actividad profesional (retención de IRPF en las facturas a empresas) o empresarial. */
  professional: z.boolean().default(true),
  /** % de la facturación sujeta a retención de IRPF. */
  withholdingShare: z.number().min(0).max(100).default(0),
  /** Retención del 7 % de nuevo profesional. */
  newProfessional: z.boolean().default(false),
  irpfRegime: z.enum(["directa_simplificada", "directa_normal", "modulos"]).default("directa_simplificada"),
  vatRegime: z.enum(["general", "simplificado", "caja", "recargo_equivalencia", "exento"]).default("general"),
  /** Liquidas el IVA mensualmente (REDEME, grandes empresas): incompatible con el régimen anual. */
  monthlyVatPeriod: z.boolean().default(false),
  /** Ingresos de 2025, el ejercicio de referencia de los pagos fraccionados de 2027 (último con plazo de declaración vencido antes de abril de 2027). Si se omite, se aproxima con 2026. */
  referenceRevenue2025: MoneySchema.optional(),
  /** Gastos deducibles de 2025 (sin IVA y sin la cuota de autónomos). Con `referenceRevenue2025`, por defecto 0. */
  referenceExpenses2025: MoneySchema.optional(),
  /** Rendimiento neto reducido que te sale por módulos (de tu último modelo 131 o de tu declaración). Sin él no se compara. */
  moduleNetIncome: MoneySchema.optional(),
  /** Parte de los ingresos facturada a empresarios o profesionales (límite de 125.000 € en módulos). */
  revenueToBusinesses: MoneySchema.default(0),
  age: z.number().int().min(16).max(120).default(40),
  descendantsAges: z.array(z.number().int().min(0).max(25)).max(15).default([]),
  companyType: CompanyTypeSchema,
  dividendPayout: z.number().min(0).max(100).default(100),
  extraCompanyCosts: MoneySchema.default(1500),
  /** Fecha de hoy (aaaa-mm-dd) para contar los días que quedan; el motor no lee el reloj. */
  today: IsoDate.optional(),
});
export type Decisions2027Input = z.input<typeof Decisions2027InputSchema>;

export type DecisionId = "iva_anual" | "pago_fraccionado_irpf" | "modulos_directa" | "autonomo_sl";
export type DecisionApplicable = "si" | "no" | "condicionado" | "pendiente";

export interface DecisionFigure {
  label: string;
  value: number;
  unit: "EUR" | "%";
}

export interface DecisionDeadline {
  label: string;
  /** Inicio del plazo (aaaa-mm-dd) o null si solo hay fecha límite. */
  from: string | null;
  /** Último día (aaaa-mm-dd). */
  to: string;
  /** Días naturales hasta `to` (0 el último día); null si no se indicó `today` o ya venció. */
  daysLeft: number | null;
  expired: boolean;
  /** De dónde sale la fecha: texto del RDL 43/2026, calendario fiscal (plazos ordinarios) o pendiente de confirmar. */
  basis: "rdl" | "calendario" | "pendiente";
}

export interface DecisionItem {
  id: DecisionId;
  title: string;
  applicable: DecisionApplicable;
  /** Código estable de la recomendación (para pintarla). */
  recommendation: string;
  /** Frase de la recomendación con las cifras. */
  headline: string;
  figures: DecisionFigure[];
  reasons: string[];
  deadlines: DecisionDeadline[];
  /** Lo que no se ha podido confirmar para esta decisión. */
  pending: string[];
  sources: LegalSource[];
}

export interface Decisions2027Result {
  referenceYear: 2026;
  targetYear: 2027;
  decisionsVersion: string;
  rdlStatus: typeof RDL_43_2026.status;
  /** Cifra de negocios de referencia (elevada al año si la actividad empezó en 2026). */
  turnoverReference: number;
  decisions: DecisionItem[];
  /** Todo lo pendiente de confirmar, sin repetir. */
  pendingConfirmation: string[];
}

const FIG = (label: string, value: Dec | number, unit: DecisionFigure["unit"] = "EUR"): DecisionFigure => ({ label, value: eur(value), unit });
const source = (id: keyof typeof SOURCES, reference: string): LegalSource => ({ ...SOURCES[id], reference });
const RDL = (reference: string) => source("RDL_43_2026", reference);

/** Días naturales entre dos fechas ISO (to - from). */
function daysBetween(from: string, to: string): number {
  return Math.round((Date.UTC(+to.slice(0, 4), +to.slice(5, 7) - 1, +to.slice(8, 10)) - Date.UTC(+from.slice(0, 4), +from.slice(5, 7) - 1, +from.slice(8, 10))) / 86_400_000);
}

function deadline(label: string, from: string | null, to: string, basis: DecisionDeadline["basis"], today?: string): DecisionDeadline {
  const left = today ? daysBetween(today, to) : null;
  return { label, from, to, daysLeft: left !== null && left >= 0 ? left : null, expired: left !== null && left < 0, basis };
}

interface Projection {
  revenue: Dec;
  expenses: Dec;
  ssAnnual: Dec;
  hardToJustify: Dec;
  activityNet: Dec;
  /** Cuota íntegra de IRPF (única renta: la actividad). */
  quota: Dec;
  /** Tipo medio de gravamen general estatal + autonómico (arts. 63.2 y 74.2 LIRPF), en %. */
  avgRate: Dec;
  withholdings: Dec;
  /**
   * Base del modelo 130: ingresos - gastos - cuota de autónomos - gastos de difícil justificación en la simplificada
   * (como `includeHardToJustify` del modelo 130). Es el rendimiento neto positivo.
   */
  profit130: Dec;
}

interface ProjectionOptions {
  /** Ejercicio cuyos parámetros se usan (la referencia de los pagos de 2027 es 2025; 2027 se estima con 2026). */
  year: 2025 | 2026;
  /** Estimación directa simplificada (aplica gastos de difícil justificación). */
  simplified: boolean;
  hardRate: number;
  hardCap: number;
}

function project(i: z.infer<typeof Decisions2027InputSchema>, revenue: Dec, expenses: Dec, o: ProjectionOptions): Projection {
  const p = getParams(o.year);
  const reta = computeReta({ fiscalYear: o.year, annualNetIncomeBeforeSocialSecurity: revenue.minus(expenses).toNumber() }, new Trace());
  const ssAnnual = reta.values.monthlyFee.times(12);
  const preliminary = revenue.minus(expenses).minus(ssAnnual);
  const hard = o.simplified ? hardToJustifyExpenses(preliminary, o.hardRate, o.hardCap) : ZERO;
  const activityNet = preliminary.minus(hard);
  const irpf = computeIrpf({ fiscalYear: o.year, region: i.region, age: i.age, descendantsAges: i.descendantsAges, activityNetIncome: activityNet.toNumber() }, new Trace());
  const v = irpf.values;
  const avg = v.generalTaxable.gt(0) ? v.stateQuota.plus(v.regionalQuota).div(v.generalTaxable).times(100) : ZERO;
  const whRate = i.newProfessional ? p.irpf.professionalWithholdingNewRate : p.irpf.professionalWithholdingRate;
  const withholdings = i.professional ? revenue.times(pct(i.withholdingShare)).times(pct(whRate)) : ZERO;
  return { revenue, expenses, ssAnnual, hardToJustify: hard, activityNet, quota: v.totalQuota, avgRate: avg, withholdings, profit130: clampZero(activityNet) };
}

/** Pago fraccionado del año con el porcentaje dado, descontadas las retenciones (art. 110.1.a RIRPF). */
const installments = (profit130: Dec, rate: number | Dec, withholdings: Dec): Dec => clampZero(profit130.times(pct(rate)).minus(withholdings));

/* ------------------------------------------------------------------ */
/* 1. IVA: declaración anual                                            */
/* ------------------------------------------------------------------ */

function ivaDecision(i: z.infer<typeof Decisions2027InputSchema>, ctx: { turnover: Dec; quota26: Dec; quota27: Dec; t: Trace }): DecisionItem {
  const R = RDL_43_2026.iva;
  const { turnover, quota26, quota27, t } = ctx;
  const reasons: string[] = [];
  const pending: string[] = [
    "El modelo y el plazo exactos de la declaración anual los fijará una orden ministerial (art. 71.10 RIVA según el RDL); el RDL remite el último periodo a los treinta primeros días de enero, pendiente de confirmar.",
  ];
  const blockers: string[] = [];
  if (!i.startsIn2027 && turnover.gt(R.volumeLimit)) blockers.push(`Tu volumen de operaciones de referencia (${esAmount(turnover)} €) supera ${esAmount(R.volumeLimit)} €.`);
  if (i.vatRegime === "exento") blockers.push("Tu actividad está exenta de IVA: no presentas el 303, así que no hay régimen de IVA que decidir.");
  if (i.monthlyVatPeriod) blockers.push("Liquidas el IVA por meses: el régimen anual no se admite con periodo de liquidación mensual.");
  const conditions: string[] = [];
  if (i.vatRegime === "simplificado") conditions.push("Estás en el régimen simplificado del IVA: es incompatible; tendrías que renunciar a él (hasta el 31/12/2026 en la ventana abierta por el RDL, o con la opción de marzo de 2027).");
  if (i.vatRegime === "caja") conditions.push("Estás en el régimen especial del criterio de caja: es incompatible; la opción de marzo de 2027 permite salir de él y obliga a corregir las facturas desde el 1/1/2027.");
  if (i.vatRegime === "recargo_equivalencia") pending.push("Recargo de equivalencia: el texto leído no aclara si es compatible con la declaración anual; consúltalo antes de optar.");

  const refQuota = i.startsIn2027 ? ZERO : clampZero(quota26);
  const payment = refQuota.div(4);
  const paidAnnual = payment.times(3);
  const balance = quota27.minus(paidAnnual);
  const paidQuarterly = clampZero(quota27).times(3).div(4);
  const diff = paidAnnual.minus(paidQuarterly);
  t.add("DEC.IVA.CUOTA_REFERENCIA", "Cuota de IVA de 2026 (repercutido - soportado)", quota26);
  t.add("DEC.IVA.PAGO_A_CUENTA", "Cada pago a cuenta (abril, julio y octubre de 2027)", payment);
  t.add("DEC.IVA.SALDO_ENERO", "Saldo de la declaración anual de 2027 (cuota 2027 - pagos a cuenta)", balance);

  const figures: DecisionFigure[] = [
    FIG("Cuota de IVA de 2026 (base de los pagos a cuenta)", quota26),
    FIG("Cuota de IVA prevista en 2027", quota27),
    FIG("Cada pago a cuenta (20/04, 20/07 y 20/10)", payment),
    FIG("Pagado hasta octubre con el régimen anual", paidAnnual),
    FIG("Pagado hasta octubre si sigues trimestral (1T a 3T)", paidQuarterly),
    FIG("Saldo de enero de 2028 con el régimen anual", balance),
  ];
  const sources = [RDL("Art. 3 (arts. 163 novovicies a 163 duotricies LIVA, art. 61 octodecies RIVA y DT 7.ª RIVA)")];
  const deadlines = [
    deadline("Opción por el régimen anual de 2027 (declaración censal)", R.optionWindow2027.from, R.optionWindow2027.to, "rdl", i.today),
    ...R.paymentDays.map((day, n) => deadline(`Pago a cuenta ${n + 1} de 3 (domiciliado)`, null, day, "rdl", i.today)),
    // 30 de enero de 2028 es domingo: se traslada al siguiente día hábil, como el calendario de los trimestrales.
    deadline("Declaración anual de 2027 (plazo pendiente de confirmar)", null, nextBusinessDay("2028-01-30"), "pendiente", i.today),
  ];

  let applicable: DecisionApplicable;
  let recommendation: string;
  let headline: string;
  if (blockers.length > 0) {
    applicable = "no";
    recommendation = "no_aplicable";
    headline =
      i.vatRegime === "exento"
        ? "El régimen anual del IVA no te afecta: tu actividad está exenta y no presentas el 303."
        : "No puedes acogerte al régimen anual del IVA en 2027 con estos datos: sigues presentando el 303 cada trimestre.";
    reasons.push(...blockers);
  } else {
    const overpay = diff.gt(Math.max(100, clampZero(quota27).times(0.1).toNumber()));
    if (i.startsIn2027) reasons.push("Si empiezas la actividad en 2027 no hay cuota de referencia: los pagos a cuenta del primer año son cero y todo se liquida en la declaración anual.");
    if (overpay) {
      applicable = conditions.length > 0 ? "condicionado" : "si";
      recommendation = "trimestral";
      headline = `Con tu previsión, el régimen anual te haría adelantar ${esAmount(diff)} € más de IVA hasta octubre que si sigues trimestral: te conviene seguir trimestral salvo que priorices tener una sola declaración.`;
      reasons.push("Los pagos a cuenta se calculan sobre la cuota de 2026; si en 2027 tu cuota baja, pagas de más y lo recuperas en la declaración anual.");
    } else {
      applicable = conditions.length > 0 ? "condicionado" : "si";
      recommendation = "anual";
      headline =
        diff.lt(0)
          ? `Opta por el régimen anual en marzo de 2027: cumples el límite y hasta octubre pagarías ${esAmount(diff.neg())} € menos que en trimestral, además de pasar de cuatro autoliquidaciones a una declaración anual.`
          : `Opta por el régimen anual en marzo de 2027: cumples el límite, tus pagos a cuenta coinciden con lo que pagarías en trimestral y pasas de cuatro autoliquidaciones a una declaración anual.`;
      reasons.push("Pagas tres cuartas partes de la cuota de 2026 en abril, julio y octubre por domiciliación y regularizas en la declaración anual.");
    }
    reasons.push(...conditions);
    reasons.push(`La renuncia posterior vale como mínimo ${R.minRenunciationYears} años y los pagos a cuenta de este régimen no se pueden aplazar ni fraccionar (art. 65.2.f LGT, art. 4 del RDL).`);
    if (quota27.lt(0)) reasons.push("Con IVA soportado superior al repercutido, la devolución llegaría con la declaración anual en lugar de con el 4T.");
  }
  return { id: "iva_anual", title: "IVA: declaración anual o trimestral", applicable, recommendation, headline, figures, reasons, deadlines, pending, sources };
}

/* ------------------------------------------------------------------ */
/* 2. IRPF: pagos fraccionados 2027                                     */
/* ------------------------------------------------------------------ */

function irpfDecision(
  i: z.infer<typeof Decisions2027InputSchema>,
  ctx: { turnoverRef: Dec; hasRef: boolean; refGiven: boolean; yRef: Projection; y27: Projection; t: Trace },
): DecisionItem {
  const R = RDL_43_2026.irpf;
  const p = getParams(2026);
  const { turnoverRef, hasRef, refGiven, yRef, y27, t } = ctx;
  const sources = [RDL("Art. 2.Uno, Cuatro, Cinco y Seis (art. 101.11 LIRPF; arts. 109.2 y 110.5 y DT 22.ª RIRPF)")];
  const deadlines = [
    deadline("Opción por el método de cuota para 2027 (declaración censal)", R.optionWindow2027.from, R.optionWindow2027.to, "rdl", i.today),
    ...([1, 2, 3, 4] as const).map((q) => deadline(`Pago fraccionado ${q}T 2027 (modelo 130)`, null, quarterDueDate(2027, q), "calendario", i.today)),
  ];
  const pending = [
    "Se aplica el texto del articulado: pago = 25 % de (rendimiento neto del ejercicio de referencia × tipo medio); el preámbulo habla de «la cuota del último ejercicio». Si la orden de desarrollo lo precisa distinto, la cifra puede variar.",
    "Ejercicio de referencia: el texto fija el último período cuyo plazo de declaración haya terminado antes de que empiece el primer pago fraccionado del año (abril de 2027), es decir, 2025 (la renta de 2026 se presenta de abril a junio de 2027).",
  ];
  if (!refGiven) pending.push("No has indicado tus cifras de 2025: se han usado las de 2026 como aproximación del ejercicio de referencia (con los parámetros de 2025). Indícalas para afinar la exención y el método de cuota.");

  if (i.irpfRegime === "modulos") {
    return {
      id: "pago_fraccionado_irpf", title: "IRPF: pagos fraccionados de 2027", applicable: "no", recommendation: "no_aplicable",
      headline: "En estimación objetiva (módulos) no cambia nada con el RDL 43/2026: sigues con el modelo 131 al 4 %, 3 % o 2 % según tu personal.",
      figures: [], reasons: ["El 19 %, la exención del art. 109.2 y el método de cuota del art. 110.5 son para la estimación directa. Si pasas a directa, vuelve a usar el asistente."],
      deadlines: [], pending: [], sources,
    };
  }

  const rate20 = p.modelo130.rate;
  // Sin actividad en el ejercicio de referencia (empiezas en 2026 o 2027) el 19 % se aplica sin más (art. 101.11.a LIRPF).
  const reduced = !hasRef || turnoverRef.lt(R.reducedRateTurnoverLimit);
  const rateDefault = reduced ? R.reducedRate : rate20;
  const payDefault = installments(y27.profit130, rateDefault, y27.withholdings);
  const payOld = installments(y27.profit130, rate20, y27.withholdings);
  t.add("DEC.IRPF.PAGO_REGLA_GENERAL", `Pagos fraccionados 2027 con el ${rateDefault} % sobre el beneficio, menos retenciones`, payDefault);

  const figures: DecisionFigure[] = [FIG(`Con el ${rateDefault} % (régimen general de 2027)`, payDefault)];
  const reasons: string[] = [];
  let best = { code: "regla_general", pay: payDefault, label: `mantener el ${rateDefault} % general` };

  const exemptBy70 = !i.startsIn2027 && i.professional && i.withholdingShare >= 70;
  if (hasRef) {
    figures.push(FIG(`Con el ${rate20} % del régimen de 2026 (referencia)`, payOld));
    const paymentsRef = installments(yRef.profit130, rate20, yRef.withholdings);
    const cdRef = yRef.quota.minus(yRef.withholdings).minus(paymentsRef);
    t.add("DEC.IRPF.CUOTA_DIFERENCIAL_2025", "Cuota diferencial estimada del ejercicio de referencia, 2025 (negativa: a devolver)", cdRef);
    figures.push(FIG("Cuota diferencial estimada de 2025 (negativa = a devolver)", cdRef));

    const exemptByDiff = turnoverRef.lt(R.exemptionTurnoverLimit) && cdRef.lt(0) && cdRef.abs().gte(paymentsRef);
    if (exemptByDiff || exemptBy70) {
      figures.push(FIG("Sin pagos fraccionados (exención)", ZERO));
      reasons.push(
        exemptByDiff
          ? `Exención del art. 109.2 RIRPF: tu cifra de negocios de 2025, el ejercicio de referencia (${esAmount(turnoverRef)} €), es inferior a ${esAmount(R.exemptionTurnoverLimit)} € y tu renta estimada de ese año sale a devolver ${esAmount(cdRef.abs())} €, igual o más que los pagos fraccionados (${esAmount(paymentsRef)} €).`
          : "Exención por retenciones: al menos el 70 % de tus ingresos profesionales soportan retención (art. 109.2 RIRPF).",
      );
      best = { code: "exencion", pay: ZERO, label: "no presentar el modelo 130" };
    } else {
      const baseAbove = turnoverRef.gte(R.exemptionTurnoverLimit);
      reasons.push(
        baseAbove
          ? `No te alcanza la exención del art. 109.2 RIRPF: tu cifra de negocios de 2025 (${esAmount(turnoverRef)} €) no es inferior a ${esAmount(R.exemptionTurnoverLimit)} €.`
          : "No te alcanza la exención del art. 109.2 RIRPF: tu renta estimada de 2025 no sale a devolver una cifra igual o superior a los pagos fraccionados.",
      );
    }

    const quotaEligible = turnoverRef.lt(R.quotaMethodTurnoverLimit) && cdRef.lt(0) && paymentsRef.gt(0);
    t.add("DEC.IRPF.TIPO_MEDIO", "Tipo medio de gravamen general estatal + autonómico de 2025", yRef.avgRate, "%");
    if (quotaEligible) {
      const payQuota = yRef.activityNet.times(yRef.avgRate.div(100));
      t.add("DEC.IRPF.PAGO_METODO_CUOTA", "Pagos fraccionados 2027 por el método de cuota (4 × 25 % × rendimiento neto × tipo medio)", payQuota);
      figures.push(FIG("Con el método de cuota (art. 110.5 RIRPF), sin descontar retenciones", payQuota));
      figures.push(FIG("Cada pago del método de cuota (25 %)", payQuota.times(pct(R.quotaMethodShare))));
      reasons.push("Cumples los requisitos del método de cuota: cifra de negocios inferior a 250.000 € y renta de 2026 a devolver con pagos fraccionados hechos. Los cuatro pagos son iguales, los fija la AEAT y se cargan por domiciliación.");
      if (payQuota.lt(best.pay)) best = { code: "metodo_cuota", pay: payQuota, label: "optar por el método de cuota" };
    } else {
      reasons.push("No cumples los requisitos del método de cuota (art. 110.5 RIRPF): hace falta cifra de negocios inferior a 250.000 € y que tu renta de 2025 salga a devolver tras haber hecho pagos fraccionados.");
    }
    reasons.push(reduced ? `Tu cifra de negocios de 2025 (${esAmount(turnoverRef)} €) es inferior a 250.000 €: el pago fraccionado baja del ${rate20} % al ${R.reducedRate} % sin que tengas que pedirlo.` : `Tu cifra de negocios de 2025 (${esAmount(turnoverRef)} €) no es inferior a 250.000 €: sigues con el ${rate20} %.`);
  } else {
    reasons.push("Sin actividad en el ejercicio de referencia (2025): en 2027 el pago fraccionado es el 19 % y no se puede optar por el método de cuota ni aplicar la exención por cuota diferencial hasta tener un ejercicio presentado.");
    if (exemptBy70) {
      figures.push(FIG("Sin pagos fraccionados (exención)", ZERO));
      reasons.push("Exención por retenciones: al menos el 70 % de tus ingresos profesionales soportan retención (art. 109.2 RIRPF).");
      best = { code: "exencion", pay: ZERO, label: "no presentar el modelo 130" };
    }
  }

  const saving = payDefault.minus(best.pay);
  const headline =
    best.code === "regla_general"
      ? `Mantén el ${rateDefault} %: ${!hasRef ? "es lo que corresponde sin ejercicio de referencia" : "es la opción más barata a tu alcance"} (${esAmount(payDefault)} € de pagos fraccionados previstos en 2027).`
      : best.code === "exencion"
        ? `Con tus datos no tendrías que presentar el 130 en 2027: te ahorras ${esAmount(payDefault)} € de adelanto frente al ${rateDefault} %. El impuesto del año no cambia: lo regularizas en la renta.`
        : `Optar por el método de cuota en marzo de 2027 reduce tus adelantos de 2027 en ${esAmount(saving)} € (de ${esAmount(payDefault)} € a ${esAmount(best.pay)} €). El impuesto del año no cambia: lo regularizas en la renta.`;
  reasons.push("Lo que decides es cuánto adelantas, no cuánto pagas al año: la renta regulariza la diferencia.");
  if (i.professional && i.withholdingShare > 0) reasons.push("El método de cuota no descuenta las retenciones que soportas (el texto leído no lo prevé); si tienes muchas, compara bien.");
  pending.push("La minoración por rendimientos bajos del art. 110.3.c RIRPF (modelo 130) no se aplica en esta comparación.");
  return { id: "pago_fraccionado_irpf", title: "IRPF: pagos fraccionados de 2027", applicable: "si", recommendation: best.code, headline, figures, reasons, deadlines, pending, sources };
}

/* ------------------------------------------------------------------ */
/* 3. Módulos o directa simplificada                                    */
/* ------------------------------------------------------------------ */

function modulosDecision(
  i: z.infer<typeof Decisions2027InputSchema>,
  ctx: { yDirect: Projection; limits26: { revenue: Dec; toBusinesses: Dec; purchases: Dec }; t: Trace },
): DecisionItem {
  const R = RDL_43_2026.modulos;
  const { yDirect, limits26, t } = ctx;
  const sources = [RDL("Disposición transitoria única (plazo de renuncias y revocaciones) y art. 2.Tres (DT 32.ª LIRPF, límites de la estimación objetiva)")];
  const deadlines = [deadline("Renuncia o revocación del método de estimación objetiva para 2027", R.renunciationWindow.from, R.renunciationWindow.to, "rdl", i.today)];
  const pending = [
    "La permanencia mínima de tres años de la renuncia a módulos y las actividades que admite la orden de módulos de 2027 no se han contrastado en esta revisión.",
    "No se compara el IVA (régimen simplificado frente a general): depende de índices y módulos propios de cada actividad.",
  ];
  const lim = R.limits;
  const breaches: string[] = [];
  // Los límites se miden con el volumen del año inmediato anterior (2026, elevado al año si empezaste en él).
  if (limits26.revenue.gt(lim.revenue)) breaches.push(`ingresos de 2026 de ${esAmount(limits26.revenue)} € (máximo ${esAmount(lim.revenue)} €)`);
  if (limits26.toBusinesses.gt(lim.revenueToBusinesses)) breaches.push(`${esAmount(limits26.toBusinesses)} € de 2026 facturados a empresarios o profesionales (máximo ${esAmount(lim.revenueToBusinesses)} €)`);
  if (limits26.purchases.gt(lim.purchases)) breaches.push(`compras y servicios de 2026 de ${esAmount(limits26.purchases)} € (máximo ${esAmount(lim.purchases)} €)`);

  const reasons: string[] = [];
  if (breaches.length > 0) {
    reasons.push(`Superas los límites de la estimación objetiva para 2027, que se miden con el año anterior: ${breaches.join("; ")}. Estarías en estimación directa.`);
    return { id: "modulos_directa", title: "Módulos o directa simplificada", applicable: "no", recommendation: "directa", headline: "No puedes estar en módulos en 2027 con estos datos: tu régimen sería la estimación directa.", figures: [], reasons, deadlines, pending, sources };
  }
  if (i.moduleNetIncome === undefined) {
    reasons.push("Para comparar necesitamos el rendimiento neto reducido que te sale por módulos (en tu último modelo 131 o en tu declaración). Cada actividad tiene sus propios módulos en la orden anual: no podemos inventarlo.");
    return {
      id: "modulos_directa", title: "Módulos o directa simplificada", applicable: "pendiente", recommendation: "faltan_datos",
      headline: "Indica tu rendimiento neto por módulos para ver qué régimen te cuesta menos IRPF.", figures: [], reasons, deadlines, pending, sources,
    };
  }
  const moduleIrpf = computeIrpf({ fiscalYear: 2026, region: i.region, age: i.age, descendantsAges: i.descendantsAges, activityNetIncome: i.moduleNetIncome }, new Trace()).values.totalQuota;
  // Siempre se compara con la directa SIMPLIFICADA (con difícil justificación), aunque hoy estés en módulos.
  const directIrpf = yDirect.quota;
  const diff = directIrpf.minus(moduleIrpf);
  t.add("DEC.MOD.IRPF_MODULOS", "IRPF 2027 en módulos (sobre el rendimiento neto indicado)", moduleIrpf);
  t.add("DEC.MOD.IRPF_DIRECTA", "IRPF 2027 en estimación directa simplificada", directIrpf);
  const margin = Math.max(100, directIrpf.times(0.03).toNumber());
  const rec = diff.abs().lte(margin) ? "indiferente" : diff.gt(0) ? "modulos" : "directa";
  const figures = [
    FIG("Rendimiento neto en módulos", i.moduleNetIncome),
    FIG("Rendimiento neto en directa simplificada (2027)", yDirect.activityNet),
    FIG("IRPF en módulos", moduleIrpf),
    FIG("IRPF en directa simplificada", directIrpf),
    FIG("Diferencia (directa - módulos)", diff),
  ];
  const inModules = i.irpfRegime === "modulos";
  const headline =
    rec === "indiferente"
      ? "La diferencia de IRPF entre módulos y directa simplificada es pequeña: decide por el IVA, la carga administrativa y tus previsiones de gastos."
      : rec === "modulos"
        ? `Módulos te sale ${esAmount(diff)} € más barato de IRPF al año que la directa simplificada${inModules ? ": no renuncies" : `: si quieres volver a módulos, la ventana de revocación llega hasta el ${R.renunciationWindow.to.split("-").reverse().join("/")}`}.`
        : `La directa simplificada te sale ${esAmount(diff.neg())} € más barata de IRPF al año que módulos${inModules ? `: renuncia a módulos antes del ${R.renunciationWindow.to.split("-").reverse().join("/")}` : ": no necesitas hacer nada si ya estás en directa"}.`;
  reasons.push("En módulos no se deducen los gastos reales: pagas por el rendimiento que fijan los módulos aunque tus gastos sean mayores o menores.");
  reasons.push("Los límites de la estimación objetiva (250.000 € de ingresos, 125.000 € a empresarios y 250.000 € de compras) están prorrogados para 2026 y 2027.");
  if (rec !== "indiferente") reasons.push("Solo se compara el IRPF con tu cuota de autónomos igual en ambos casos; el IVA puede cambiar el resultado.");
  return { id: "modulos_directa", title: "Módulos o directa simplificada", applicable: "si", recommendation: rec, headline, figures, reasons, deadlines, pending, sources };
}

/* ------------------------------------------------------------------ */
/* 4. Autónomo o SL                                                     */
/* ------------------------------------------------------------------ */

function slDecision(i: z.infer<typeof Decisions2027InputSchema>, ctx: { y27: Projection; t: Trace }): DecisionItem {
  const { y27, t } = ctx;
  const profit = y27.revenue.minus(y27.expenses);
  const sources = [SOURCES.LIRPF, SOURCES.LIS, SOURCES.LEY_7_2024].map((s) => ({ ...s }));
  const pending = ["El Impuesto sobre Sociedades de 2027 (calendario de la Ley 7/2024) no está en el motor: se usa el de 2026.", "No incluye costes de constitución ni el régimen de socios profesionales."];
  if (profit.lte(0)) {
    return { id: "autonomo_sl", title: "Autónomo o sociedad limitada", applicable: "pendiente", recommendation: "sin_beneficio", headline: "Sin beneficio previsto no hay nada que comparar: seguir como autónomo.", figures: [], reasons: ["La sociedad tiene costes fijos que sin beneficio no compensan."], deadlines: [], pending, sources };
  }
  // El autónomo de 2027 deduce la difícil justificación al 5 % con tope de 2.000 € (la DA 67.ª solo vale para 2026).
  const base = getParams(2025).irpf;
  const cmp = compareAutonomoVsSl({
    fiscalYear: 2026,
    region: i.region,
    annualProfit: eur(profit),
    age: i.age,
    descendantsAges: i.descendantsAges,
    companyType: i.companyType,
    dividendPayout: i.dividendPayout,
    extraCompanyCosts: i.extraCompanyCosts,
    hardToJustifyRate: base.edsHardToJustifyRate,
    hardToJustifyCap: base.edsHardToJustifyCap,
  });
  const r = cmp.result;
  t.add("DEC.SL.NETO_AUTONOMO", "Neto como autónomo (beneficio 2027 previsto)", r.autonomo.netToOwner);
  t.add("DEC.SL.NETO_SL", "Neto con SL (sueldo, dividendos y lo retenido)", r.sociedad.netToOwner + r.sociedad.retainedInCompany);
  const rec = r.recommendation;
  return {
    id: "autonomo_sl",
    title: "Autónomo o sociedad limitada",
    applicable: "si",
    recommendation: rec,
    headline:
      rec === "sociedad"
        ? `Con ${esAmount(profit)} € de beneficio la SL te dejaría ${esAmount(r.difference)} € más al año (sueldo óptimo de ${esAmount(r.sociedad.adminSalary)} €). Antes de decidir, cuenta los costes de constitución y la parte mercantil.`
        : rec === "autonomo"
          ? `Con ${esAmount(profit)} € de beneficio seguir como autónomo te deja ${esAmount(Math.abs(r.difference))} € más al año que una SL.`
          : `Con ${esAmount(profit)} € de beneficio la diferencia entre autónomo y SL es pequeña (${esAmount(Math.abs(r.difference))} €): pesan más la responsabilidad, la imagen y los costes.`,
    figures: [
      FIG("Neto como autónomo", r.autonomo.netToOwner),
      FIG("Neto con SL (sueldo y dividendos)", r.sociedad.netToOwner),
      FIG("Beneficio que queda en la SL", r.sociedad.retainedInCompany),
      FIG("Diferencia anual a favor de la SL (negativa: a favor del autónomo)", r.difference),
      FIG("Sueldo de administrador óptimo", r.sociedad.adminSalary),
    ],
    reasons: [r.breakEvenNote, "No hay plazo legal para esta decisión: puedes constituir la sociedad cuando quieras. El RDL 43/2026 no la cambia."],
    deadlines: [],
    pending,
    sources,
  };
}

/* ------------------------------------------------------------------ */
/* Cálculo completo                                                     */
/* ------------------------------------------------------------------ */

export function calculateDecisions2027(raw: Decisions2027Input): CalculationResult<Decisions2027Result> {
  const i = Decisions2027InputSchema.parse(raw);
  const p = getParams(2026);
  const base = getParams(2025).irpf;
  const t = new Trace();
  const growth = d(1).plus(pct(i.expectedGrowthPercent));
  const revenue26 = d(i.annualRevenue);
  const expenses26 = d(i.annualExpenses);
  const months = i.startsIn2027 ? 12 : i.activityMonthsInReferenceYear;
  // Volumen de 2026 elevado al año: el de «año natural anterior» del IVA anual y de los límites de módulos.
  const annualize = (v: Dec) => v.times(12).div(months);
  const turnover = annualize(revenue26);
  t.add("DEC.BASE.CIFRA_NEGOCIOS", "Cifra de negocios de 2026, elevada al año (IVA anual y límites de módulos)", turnover);

  // Ejercicio de referencia de los pagos fraccionados de 2027: 2025 (último con plazo de declaración vencido antes de abril de 2027).
  const refGiven = i.referenceRevenue2025 !== undefined;
  const refRevenue = refGiven ? d(i.referenceRevenue2025!) : turnover;
  const refExpenses = refGiven ? d(i.referenceExpenses2025 ?? 0) : annualize(expenses26);
  const hasRef = !i.startsIn2027 && (refGiven ? refRevenue.gt(0) : months === 12);
  const simplified = i.irpfRegime !== "directa_normal";
  const yRef = project(i, refRevenue, refExpenses, { year: 2025, simplified, hardRate: base.edsHardToJustifyRate, hardCap: base.edsHardToJustifyCap });
  // En 2027 los gastos de difícil justificación vuelven al porcentaje y tope base: la DA 67.ª solo vale para 2026.
  const o27 = { year: 2026 as const, simplified, hardRate: base.edsHardToJustifyRate, hardCap: base.edsHardToJustifyCap };
  const y27 = project(i, revenue26.times(growth), expenses26.times(growth), o27);
  // Para comparar con módulos se usa siempre la directa simplificada, esté o no el usuario en ella.
  const yDirect = simplified ? y27 : project(i, revenue26.times(growth), expenses26.times(growth), { ...o27, simplified: true });
  t.add("DEC.BASE.RENDIMIENTO_REFERENCIA", "Rendimiento neto de la actividad en 2025, ejercicio de referencia de los pagos fraccionados", yRef.activityNet);
  t.add("DEC.BASE.RENDIMIENTO_2027", "Rendimiento neto previsto en 2027 (difícil justificación al 5 %, máx. 2.000 €)", y27.activityNet);
  t.add("DEC.BASE.CUOTA_IRPF_2027", "IRPF previsto de 2027", y27.quota);
  const limits26 = { revenue: turnover, toBusinesses: annualize(d(i.revenueToBusinesses)), purchases: annualize(expenses26) };

  const vat26 = d(i.vatCollected ?? revenue26.times(pct(p.iva.general))).minus(i.vatDeductible ?? expenses26.times(pct(p.iva.general)));
  const vat27 = vat26.times(growth);

  const decisions = [
    ivaDecision(i, { turnover, quota26: vat26, quota27: vat27, t }),
    irpfDecision(i, { turnoverRef: refRevenue, hasRef, refGiven, yRef, y27, t }),
    modulosDecision(i, { yDirect, limits26, t }),
    slDecision(i, { y27, t }),
  ];
  const pendingConfirmation = [
    "Convalidación del Real Decreto-ley 43/2026 por el Congreso de los Diputados (art. 86 de la Constitución): no se ha podido confirmar a 01/12/2026. Si no se convalida, las reglas de 2027 dejan de aplicarse.",
    ...new Set(decisions.flatMap((x) => x.pending)),
  ];
  const warnings = [
    "Real Decreto-ley 43/2026 pendiente de convalidación por el Congreso: las reglas de 2027 pueden cambiar o decaer.",
    "Estimación para decidir, no asesoramiento: con tus datos reales conviene que lo revise un profesional antes de presentar la declaración censal.",
  ];
  if (i.vatCollected === undefined || i.vatDeductible === undefined) warnings.push("No has indicado el IVA de 2026: se ha estimado con el tipo general sobre ingresos y gastos. Indica tus cifras reales para afinar el IVA.");

  return envelope({
    calculation: "decisiones_2027",
    // El identificador del cálculo incluye la versión de las reglas del asistente (el id solo usa esto para el hash).
    input: { ...i, decisionsVersion: DECISIONS_VERSION },
    params: p,
    region: i.region,
    regime: "RDL 43/2026: decisiones fiscales de 2027",
    trace: t,
    result: {
      referenceYear: 2026,
      targetYear: 2027,
      decisionsVersion: DECISIONS_VERSION,
      rdlStatus: RDL_43_2026.status,
      turnoverReference: eur(turnover),
      decisions,
      pendingConfirmation,
    },
    sources: [
      SOURCES.RDL_43_2026,
      SOURCES.LIRPF,
      SOURCES.RIRPF,
      SOURCES.LIVA,
      SOURCES.LIS,
    ],
    assumptions: [
      "Ejercicio de referencia 2026 y cifras de 2027 iguales a las de 2026 salvo la variación indicada; reparto uniforme durante el año.",
      "Parámetros de 2026 (escalas, cuota del RETA, Impuesto sobre Sociedades) para estimar 2027, que aún no están publicados; los gastos de difícil justificación de 2027 al 5 % con tope de 2.000 €.",
      "Única renta: la actividad económica; actividad no agrícola, ganadera, forestal ni pesquera; cuota de autónomos ordinaria.",
      "El volumen de operaciones del IVA se aproxima con los ingresos sin IVA.",
    ],
    limitations: [
      "Pagos fraccionados: no incluye la minoración por rendimientos bajos (art. 110.3.c RIRPF), reducciones por Ceuta, Melilla o La Palma ni pagos del modelo 130 irregulares entre trimestres.",
      "IVA: no modela prorrata, criterio de caja ni devolución mensual; el saldo de cada trimestre se reparte uniformemente.",
      "Módulos: el rendimiento neto de módulos lo aporta el usuario; el asistente no calcula módulos ni el IVA simplificado.",
    ],
    warnings,
    reviewStatus: "pending_professional_review",
  });
}
