import { z } from "zod";
import { Trace, applyScale, envelope } from "../core";
import { type Dec, ZERO, clampZero, d, eur, min, pct, ratio } from "../money";
import { getParams } from "../params";
import type { TaxParameters } from "../params/types";
import { FiscalYearSchema, MoneySchema, RegionSchema } from "../schemas";
import { src } from "../sources";
import type { CalculationResult } from "../types";
import { computeAutonomo } from "./autonomo";
import { computeIrpf } from "./irpf";
import { computeReta } from "./reta";

export const CompanyTypeSchema = z
  .enum(["micro", "small", "general", "new"])
  .default("micro")
  .describe("micro: INCN < 1 M€; small: entidad de reducida dimensión (< 10 M€); general; new: entidad de nueva creación (15 %)");
export type CompanyType = z.infer<typeof CompanyTypeSchema>;

export function corporateTax(p: TaxParameters, base: Dec, type: CompanyType): Dec {
  const b = clampZero(base);
  const c = p.corporate;
  switch (type) {
    case "new":
      return b.times(pct(c.newEntity));
    case "micro": {
      const first = min(b, c.micro.firstTranche);
      return first.times(pct(c.micro.firstRate)).plus(clampZero(b.minus(c.micro.firstTranche)).times(pct(c.micro.restRate)));
    }
    case "small":
      return b.times(pct(c.smallCompany));
    default:
      return b.times(pct(c.general));
  }
}

/* ------------------------------------------------------------------ */
/* Impuesto sobre Sociedades                                           */
/* ------------------------------------------------------------------ */

export const CorporateTaxInputSchema = z.object({
  fiscalYear: FiscalYearSchema,
  taxableBase: z.number().min(-100_000_000).max(1_000_000_000),
  companyType: CompanyTypeSchema,
  withholdingsAndPayments: MoneySchema.default(0),
});
export type CorporateTaxInput = z.input<typeof CorporateTaxInputSchema>;

export function calculateCorporateTax(raw: CorporateTaxInput): CalculationResult<{ taxableBase: number; quota: number; effectiveRate: number; result: number }> {
  const i = CorporateTaxInputSchema.parse(raw);
  const p = getParams(i.fiscalYear);
  const t = new Trace();
  const base = d(i.taxableBase);
  t.add("IS.BASE", "Base imponible", base);
  const q = corporateTax(p, base, i.companyType);
  t.add("IS.CUOTA", "Cuota íntegra", q);
  const res = q.minus(i.withholdingsAndPayments);
  t.add("IS.RESULTADO", "Resultado (cuota - pagos a cuenta)", res);
  return envelope({
    calculation: "corporate_tax",
    input: i,
    params: p,
    regime: `Impuesto sobre Sociedades — ${i.companyType}`,
    trace: t,
    result: { taxableBase: eur(base), quota: eur(q), effectiveRate: ratio(q, clampZero(base)), result: eur(res) },
    sources: src("LIS", "LEY_7_2024"),
    // Los tipos de cada ejercicio están en el BOE (art. 29 y DT 44.ª de la LIS): el aviso de «parámetros de 2027 pendientes» no va con ellos.
    verifiedScope: true,
    assumptions: ["La base imponible ya incluye los ajustes extracontables y la compensación de bases negativas."],
    limitations: ["Sin deducciones ni bonificaciones en cuota, reserva de capitalización o nivelación."],
    warnings: base.lt(0) ? ["Base negativa: no hay cuota y podrás compensarla en ejercicios futuros."] : [],
  });
}

/* ------------------------------------------------------------------ */
/* Dividendos                                                          */
/* ------------------------------------------------------------------ */

export const DividendInputSchema = z.object({
  fiscalYear: FiscalYearSchema,
  grossDividends: MoneySchema,
  /** Otras rentas del ahorro del mismo año (intereses, ganancias). */
  otherSavingsIncome: MoneySchema.default(0),
});
export type DividendInput = z.input<typeof DividendInputSchema>;

export function calculateDividendTax(raw: DividendInput): CalculationResult<{ grossDividends: number; withholding: number; tax: number; netDividends: number; pendingAfterWithholding: number; effectiveRate: number }> {
  const i = DividendInputSchema.parse(raw);
  const p = getParams(i.fiscalYear);
  const t = new Trace();
  const g = d(i.grossDividends);
  const other = d(i.otherSavingsIncome);
  const tax = applyScale(g.plus(other), p.irpf.savingsScale).minus(applyScale(other, p.irpf.savingsScale));
  const wh = g.times(pct(19));
  t.add("DIV.BRUTO", "Dividendos brutos", g);
  t.add("DIV.CUOTA", "IRPF del ahorro atribuible a los dividendos", tax.neg());
  t.add("DIV.RETENCION", "Retención practicada (19 %)", wh);
  t.add("DIV.NETO", "Dividendo neto tras impuestos", g.minus(tax));
  return envelope({
    calculation: "dividend_tax",
    input: i,
    params: p,
    regime: "IRPF — base del ahorro",
    trace: t,
    result: { grossDividends: eur(g), withholding: eur(wh), tax: eur(tax), netDividends: eur(g.minus(tax)), pendingAfterWithholding: eur(tax.minus(wh)), effectiveRate: ratio(tax, g) },
    sources: src("LIRPF"),
    assumptions: ["Sin mínimo personal remanente aplicable a la base del ahorro (caso habitual con otras rentas)."],
    limitations: ["No incluye gastos de administración y depósito deducibles ni dividendos extranjeros con doble imposición."],
  });
}

/* ------------------------------------------------------------------ */
/* Autónomo frente a sociedad limitada                                 */
/* ------------------------------------------------------------------ */

export const AutonomoVsSlInputSchema = z.object({
  fiscalYear: FiscalYearSchema,
  region: RegionSchema,
  /** Beneficio anual antes de pagarte a ti mismo (ingresos - gastos, sin IVA y sin tu cuota). */
  annualProfit: MoneySchema,
  age: z.number().int().min(16).max(120).default(40),
  descendantsAges: z.array(z.number().int().min(0).max(25)).max(15).default([]),
  companyType: CompanyTypeSchema,
  /** Porcentaje del beneficio después de impuestos que se reparte como dividendos. */
  dividendPayout: z.number().min(0).max(100).default(100),
  /** Coste anual adicional de mantener una SL (gestoría, registro mercantil, cuentas anuales). */
  extraCompanyCosts: MoneySchema.default(1500),
  /** Sueldo de administrador. Si se omite, se busca el sueldo que maximiza el neto. */
  adminSalary: MoneySchema.optional(),
  /**
   * Computa los dividendos repartidos en la base de cotización del socio administrador (art. 308.1.c regla 1.ª LGSS
   * con art. 305.2.b: «la totalidad de los rendimientos íntegros, dinerarios o en especie, derivados de la participación
   * en los fondos propios» de la entidad, además de los rendimientos del trabajo). Por defecto sí (es lo que dice la ley
   * para el socio con control efectivo); se puede desactivar para ver el escenario antiguo, solo con sueldo.
   */
  includeDividendsInRetaBase: z.boolean().default(true),
  /** Sustituye el % de gastos de difícil justificación del autónomo (p. ej. 5 % en 2027). */
  hardToJustifyRate: z.number().min(0).max(100).optional(),
  /** Sustituye el tope anual de gastos de difícil justificación del autónomo. */
  hardToJustifyCap: MoneySchema.optional(),
});
export type AutonomoVsSlInput = z.input<typeof AutonomoVsSlInputSchema>;

export interface SlScenario {
  adminSalary: number;
  /** Rendimiento anual que computa para la base del RETA societario (sueldo + dividendos si el interruptor está activo), antes de la deducción del 3 %. */
  retaComputableIncome: number;
  socialSecurity: number;
  irpf: number;
  corporateTax: number;
  dividends: number;
  retainedInCompany: number;
  netToOwner: number;
  totalTaxes: number;
}

export interface AutonomoVsSlResult {
  autonomo: { socialSecurity: number; irpf: number; netToOwner: number; totalTaxes: number };
  sociedad: SlScenario;
  difference: number;
  recommendation: "autonomo" | "sociedad" | "similar";
  breakEvenNote: string;
}

function slScenario(i: z.infer<typeof AutonomoVsSlInputSchema>, p: TaxParameters, salary: number): SlScenario & { _raw: Record<string, Dec> } {
  // Los dividendos no dependen de la cuota (la paga el socio, no la sociedad), así que no hay circularidad:
  // primero beneficio → IS → dividendos, y luego la base del RETA con sueldo + dividendos (art. 308 LGSS).
  const companyProfit = d(i.annualProfit).minus(salary).minus(i.extraCompanyCosts);
  const is = corporateTax(p, companyProfit, i.companyType);
  const afterTax = companyProfit.minus(is);
  const dividends = clampZero(afterTax).times(pct(i.dividendPayout));
  const retained = afterTax.minus(dividends);
  const retaIncome = d(salary).plus(i.includeDividendsInRetaBase ? dividends : ZERO);
  const reta = computeReta({ fiscalYear: i.fiscalYear, annualNetIncomeBeforeSocialSecurity: eur(retaIncome), corporate: true }, new Trace());
  const ss = reta.values.monthlyFee.times(12);
  const irpf = computeIrpf(
    { fiscalYear: i.fiscalYear, region: i.region, age: i.age, descendantsAges: i.descendantsAges, workGrossIncome: salary, workSocialSecurity: eur(ss), savingsIncome: eur(dividends) },
    new Trace(),
  ).values.totalQuota;
  const net = d(salary).minus(ss).minus(irpf).plus(dividends);
  return {
    adminSalary: salary,
    retaComputableIncome: eur(retaIncome),
    socialSecurity: eur(ss),
    irpf: eur(irpf),
    corporateTax: eur(is),
    dividends: eur(dividends),
    retainedInCompany: eur(retained),
    netToOwner: eur(net),
    totalTaxes: eur(ss.plus(irpf).plus(is)),
    _raw: { ss, irpf, is, dividends, retained, net },
  };
}

export function compareAutonomoVsSl(raw: AutonomoVsSlInput): CalculationResult<AutonomoVsSlResult> {
  const i = AutonomoVsSlInputSchema.parse(raw);
  const p = getParams(i.fiscalYear);
  const t = new Trace();

  const aut = computeAutonomo(
    { fiscalYear: i.fiscalYear, region: i.region, annualRevenue: i.annualProfit, annualExpenses: 0, age: i.age, descendantsAges: i.descendantsAges, hardToJustifyRate: i.hardToJustifyRate, hardToJustifyCap: i.hardToJustifyCap },
    new Trace(),
  ).values;
  t.add("CMP.AUT.CUOTA", "Autónomo · Cuota de autónomos anual", aut.ssAnnual);
  t.add("CMP.AUT.IRPF", "Autónomo · IRPF anual", aut.irpfAnnual);
  t.add("CMP.AUT.NETO", "Autónomo · Neto para ti", aut.netAnnual);

  let best: ReturnType<typeof slScenario>;
  if (i.adminSalary !== undefined) {
    best = slScenario(i, p, Math.min(i.adminSalary, i.annualProfit));
  } else {
    // Búsqueda en rejilla determinista que termina en pasos de 500 €. Hasta 100.000 € de
    // beneficio recorre todos los múltiplos de 500; por encima, hace una pasada gruesa
    // (unas 200 posiciones) y afina alrededor del mejor punto, para que el coste no crezca
    // con el importe (una sola petición no puede bloquear el servidor).
    // Si se retiene beneficio en la sociedad, maximizamos neto + retenido.
    const score = (s: ReturnType<typeof slScenario>) => s._raw.net.plus(s._raw.retained);
    const max = i.annualProfit;
    best = slScenario(i, p, 0);
    let step = Math.max(500, Math.ceil(max / 200 / 500) * 500);
    let lo = 0;
    let hi = max;
    for (;;) {
      for (let s = lo; s <= hi; s += step) {
        if (s === 0) continue;
        const sc = slScenario(i, p, s);
        if (score(sc).gt(score(best))) best = sc;
      }
      if (step === 500) break;
      lo = Math.max(0, best.adminSalary - step);
      hi = Math.min(max, best.adminSalary + step);
      step = Math.max(500, Math.ceil(step / 10 / 500) * 500);
    }
  }
  t.add("CMP.SL.SUELDO", i.adminSalary !== undefined ? "SL · Sueldo de administrador indicado" : "SL · Sueldo de administrador óptimo (rejilla de 500 €)", d(best.adminSalary));
  t.add("CMP.SL.BASE_RETA", i.includeDividendsInRetaBase ? "SL · Rendimiento computable para el RETA (sueldo + dividendos, art. 308 LGSS)" : "SL · Rendimiento computable para el RETA (solo sueldo; dividendos excluidos por elección)", d(best.retaComputableIncome));
  t.add("CMP.SL.CUOTA", "SL · Cuota de autónomo societario anual", best._raw.ss);
  t.add("CMP.SL.IS", "SL · Impuesto sobre Sociedades", best._raw.is);
  t.add("CMP.SL.IRPF", "SL · IRPF (sueldo + dividendos)", best._raw.irpf);
  t.add("CMP.SL.DIVIDENDOS", "SL · Dividendos repartidos", best._raw.dividends);
  if (!best._raw.retained.isZero()) t.add("CMP.SL.RETENIDO", "SL · Beneficio que queda en la sociedad", best._raw.retained);
  t.add("CMP.SL.NETO", "SL · Neto disponible para ti", best._raw.net);

  const slTotal = best._raw.net.plus(best._raw.retained);
  const diff = slTotal.minus(aut.netAnnual);
  const threshold = d(i.annualProfit).times(0.01).plus(300);
  const recommendation = diff.abs().lte(threshold) ? "similar" : diff.gt(0) ? "sociedad" : "autonomo";
  t.add("CMP.DIFERENCIA", "Diferencia anual (SL - autónomo)", diff);

  const { _raw, ...sociedad } = best;
  void _raw;
  return envelope({
    calculation: "autonomo_vs_sl",
    input: i,
    params: p,
    region: i.region,
    regime: "Comparativa IRPF+RETA frente a IS+IRPF+RETA societario",
    trace: t,
    result: {
      autonomo: { socialSecurity: eur(aut.ssAnnual), irpf: eur(aut.irpfAnnual), netToOwner: eur(aut.netAnnual), totalTaxes: eur(aut.ssAnnual.plus(aut.irpfAnnual)) },
      sociedad,
      difference: eur(diff),
      recommendation,
      breakEvenNote:
        recommendation === "similar"
          ? "Con este beneficio la diferencia es pequeña: pesan más otros factores (responsabilidad limitada, imagen, costes, previsión de crecimiento)."
          : recommendation === "sociedad"
            ? "Con este beneficio la sociedad limitada resulta fiscalmente más eficiente en este escenario."
            : "Con este beneficio seguir como autónomo resulta más eficiente: los costes y la cuota societaria no compensan.",
    },
    warnings: i.includeDividendsInRetaBase ? [] : ["Has desactivado el cómputo de dividendos en la base del RETA: el art. 308 LGSS los computa para el socio con control efectivo, así que la cuota societaria puede estar infravalorada."],
    sources: src("LIRPF", "LIS", "LEY_7_2024", "LGSS", "RDL_13_2022"),
    assumptions: [
      "El sueldo del administrador tributa como rendimiento del trabajo y la cuota de autónomo societario la paga el propio socio.",
      i.includeDividendsInRetaBase
        ? "Base de cotización del socio administrador: sueldo + dividendos repartidos en el año (art. 308.1.c regla 1.ª LGSS: totalidad de los rendimientos íntegros derivados de la participación en los fondos propios, con control efectivo según el art. 305.2.b), con la deducción del 3 % para societarios. El beneficio retenido no computa hasta que se reparte."
        : "AVISO: has desactivado el cómputo de dividendos en la base del RETA. La ley (art. 308 LGSS) los computa para el socio con control efectivo, así que la cuota de este escenario puede estar infravalorada.",
      "Socio único que controla la sociedad y está obligado a cotizar en el RETA.",
      `Costes adicionales anuales de la SL: ${i.extraCompanyCosts} €.`,
      "El beneficio retenido en la sociedad se suma al neto del escenario SL porque sigue siendo patrimonio del socio (tributará al repartirse).",
    ],
    limitations: [
      "No incluye costes de constitución, retribución en especie, operaciones vinculadas ni régimen de los rendimientos de socios profesionales (art. 27 LIRPF).",
      "La decisión de constituir una sociedad tiene implicaciones mercantiles y de responsabilidad que conviene revisar con un profesional.",
    ],
  });
}
