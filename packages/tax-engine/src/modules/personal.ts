import { z } from "zod";
import { Trace, applyScale, envelope } from "../core";
import { type Dec, ZERO, clampZero, d, eur, pct, ratio } from "../money";
import { getParams } from "../params";
import { FiscalYearSchema, MoneySchema, RegionSchema } from "../schemas";
import { src } from "../sources";
import type { CalculationResult } from "../types";
import { computeIrpf } from "./irpf";

/* ------------------------------------------------------------------ */
/* Ganancias patrimoniales (base del ahorro)                           */
/* ------------------------------------------------------------------ */

export const CapitalGainsInputSchema = z.object({
  fiscalYear: FiscalYearSchema,
  /** Valor de transmisión menos gastos de venta. */
  saleValue: MoneySchema,
  /** Valor de adquisición más gastos de compra. */
  acquisitionValue: MoneySchema,
  /** Otras rentas del ahorro del año (para aplicar la escala progresiva correctamente). */
  otherSavingsIncome: MoneySchema.default(0),
});
export type CapitalGainsInput = z.input<typeof CapitalGainsInputSchema>;

export function calculateCapitalGainsTax(raw: CapitalGainsInput): CalculationResult<{ gain: number; tax: number; netGain: number; effectiveRate: number; isLoss: boolean }> {
  const i = CapitalGainsInputSchema.parse(raw);
  const p = getParams(i.fiscalYear);
  const t = new Trace();
  const gain = d(i.saleValue).minus(i.acquisitionValue);
  t.add("GP.TRANSMISION", "Valor de transmisión", d(i.saleValue));
  t.add("GP.ADQUISICION", "Valor de adquisición", d(i.acquisitionValue).neg());
  t.add("GP.GANANCIA", gain.gte(0) ? "Ganancia patrimonial" : "Pérdida patrimonial", gain);
  const other = d(i.otherSavingsIncome);
  const tax = gain.gt(0) ? applyScale(gain.plus(other), p.irpf.savingsScale).minus(applyScale(other, p.irpf.savingsScale)) : ZERO;
  t.add("GP.CUOTA", "IRPF del ahorro atribuible", tax);
  return envelope({
    calculation: "capital_gains_tax",
    input: i,
    params: p,
    regime: "IRPF — base del ahorro",
    trace: t,
    result: { gain: eur(gain), tax: eur(tax), netGain: eur(gain.minus(tax)), effectiveRate: ratio(tax, clampZero(gain)), isLoss: gain.lt(0) },
    sources: src("LIRPF"),
    assumptions: ["Elemento adquirido a título oneroso; residente fiscal en España."],
    limitations: [
      "No aplica coeficientes de abatimiento (bienes anteriores a 1995), exención por reinversión en vivienda habitual ni por mayores de 65 años.",
      "No compensa pérdidas con rendimientos del capital mobiliario ni con saldos de ejercicios anteriores.",
    ],
    warnings: gain.lt(0) ? ["Las pérdidas pueden compensarse con ganancias del mismo año y, con límites, durante los 4 años siguientes."] : [],
  });
}

/* ------------------------------------------------------------------ */
/* Alquiler de vivienda (rendimientos del capital inmobiliario)        */
/* ------------------------------------------------------------------ */

export const RentalInputSchema = z.object({
  fiscalYear: FiscalYearSchema,
  region: RegionSchema,
  annualRent: MoneySchema,
  /** IBI, comunidad, seguros, reparaciones, intereses, suministros a cargo del propietario... */
  annualExpenses: MoneySchema.default(0),
  /** Valor de la construcción (sin suelo) para la amortización del 3 %. */
  constructionValue: MoneySchema.default(0),
  /**
   * Reducción por arrendamiento de vivienda habitual del inquilino (art. 23.2 LIRPF):
   * 0 (no vivienda / temporada), 50 (general contratos desde 26/05/2023), 60 (obras de mejora o contratos anteriores),
   * 70 (primer alquiler joven en zona tensionada), 90 (rebaja de renta en zona tensionada).
   */
  reductionRate: z.union([z.literal(0), z.literal(50), z.literal(60), z.literal(70), z.literal(90)]).default(50),
  /** Otra renta general anual del propietario (sueldo bruto) para calcular el impacto marginal. */
  otherWorkGrossIncome: MoneySchema.default(0),
  otherWorkSocialSecurity: MoneySchema.default(0),
});
export type RentalInput = z.input<typeof RentalInputSchema>;

export function calculateRentalIncomeTax(raw: RentalInput): CalculationResult<{ netRentalIncome: number; reduction: number; taxableRentalIncome: number; additionalIrpf: number; netAfterTax: number; effectiveRate: number }> {
  const i = RentalInputSchema.parse(raw);
  const p = getParams(i.fiscalYear);
  const t = new Trace();
  const amort = d(i.constructionValue).times(pct(3));
  const rent = d(i.annualRent);
  t.add("ALQ.INGRESOS", "Ingresos íntegros por alquiler", rent);
  t.add("ALQ.GASTOS", "Gastos deducibles", d(i.annualExpenses).neg());
  if (amort.gt(0)) t.add("ALQ.AMORTIZACION", "Amortización (3 % del valor de construcción)", amort.neg());
  const net = rent.minus(i.annualExpenses).minus(amort);
  t.add("ALQ.NETO", "Rendimiento neto", net);
  const reduction = net.gt(0) ? net.times(pct(i.reductionRate)) : ZERO;
  if (reduction.gt(0)) t.add("ALQ.REDUCCION", `Reducción por alquiler de vivienda (${i.reductionRate} %)`, reduction.neg());
  const taxable = net.minus(reduction);
  t.add("ALQ.REDUCIDO", "Rendimiento neto reducido", taxable);
  const base = { fiscalYear: i.fiscalYear, region: i.region, workGrossIncome: i.otherWorkGrossIncome, workSocialSecurity: i.otherWorkSocialSecurity };
  const without = computeIrpf(base, new Trace()).values.totalQuota;
  const withRent = computeIrpf({ ...base, otherGeneralIncome: eur(taxable) }, new Trace()).values.totalQuota;
  const extra: Dec = withRent.minus(without);
  t.add("ALQ.IRPF", "IRPF adicional por el alquiler", extra);
  return envelope({
    calculation: "rental_income_tax",
    input: i,
    params: p,
    region: i.region,
    regime: "IRPF — rendimientos del capital inmobiliario",
    trace: t,
    result: { netRentalIncome: eur(net), reduction: eur(reduction), taxableRentalIncome: eur(taxable), additionalIrpf: eur(extra), netAfterTax: eur(rent.minus(i.annualExpenses).minus(extra)), effectiveRate: ratio(extra, rent) },
    sources: src("LIRPF", "LEY_12_2023"),
    assumptions: ["Inmueble arrendado todo el año; los gastos de financiación y reparación no superan los ingresos (art. 23.1.a)."],
    limitations: ["No modela imputación de rentas por periodos vacíos, alquiler turístico (actividad económica/IVA) ni el límite de gastos de financiación."],
  });
}

/* ------------------------------------------------------------------ */
/* Reserva para impuestos (lo que no es tuyo)                          */
/* ------------------------------------------------------------------ */

export const TaxReserveInputSchema = z.object({
  fiscalYear: FiscalYearSchema,
  region: RegionSchema,
  /** Datos acumulados del año hasta hoy (sin IVA). */
  incomeToDate: MoneySchema,
  expensesToDate: MoneySchema.default(0),
  socialSecurityPaidToDate: MoneySchema.default(0),
  monthsElapsed: z.number().int().min(1).max(12),
  /** IVA repercutido y soportado pendiente de liquidar en el trimestre en curso. */
  vatCollectedPending: MoneySchema.default(0),
  vatPaidPending: MoneySchema.default(0),
  withholdingsToDate: MoneySchema.default(0),
  modelo130PaidToDate: MoneySchema.default(0),
  age: z.number().int().min(16).max(120).default(40),
  descendantsAges: z.array(z.number().int().min(0).max(25)).max(15).default([]),
});
export type TaxReserveInput = z.input<typeof TaxReserveInputSchema>;

export function calculateTaxReserve(raw: TaxReserveInput): CalculationResult<{ vatToReserve: number; projectedAnnualIrpf: number; irpfAccruedToDate: number; irpfToReserve: number; totalToReserve: number; safeToSpend: number }> {
  const i = TaxReserveInputSchema.parse(raw);
  const p = getParams(i.fiscalYear);
  const t = new Trace();
  const factor = d(12).div(i.monthsElapsed);
  const netToDate = d(i.incomeToDate).minus(i.expensesToDate).minus(i.socialSecurityPaidToDate);
  const projected = netToDate.times(factor);
  const hard = projected.gt(0) ? Dec_min(projected.times(pct(p.irpf.edsHardToJustifyRate)), p.irpf.edsHardToJustifyCap) : ZERO;
  t.add("RES.NETO_HOY", "Rendimiento neto acumulado", netToDate);
  t.add("RES.PROYECCION", `Proyección anual (×12/${i.monthsElapsed})`, projected);
  const irpf = computeIrpf({ fiscalYear: i.fiscalYear, region: i.region, age: i.age, descendantsAges: i.descendantsAges, activityNetIncome: eur(projected.minus(hard)) }, new Trace()).values.totalQuota;
  t.add("RES.IRPF_ANUAL", "IRPF anual proyectado", irpf);
  const accrued = irpf.div(factor);
  t.add("RES.IRPF_DEVENGADO", "IRPF correspondiente a lo ganado hasta hoy", accrued);
  const irpfReserve = clampZero(accrued.minus(i.withholdingsToDate).minus(i.modelo130PaidToDate));
  t.add("RES.IRPF_RESERVA", "IRPF pendiente (menos retenciones y 130 pagados)", irpfReserve);
  const vat = clampZero(d(i.vatCollectedPending).minus(i.vatPaidPending));
  t.add("RES.IVA", "IVA pendiente de ingresar", vat);
  const total = irpfReserve.plus(vat);
  t.add("RES.TOTAL", "Total a reservar hoy", total);
  return envelope({
    calculation: "tax_reserve",
    input: i,
    params: p,
    region: i.region,
    regime: "IRPF estimación directa simplificada + IVA régimen general",
    trace: t,
    result: {
      vatToReserve: eur(vat),
      projectedAnnualIrpf: eur(irpf),
      irpfAccruedToDate: eur(accrued),
      irpfToReserve: eur(irpfReserve),
      totalToReserve: eur(total),
      // Beneficio acumulado (sin IVA) menos lo que ya te retuvieron tus clientes y lo ya adelantado en el 130 (no llegó a tu cuenta) y menos el IRPF que aún hay que apartar.
      safeToSpend: eur(netToDate.minus(i.withholdingsToDate).minus(irpfReserve).minus(i.modelo130PaidToDate)),
    },
    sources: src("LIRPF", "RIRPF", "LIVA"),
    assumptions: ["El ritmo de ingresos y gastos de lo que queda de año es similar al actual."],
    limitations: ["Sin deducciones; no incluye otros impuestos (IBI, IAE) ni modelos de retenciones a terceros (111/115)."],
  });
}

function Dec_min(a: Dec, b: number): Dec {
  return a.lt(b) ? a : d(b);
}
