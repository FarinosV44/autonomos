import { z } from "zod";
import { Trace, envelope } from "../core";
import { d, eur, min, pct, ratio, sum } from "../money";
import { getParams } from "../params";
import { FiscalYearSchema, MoneySchema, RegionSchema } from "../schemas";
import { src } from "../sources";
import type { CalculationResult, FiscalYear } from "../types";
import { computeIrpf } from "./irpf";

/* ------------------------------------------------------------------ */
/* Sueldo neto (trabajador por cuenta ajena)                           */
/* ------------------------------------------------------------------ */

export const SalaryInputSchema = z.object({
  fiscalYear: FiscalYearSchema,
  region: RegionSchema,
  annualGrossSalary: MoneySchema,
  payments: z.union([z.literal(12), z.literal(14)]).default(14),
  age: z.number().int().min(16).max(120).default(35),
  descendantsAges: z.array(z.number().int().min(0).max(25)).max(15).default([]),
  /** Contrato temporal: desempleo del 1,60 % en lugar del 1,55 %. */
  temporaryContract: z.boolean().default(false),
});
export type SalaryInput = z.input<typeof SalaryInputSchema>;

export interface SalaryResult {
  annualGross: number;
  socialSecurityAnnual: number;
  irpfAnnual: number;
  irpfEffectiveRate: number;
  netAnnual: number;
  netPerPayment: number;
  payments: number;
  socialSecurityBreakdown: Array<{ concept: string; rate: number; annual: number }>;
}

export function employeeSocialSecurity(year: FiscalYear, annualGross: number, temporary: boolean) {
  const p = getParams(year);
  const g = p.generalRegime;
  const annualBase = min(Math.max(annualGross, 0), g.maxBaseMonthly * 12);
  const items = [
    { concept: "Contingencias comunes", rate: g.employee.commonContingencies },
    { concept: "Desempleo", rate: temporary ? 1.6 : g.employee.unemployment },
    { concept: "Formación profesional", rate: g.employee.training },
    { concept: "Mecanismo de Equidad Intergeneracional", rate: g.employee.mei },
  ].map((it) => ({ ...it, amount: annualBase.times(pct(it.rate)) }));
  return { annualBase, items, total: sum(items.map((x) => x.amount)) };
}

export function calculateSalaryNet(raw: SalaryInput): CalculationResult<SalaryResult> {
  const i = SalaryInputSchema.parse(raw);
  const p = getParams(i.fiscalYear);
  const t = new Trace();
  const gross = d(i.annualGrossSalary);
  t.add("SAL.BRUTO", "Salario bruto anual", gross);
  const ss = employeeSocialSecurity(i.fiscalYear, i.annualGrossSalary, i.temporaryContract);
  if (ss.annualBase.lt(gross)) t.add("SAL.TOPE", "Base de cotización limitada a la base máxima", ss.annualBase);
  for (const it of ss.items) t.add("SAL.SS", `${it.concept} (${it.rate} %)`, it.amount.neg());
  const irpf = computeIrpf(
    { fiscalYear: i.fiscalYear, region: i.region, age: i.age, descendantsAges: i.descendantsAges, workGrossIncome: i.annualGrossSalary, workSocialSecurity: eur(ss.total) },
    new Trace(),
  );
  t.merge("IRPF", irpf.trace.steps);
  const irpfAnnual = irpf.values.totalQuota;
  const net = gross.minus(ss.total).minus(irpfAnnual);
  t.add("SAL.NETO", "Salario neto anual", net);
  return envelope({
    calculation: "salary_net",
    input: i,
    params: p,
    region: i.region,
    regime: "Régimen General — trabajo por cuenta ajena",
    trace: t,
    result: {
      annualGross: eur(gross),
      socialSecurityAnnual: eur(ss.total),
      irpfAnnual: eur(irpfAnnual),
      irpfEffectiveRate: ratio(irpfAnnual, gross),
      netAnnual: eur(net),
      netPerPayment: eur(net.div(i.payments)),
      payments: i.payments,
      socialSecurityBreakdown: ss.items.map((x) => ({ concept: x.concept, rate: x.rate, annual: eur(x.amount) })),
    },
    sources: src("LIRPF", "RIRPF", "LGSS", "SS_GENERAL"),
    assumptions: [
      "El IRPF mostrado es la cuota anual estimada de la renta; la retención mensual de tu nómina puede diferir y se regulariza en la declaración.",
      "Único pagador, sin otras rentas.",
    ],
    limitations: [
      "No calcula el tipo de retención oficial (algoritmo del art. 85 RIRPF) ni la cuota de solidaridad.",
      "Sin deducciones autonómicas ni situación de discapacidad.",
    ],
  });
}

/* ------------------------------------------------------------------ */
/* Coste de contratar a un trabajador                                  */
/* ------------------------------------------------------------------ */

export const EmployeeCostInputSchema = z.object({
  fiscalYear: FiscalYearSchema,
  annualGrossSalary: MoneySchema,
  /** Tipo de accidentes de trabajo y enfermedades profesionales según CNAE (tarifa de primas). */
  atEpRate: z.number().min(0).max(10).optional(),
  temporaryContract: z.boolean().default(false),
});
export type EmployeeCostInput = z.input<typeof EmployeeCostInputSchema>;

export interface EmployeeCostResult {
  annualGross: number;
  employerSocialSecurity: number;
  totalAnnualCost: number;
  totalMonthlyCost: number;
  employerRate: number;
  breakdown: Array<{ concept: string; rate: number; annual: number }>;
}

export function calculateEmployeeCost(raw: EmployeeCostInput): CalculationResult<EmployeeCostResult> {
  const i = EmployeeCostInputSchema.parse(raw);
  const p = getParams(i.fiscalYear);
  const g = p.generalRegime;
  const t = new Trace();
  const gross = d(i.annualGrossSalary);
  const minAnnual = g.minBaseMonthly * 12;
  const base = min(Math.max(i.annualGrossSalary, minAnnual), g.maxBaseMonthly * 12);
  t.add("EMP.BRUTO", "Salario bruto anual", gross);
  t.add("EMP.BASE", "Base de cotización anual", base);
  const items = [
    { concept: "Contingencias comunes", rate: g.employer.commonContingencies },
    { concept: "Desempleo", rate: i.temporaryContract ? 6.7 : g.employer.unemployment },
    { concept: "FOGASA", rate: g.employer.fogasa },
    { concept: "Formación profesional", rate: g.employer.training },
    { concept: "Mecanismo de Equidad Intergeneracional", rate: g.employer.mei },
    { concept: "Accidentes de trabajo y enfermedades profesionales", rate: i.atEpRate ?? g.employer.defaultAtEp },
  ].map((it) => ({ ...it, amount: base.times(pct(it.rate)) }));
  for (const it of items) t.add("EMP.SS", `${it.concept} (${it.rate} %)`, it.amount);
  const ss = sum(items.map((x) => x.amount));
  const total = gross.plus(ss);
  t.add("EMP.TOTAL", "Coste total anual para la empresa", total);
  return envelope({
    calculation: "employee_cost",
    input: i,
    params: p,
    regime: "Régimen General — cuota empresarial",
    trace: t,
    result: {
      annualGross: eur(gross),
      employerSocialSecurity: eur(ss),
      totalAnnualCost: eur(total),
      totalMonthlyCost: eur(total.div(12)),
      employerRate: Number(items.reduce((a, b) => a + b.rate, 0).toFixed(2)),
      breakdown: items.map((x) => ({ concept: x.concept, rate: x.rate, annual: eur(x.amount) })),
    },
    sources: src("LGSS", "SS_GENERAL"),
    assumptions: [
      `Tipo de AT/EP por defecto ${g.employer.defaultAtEp} % si no se indica el de tu CNAE.`,
      "Si el salario es inferior a la base mínima, se cotiza por la base mínima del grupo de menor cotización.",
    ],
    limitations: [
      "No incluye bonificaciones a la contratación, cuota de solidaridad, horas extra, prevención de riesgos ni costes de convenio.",
      "Bases mínimas por grupo de cotización simplificadas a la del grupo 7.",
    ],
  });
}
