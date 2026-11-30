/**
 * IVA de un importe y factura con IVA y retención de IRPF. Cálculos de una sola operación
 * (no autoliquidaciones): los tipos salen de los parámetros del ejercicio, nunca del texto.
 */
import { z } from "zod";
import { Trace, envelope } from "../core";
import { type Dec, cents, d, esAmount, eur, pct } from "../money";
import { getParams } from "../params";
import type { TaxParameters } from "../params";
import { FiscalYearSchema, MoneySchema } from "../schemas";
import { src } from "../sources";
import type { CalculationResult } from "../types";

const VatRateSchema = z.union([z.literal(21), z.literal(10), z.literal(4)]).describe("Tipo de IVA: 21 (general), 10 (reducido) o 4 (superreducido)");

/** Comprueba que el tipo pedido es uno de los vigentes en el ejercicio (arts. 90 y 91 LIVA). */
function assertVatRate(p: TaxParameters, rate: number, allowZero = false) {
  const valid = [p.iva.general, p.iva.reduced, p.iva.superReduced, ...(allowZero ? [0] : [])];
  if (!valid.includes(rate)) {
    throw new z.ZodError([{ code: "custom", path: ["vatRate"], message: `Tipo de IVA no vigente en ${p.year}: ${rate} %`, input: rate }]);
  }
}

/* ------------------------------------------------------------------ */
/* Calculadora de IVA: sumar o quitar el IVA a un importe              */
/* ------------------------------------------------------------------ */

export const VatInputSchema = z.object({
  fiscalYear: FiscalYearSchema,
  /** Importe de partida: base imponible (mode = add) o total con IVA incluido (mode = remove). */
  amount: MoneySchema.describe("Importe en euros: sin IVA si mode=add, con IVA incluido si mode=remove"),
  rate: VatRateSchema.default(21),
  mode: z.enum(["add", "remove"]).default("add").describe("add: sumar el IVA a una base; remove: quitar el IVA a un total"),
});
export type VatInput = z.input<typeof VatInputSchema>;

export interface VatResult {
  mode: "add" | "remove";
  rate: number;
  base: number;
  vatAmount: number;
  total: number;
}

export function calculateVat(raw: VatInput): CalculationResult<VatResult> {
  const i = VatInputSchema.parse(raw);
  const p = getParams(i.fiscalYear);
  assertVatRate(p, i.rate);
  const t = new Trace();
  const r = pct(i.rate);
  const warnings: string[] = [];
  let base: Dec;
  let vat: Dec;
  let total: Dec;
  if (i.mode === "add") {
    base = cents(i.amount);
    vat = cents(base.times(r));
    total = base.plus(vat);
    t.add("IVA.BASE", "Base imponible (importe sin IVA)", base);
    t.add("IVA.CUOTA", `IVA al ${i.rate} %`, vat, "EUR", `Base × ${i.rate} / 100`);
    t.add("IVA.TOTAL", "Total con IVA", total);
  } else {
    total = cents(i.amount);
    base = cents(total.div(r.plus(1)));
    // La cuota es siempre base × tipo redondeada (como la calcularía la factura), no la diferencia.
    vat = cents(base.times(r));
    t.add("IVA.TOTAL", "Total con IVA incluido", total);
    t.add("IVA.BASE", "Base imponible (importe sin IVA)", base, "EUR", `Total ÷ ${d(1).plus(r).toString().replace(".", ",")}`);
    t.add("IVA.CUOTA", `IVA al ${i.rate} % de esa base`, vat, "EUR", `Base × ${i.rate} / 100`);
    if (!base.plus(vat).eq(total)) {
      warnings.push(
        `Por el redondeo a céntimos, ningún precio sin IVA da exactamente ${esAmount(total)} €: una factura con ${esAmount(base)} € de base y ${esAmount(vat)} € de IVA suma ${esAmount(base.plus(vat))} €.`,
      );
    }
  }
  return envelope({
    calculation: "vat_amount",
    input: i,
    params: p,
    regime: "IVA régimen general",
    trace: t,
    result: { mode: i.mode, rate: i.rate, base: eur(base), vatAmount: eur(vat), total: eur(total) },
    sources: [{ ...src("LIVA")[0], reference: "Arts. 90 y 91 (tipos impositivos)" }],
    assumptions: [
      i.mode === "add" ? "El importe indicado es la base imponible, sin IVA." : "El importe indicado lleva el IVA incluido.",
      "Redondeo a céntimos de la cuota (half-up), como en una factura.",
    ],
    limitations: [
      "Solo los tipos de IVA de la península y Baleares. Canarias (IGIC), Ceuta y Melilla (IPSI) tienen impuestos propios.",
      "No incluye el recargo de equivalencia ni operaciones exentas, intracomunitarias o con inversión del sujeto pasivo.",
    ],
    warnings,
  });
}

/* ------------------------------------------------------------------ */
/* Factura con IVA y retención de IRPF                                 */
/* ------------------------------------------------------------------ */

export const InvoiceInputSchema = z.object({
  fiscalYear: FiscalYearSchema,
  amount: MoneySchema.describe("Importe en euros: base imponible (amountType=base) o líquido que quieres cobrar (amountType=net)"),
  amountType: z.enum(["base", "net"]).default("base").describe("base: el importe es la base imponible; net: es lo que quieres cobrar tras IVA y retención"),
  vatRate: z.union([z.literal(21), z.literal(10), z.literal(4), z.literal(0)]).default(21).describe("Tipo de IVA (0 si la operación está exenta)"),
  withholding: z
    .enum(["none", "professional", "professional_new"])
    .default("none")
    .describe("Retención de IRPF: none (sin retención), professional (tipo general de actividades profesionales) o professional_new (tipo reducido de inicio de actividad)"),
});
export type InvoiceInput = z.input<typeof InvoiceInputSchema>;

export interface InvoiceResult {
  base: number;
  vatRate: number;
  vatAmount: number;
  withholdingRate: number;
  withholdingAmount: number;
  invoiceTotal: number;
  amountToReceive: number;
}

export function calculateInvoice(raw: InvoiceInput): CalculationResult<InvoiceResult> {
  const i = InvoiceInputSchema.parse(raw);
  const p = getParams(i.fiscalYear);
  assertVatRate(p, i.vatRate, true);
  const whRate =
    i.withholding === "professional" ? p.irpf.professionalWithholdingRate : i.withholding === "professional_new" ? p.irpf.professionalWithholdingNewRate : 0;
  const t = new Trace();
  const v = pct(i.vatRate);
  const w = pct(whRate);
  const warnings: string[] = [];

  const lines = (b: Dec) => {
    const vat = cents(b.times(v));
    const wh = cents(b.times(w));
    const total = b.plus(vat);
    return { vat, wh, total, toReceive: total.minus(wh) };
  };

  let base: Dec;
  if (i.amountType === "base") {
    base = cents(i.amount);
  } else {
    // Líquido = base × (1 + IVA − retención) → base = líquido / (1 + IVA − retención). Como cada
    // cuota se redondea por separado, se prueba también la base ±0,01 € y se elige la que cuadra.
    const target = cents(i.amount);
    const approx = cents(target.div(d(1).plus(v).minus(w)));
    base = [approx, approx.minus("0.01"), approx.plus("0.01")].find((b) => b.gte(0) && lines(b).toReceive.eq(target)) ?? approx;
    t.add("FACTURA.LIQUIDO_OBJETIVO", "Importe que quieres cobrar", target);
  }
  const { vat, wh, total, toReceive } = lines(base);

  t.add("FACTURA.BASE", "Base imponible", base);
  t.add("FACTURA.IVA", `IVA al ${i.vatRate} %`, vat, "EUR", "Se suma a la base y lo ingresas en el modelo 303");
  t.add("FACTURA.TOTAL", "Total de la factura (base + IVA)", total);
  if (whRate > 0) t.add("FACTURA.RETENCION", `Retención de IRPF al ${whRate} %`, wh.neg(), "EUR", "Se calcula sobre la base; la ingresa tu cliente a cuenta de tu renta");
  t.add("FACTURA.A_COBRAR", "Líquido a cobrar", toReceive);

  if (i.amountType === "net" && !toReceive.eq(cents(i.amount))) {
    warnings.push(`Por el redondeo a céntimos, el líquido exacto es ${esAmount(toReceive)} € en lugar de ${esAmount(i.amount)} €.`);
  }
  if (i.vatRate === 0) warnings.push("Con IVA al 0 % la factura debe indicar el artículo de la Ley del IVA que justifica la exención.");

  return envelope({
    calculation: "invoice",
    input: i,
    params: p,
    regime: "Factura de autónomo (IVA régimen general)",
    trace: t,
    result: {
      base: eur(base),
      vatRate: i.vatRate,
      vatAmount: eur(vat),
      withholdingRate: whRate,
      withholdingAmount: eur(wh),
      invoiceTotal: eur(total),
      amountToReceive: eur(toReceive),
    },
    sources: [
      { ...src("LIVA")[0], reference: "Arts. 78, 90 y 91 (base imponible y tipos)" },
      { ...src("LIRPF")[0], reference: "Art. 101.5.a) (retención sobre rendimientos de actividades profesionales)" },
      { ...src("RIRPF")[0], reference: "Art. 95.1 (tipo general y tipo reducido de inicio de actividades profesionales)" },
    ],
    assumptions: [
      whRate > 0
        ? `Retención de IRPF del ${whRate} % sobre la base imponible (actividades profesionales${i.withholding === "professional_new" ? ", tipo reducido de inicio de actividad" : ""}).`
        : "Sin retención de IRPF: cliente particular, actividad empresarial o cliente que no está obligado a retener.",
      "Redondeo a céntimos de cada cuota (half-up), como en una factura.",
    ],
    limitations: [
      "Solo aplica retención a actividades profesionales con clientes empresarios o profesionales. No cubre el 1 % de módulos, el 19 % de alquileres ni rendimientos de cursos o conferencias.",
      "No incluye recargo de equivalencia, operaciones intracomunitarias ni inversión del sujeto pasivo.",
      "El tipo reducido se aplica «en el período impositivo de inicio de actividades y en los dos siguientes, siempre y cuando no hubieran ejercido actividad profesional alguna en el año anterior» a la fecha de inicio, y hay que comunicárselo al pagador, que conserva la comunicación firmada (art. 95.1 RIRPF).",
    ],
    warnings,
  });
}
