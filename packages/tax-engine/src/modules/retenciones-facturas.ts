/**
 * Modelos 111 y 115 a partir de las facturas registradas (panel del cliente).
 *
 * ENTRADAS INTERNAS (no forman parte de la API pública, REST ni MCP): el 111 y el 115 que prepara el área
 * privada con las facturas recibidas que llevan retención. A diferencia de `calculateModelo111/115`, aquí la
 * retención NO se recalcula como tipo × base: es la que consta en cada factura (la que has practicado de
 * verdad) y se suma tal cual, igual que el 303 del panel usa las cuotas registradas. Los tipos distintos de
 * los previstos en la norma solo generan un aviso. Las sumas las hace quien llama en céntimos enteros.
 */
import { z } from "zod";
import { Trace, envelope } from "../core";
import { cents, clampZero, d, esRate, eur } from "../money";
import { getParams } from "../params";
import { FiscalYearSchema, MoneySchema } from "../schemas";
import { src } from "../sources";
import type { CalculationResult } from "../types";
import { quarterDueDate } from "./calendar";
import { annualDueDate } from "./modelos";

const QuarterSchema = z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]);
const CountSchema = z.number().int().min(0).max(1_000_000);
const RatesSeenSchema = z.array(z.number().min(0).max(100)).max(50).default([]);

/** Criterio de periodo (art. 78.1 RIRPF) y aviso cuando una factura no tiene fecha de pago. */
export const WITHHOLDING_PERIOD_ASSUMPTION =
  "Las facturas se agrupan por la fecha de pago (la obligación de retener nace al pagar la renta o, si es anterior, cuando es exigible: art. 78.1 del Reglamento del IRPF); sin fecha de pago se usa la de la factura.";
const WITHOUT_PAYMENT_DATE = (n: number) =>
  `${n === 1 ? "1 factura no tiene" : `${n} facturas no tienen`} fecha de pago: se ha usado la fecha de la factura para asignarla${n === 1 ? "" : "s"} al trimestre. Si la pagaste en otro trimestre, indica la fecha de pago para que se cuente donde corresponde.`;

/* ------------------------------------------------------------------ */
/* Suma de las facturas con retención de un periodo                    */
/* ------------------------------------------------------------------ */

export const WithholdingInvoiceSchema = z.object({
  id: z.string().min(1).max(100),
  /** NIF del perceptor (se compara sin espacios y en mayúsculas). Sin NIF se usa el nombre. */
  taxId: z.string().max(20).nullish(),
  name: z.string().max(200).nullish(),
  /** Base imponible en céntimos (sin IVA). */
  baseCents: z.number().int().min(-1e10).max(1e10),
  /** Retención practicada en céntimos, tal como consta en la factura. */
  withheldCents: z.number().int().min(-1e10).max(1e10),
  /** Tipo de retención de la factura (%). */
  rate: z.number().min(0).max(100),
});
export type WithholdingInvoiceInput = z.input<typeof WithholdingInvoiceSchema>;

export interface WithholdingTotals {
  /** Perceptores distintos (por NIF o, sin NIF, por nombre; sin ninguno de los dos, cada factura cuenta como uno). */
  payees: number;
  baseCents: number;
  withheldCents: number;
  ratesSeen: number[];
  /** Euros, para pasarlos a `calculateModelo111FromInvoices` / `calculateModelo115FromInvoices`. */
  baseEur: number;
  withheldEur: number;
}

/** Suma las facturas con retención de un periodo en céntimos enteros (sin errores de coma flotante) y cuenta perceptores. */
export function summarizeWithholdingInvoices(raw: WithholdingInvoiceInput[]): WithholdingTotals {
  const entries = z.array(WithholdingInvoiceSchema).max(100_000).parse(raw);
  const payees = new Set<string>();
  const rates = new Set<number>();
  let baseCents = 0;
  let withheldCents = 0;
  for (const e of entries) {
    baseCents += e.baseCents;
    withheldCents += e.withheldCents;
    rates.add(e.rate);
    const id = (e.taxId ?? "").replace(/\s+/g, "").toUpperCase();
    const name = (e.name ?? "").trim().replace(/\s+/g, " ").toLowerCase();
    payees.add(id ? `nif:${id}` : name ? `nombre:${name}` : `factura:${e.id}`);
  }
  return { payees: payees.size, baseCents, withheldCents, ratesSeen: [...rates].sort((a, b) => a - b), baseEur: baseCents / 100, withheldEur: withheldCents / 100 };
}

/* ------------------------------------------------------------------ */
/* Modelo 111                                                          */
/* ------------------------------------------------------------------ */

export const Modelo111FromInvoicesInputSchema = z
  .object({
    fiscalYear: FiscalYearSchema,
    quarter: QuarterSchema,
    /** Casilla 07: profesionales distintos a los que has pagado con retención. */
    professionalsCount: CountSchema.default(0),
    /** Casilla 08: suma de las bases (sin IVA) de las facturas de profesionales con retención. */
    professionalsPaid: MoneySchema.default(0),
    /** Casilla 09: suma de las retenciones practicadas, tal como constan en las facturas. */
    professionalsWithheld: MoneySchema.default(0),
    /** Tipos de retención que constan en las facturas (para avisar de los poco habituales). */
    ratesSeen: RatesSeenSchema,
    /** Casillas 01 a 03 (nóminas): no salen de facturas; se indican a mano o se dejan a cero. */
    employeesCount: CountSchema.default(0),
    employeesPaid: MoneySchema.default(0),
    employeesWithheld: MoneySchema.default(0),
    previousResult: MoneySchema.default(0),
    /** Facturas del periodo sin fecha de pago: se han agrupado por la fecha de la factura (aviso). */
    invoicesWithoutPaymentDate: CountSchema.default(0),
  })
  .refine((v) => v.professionalsWithheld <= v.professionalsPaid, { path: ["professionalsWithheld"], message: "La retención no puede superar la base" })
  .refine((v) => v.employeesWithheld <= v.employeesPaid, { path: ["employeesWithheld"], message: "La retención no puede superar lo pagado" });
export type Modelo111FromInvoicesInput = z.input<typeof Modelo111FromInvoicesInputSchema>;

export interface Modelo111FromInvoicesResult {
  /** Casillas 01, 02, 03, 07, 08, 09, 28, 29 y 30 (importes en euros; 01 y 07 son recuentos). */
  boxes: Record<string, number>;
  totalWithheld: number;
  amountToPay: number;
  isNegative: boolean;
  dueDate: string;
  annualSummaryDueDate: string;
}

export function calculateModelo111FromInvoices(raw: Modelo111FromInvoicesInput): CalculationResult<Modelo111FromInvoicesResult> {
  const i = Modelo111FromInvoicesInputSchema.parse(raw);
  const p = getParams(i.fiscalYear);
  const t = new Trace();
  const keep = d(100).minus(p.retenciones.ceutaMelillaReduction).div(100);
  const usual = [p.irpf.professionalWithholdingRate, p.irpf.professionalWithholdingNewRate].flatMap((r) => [d(r), d(r).times(keep)]).map((r) => r.toNumber());
  const c02 = cents(i.employeesPaid);
  const c03 = cents(i.employeesWithheld);
  const c08 = cents(i.professionalsPaid);
  const c09 = cents(i.professionalsWithheld);
  const c28 = c03.plus(c09);
  const c29 = cents(i.previousResult);
  const c30 = c28.minus(c29);
  t.add("M111.C07", "Casilla 07 · Perceptores de rendimientos de actividades profesionales", i.professionalsCount, "texto");
  t.add("M111.C08", "Casilla 08 · Importe de las contraprestaciones a profesionales (suma de las bases de tus facturas)", c08);
  t.add("M111.C09", "Casilla 09 · Retenciones sobre actividades profesionales (suma de las retenciones de tus facturas)", c09);
  if (c03.gt(0)) t.add("M111.C03", "Casilla 03 · Retenciones sobre rendimientos del trabajo (nóminas)", c03);
  t.add("M111.C28", "Casilla 28 · Suma de retenciones e ingresos a cuenta", c28);
  if (c29.gt(0)) t.add("M111.C29", "Casilla 29 · Resultado de autoliquidaciones anteriores (complementaria)", c29.neg());
  t.add("M111.C30", "Casilla 30 · Resultado de la autoliquidación (a ingresar)", c30);

  const warnings: string[] = [];
  const odd = [...new Set(i.ratesSeen)].filter((r) => r > 0 && !usual.some((u) => Math.abs(u - r) < 0.005));
  if (odd.length > 0) {
    warnings.push(
      `Hay facturas con retención del ${odd.map((r) => esRate(r)).join(", ")} %, que no es un tipo habitual del art. 95.1 del Reglamento del IRPF (${usual.map((r) => esRate(r)).join(", ")} %). Revísalas antes de presentar.`,
    );
  }
  if (i.professionalsPaid > 0 && i.professionalsCount === 0) warnings.push("Hay facturas de profesionales pero ninguna con NIF o nombre del profesional: indica cuántos son en la casilla 07.");
  if (c08.isZero() && c02.isZero()) warnings.push("No hay pagos sujetos a retención este trimestre: si no has pagado nada a trabajadores ni a profesionales, no tienes que presentar el 111.");
  if (i.invoicesWithoutPaymentDate > 0) warnings.push(WITHOUT_PAYMENT_DATE(i.invoicesWithoutPaymentDate));
  if (c29.gt(0) && c30.lte(0)) warnings.push("Una autoliquidación complementaria solo procede si el resultado es una cantidad a ingresar positiva: revisa el importe de la anterior.");

  return envelope({
    calculation: "modelo_111_facturas",
    input: i,
    params: p,
    regime: "Retenciones e ingresos a cuenta del IRPF — profesionales (facturas registradas)",
    trace: t,
    result: {
      boxes: Object.fromEntries(
        Object.entries({ "01": d(i.employeesCount), "02": c02, "03": c03, "07": d(i.professionalsCount), "08": c08, "09": c09, "28": c28, "29": c29, "30": c30 }).map(([k, v]) => [k, eur(v)]),
      ),
      totalWithheld: eur(c28),
      amountToPay: eur(clampZero(c30)),
      isNegative: c28.isZero() && !(c08.isZero() && c02.isZero()),
      dueDate: quarterDueDate(i.fiscalYear, i.quarter, 20),
      annualSummaryDueDate: annualDueDate("190", i.fiscalYear),
    },
    sources: [
      ...src("AEAT_111"),
      { ...src("RIRPF")[0], reference: "Arts. 75 y 76 (rentas sujetas y obligados a retener) y 95.1 (tipos de las actividades profesionales)" },
      { ...src("LIRPF")[0], reference: "Art. 101.5 (retenciones sobre rendimientos de actividades económicas)" },
      ...src("AEAT_CALENDARIO"),
    ],
    assumptions: [
      "La retención de cada profesional es la que figura en tu factura recibida (la que has practicado): se suma tal cual, no se recalcula.",
      WITHHOLDING_PERIOD_ASSUMPTION,
      "La base de cada factura es el importe sin IVA.",
      "El NIF o el nombre del profesional distingue a los perceptores de la casilla 07: dos facturas del mismo NIF cuentan como un solo perceptor.",
    ],
    limitations: [
      "No calcula la retención de las nóminas (casillas 01 a 03): la practica tu programa de nóminas. Si tienes trabajadores, añade esas casillas a mano.",
      "No aplica las reducciones de Ceuta, Melilla o La Palma: solo avisa si el tipo de una factura no es el habitual.",
      "No sustituye la presentación: es un borrador de cálculo para revisar antes de presentar.",
    ],
    warnings,
  });
}

/* ------------------------------------------------------------------ */
/* Modelo 115                                                          */
/* ------------------------------------------------------------------ */

export const Modelo115FromInvoicesInputSchema = z
  .object({
    fiscalYear: FiscalYearSchema,
    quarter: QuarterSchema,
    /** Casilla 01: arrendadores distintos a los que has pagado con retención. */
    landlords: z.number().int().min(0).max(1000).default(0),
    /** Casilla 02: suma de las bases (sin IVA) de las facturas de alquiler con retención. */
    rentBase: MoneySchema.default(0),
    /** Casilla 03: suma de las retenciones practicadas, tal como constan en las facturas. */
    withheld: MoneySchema.default(0),
    ratesSeen: RatesSeenSchema,
    previousResult: MoneySchema.default(0),
    /** Facturas del periodo sin fecha de pago: se han agrupado por la fecha de la factura (aviso). */
    invoicesWithoutPaymentDate: CountSchema.default(0),
  })
  .refine((v) => v.withheld <= v.rentBase, { path: ["withheld"], message: "La retención no puede superar la base" });
export type Modelo115FromInvoicesInput = z.input<typeof Modelo115FromInvoicesInputSchema>;

export interface Modelo115FromInvoicesResult {
  /** Casillas 01 (recuento), 02, 03, 04 y 05 (euros). */
  boxes: Record<string, number>;
  amountToPay: number;
  dueDate: string;
  annualSummaryDueDate: string;
}

export function calculateModelo115FromInvoices(raw: Modelo115FromInvoicesInput): CalculationResult<Modelo115FromInvoicesResult> {
  const i = Modelo115FromInvoicesInputSchema.parse(raw);
  const p = getParams(i.fiscalYear);
  const R = p.retenciones;
  const t = new Trace();
  const usual = [d(R.rentalRate).toNumber(), d(R.rentalRate).times(d(100).minus(R.ceutaMelillaReduction)).div(100).toNumber()];
  const c02 = cents(i.rentBase);
  const c03 = cents(i.withheld);
  const c04 = cents(i.previousResult);
  const c05 = c03.minus(c04);
  t.add("M115.C01", "Casilla 01 · Número de perceptores (arrendadores)", i.landlords, "texto");
  t.add("M115.C02", "Casilla 02 · Base de las retenciones (suma de las bases de tus facturas de alquiler, sin IVA)", c02);
  t.add("M115.C03", "Casilla 03 · Retenciones (suma de las retenciones de tus facturas)", c03);
  if (c04.gt(0)) t.add("M115.C04", "Casilla 04 · Resultado de autoliquidaciones anteriores (complementaria)", c04.neg());
  t.add("M115.C05", "Casilla 05 · Resultado a ingresar", c05);

  const warnings: string[] = [];
  const odd = [...new Set(i.ratesSeen)].filter((r) => r > 0 && !usual.some((u) => Math.abs(u - r) < 0.005));
  if (odd.length > 0) {
    warnings.push(
      `Hay facturas de alquiler con retención del ${odd.map((r) => esRate(r)).join(", ")} %, que no es el tipo del art. 100 del Reglamento del IRPF (${esRate(usual[0])} %, o ${esRate(usual[1])} % con la reducción de Ceuta, Melilla o La Palma). Revísalas antes de presentar.`,
    );
  }
  if (c02.isZero()) warnings.push("No hay alquileres con retención este trimestre: si no has pagado alquiler de un local con retención, no tienes que presentar el 115.");
  if (i.invoicesWithoutPaymentDate > 0) warnings.push(WITHOUT_PAYMENT_DATE(i.invoicesWithoutPaymentDate));
  if (c04.gt(0) && c05.lte(0)) warnings.push("Una autoliquidación complementaria solo procede si el resultado es una cantidad a ingresar positiva: revisa el importe de la anterior.");

  return envelope({
    calculation: "modelo_115_facturas",
    input: i,
    params: p,
    regime: "Retenciones sobre arrendamientos de inmuebles urbanos (facturas registradas)",
    trace: t,
    result: {
      boxes: Object.fromEntries(Object.entries({ "01": d(i.landlords), "02": c02, "03": c03, "04": c04, "05": c05 }).map(([k, v]) => [k, eur(v)])),
      amountToPay: eur(clampZero(c05)),
      dueDate: quarterDueDate(i.fiscalYear, i.quarter, 20),
      annualSummaryDueDate: annualDueDate("180", i.fiscalYear),
    },
    sources: [
      ...src("AEAT_115", "ORDEN_115_180"),
      { ...src("RIRPF")[0], reference: "Arts. 75.2.a) y 75.3.g) (sujeción y supuestos sin retención), 76 (obligados) y 100 (19 % sin IVA)" },
      ...src("AEAT_CALENDARIO"),
    ],
    assumptions: [
      "La retención de cada factura de alquiler es la que figura en ella (la que has practicado): se suma tal cual, no se recalcula.",
      WITHHOLDING_PERIOD_ASSUMPTION,
      "La base es el importe sin IVA, incluidos los demás conceptos que te repercute el arrendador.",
      "El NIF o el nombre del arrendador distingue a los perceptores de la casilla 01.",
    ],
    limitations: [
      "Solo cubre inmuebles urbanos de arrendadores residentes en España; los no residentes tributan con el modelo 216.",
      "No comprueba los supuestos sin retención del art. 75.3.g): se asume que, si registraste retención, procedía.",
      "No sustituye la presentación: es un borrador de cálculo para revisar antes de presentar.",
    ],
    warnings,
  });
}
