import { z } from "zod";
import { parseEsNumber } from "@/lib/es-number";

/** Importe en euros escrito en formato español (con coma), con a lo sumo dos decimales. */
export const moneyField = z
  .string({ error: "Indica un importe." })
  .transform((v, ctx) => {
    const n = parseEsNumber(v);
    if (n === null || Math.abs(n * 100 - Math.round(n * 100)) > 1e-6) {
      ctx.addIssue({ code: "custom", message: "Escribe un importe válido, por ejemplo 1.234,56." });
      return z.NEVER;
    }
    return n;
  })
  .pipe(z.number().min(-10_000_000, "Importe demasiado bajo.").max(10_000_000, "Importe demasiado alto."));

const emptyToNull = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => v || null);

/**
 * Entrada del formulario de una factura (alta y edición). Las reglas que cruzan campos (retención de un gasto → modelo
 * 111 o 115, porcentaje del uso mixto, vencimiento posterior a la emisión) se validan aquí y no en la base de datos, para
 * poder explicarlas junto al campo.
 */
export const InvoiceInput = z
  .object({
    direction: z.enum(["issued", "received"]),
    issue_date: z.iso.date({ error: "Indica la fecha de la factura." }),
    series: emptyToNull(20),
    number: emptyToNull(60),
    counterparty_name: emptyToNull(200),
    counterparty_tax_id: z
      .string()
      .trim()
      .toUpperCase()
      .max(20)
      .optional()
      .transform((v) => v || null),
    concept: emptyToNull(500),
    base: moneyField,
    vat_rate: z.coerce.number().refine((v) => [0, 4, 10, 21].includes(v), "Tipo de IVA no válido"),
    withholding_rate: z.coerce.number().refine((v) => [0, 7, 15, 19].includes(v), "Retención no válida"),
    withholding_kind: z.enum(["profesional", "alquiler"]).optional(),
    category: emptyToNull(60),
    deductibility: z.enum(["pending_review", "deductible", "partial", "not_deductible", "not_applicable"]).default("pending_review"),
    deductible_share: z.coerce
      .number()
      .min(0.01, "Entre 0,01 y 99,99 %.")
      .max(99.99, "Entre 0,01 y 99,99 %.")
      .refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, "Como mucho dos decimales.")
      .optional(),
    payment_status: z.enum(["unknown", "pending", "paid"]).default("unknown"),
    /** Fecha de pago (gasto) o de cobro (ingreso). En un gasto con retención decide el trimestre del 111 o 115. */
    payment_date: z.iso.date({ error: "Fecha de pago no válida." }).optional(),
    /** % de IVA deducible si es distinto del % del IRPF (p. ej. vehículo de uso mixto: IRPF 0 %, IVA 50 %). */
    deductible_share_iva: z.coerce.number().min(0, "Entre 0 y 100 %.").max(100, "Entre 0 y 100 %.").refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, "Como mucho dos decimales.").optional(),
    due_date: z.iso.date({ error: "Fecha de vencimiento no válida." }).optional(),
  })
  .superRefine((v, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message });
    if (v.direction === "received" && v.deductibility === "partial" && v.deductible_share === undefined) issue("deductible_share", "Indica qué porcentaje del gasto corresponde a la actividad.");
    if (v.direction === "received" && v.withholding_rate > 0) {
      if (!v.withholding_kind) issue("withholding_kind", "Indica a qué modelo va la retención: 111 (profesionales) o 115 (alquiler).");
      else if (v.withholding_kind === "alquiler" && v.withholding_rate !== 19) issue("withholding_rate", "La retención de un alquiler de local es del 19 %.");
      else if (v.withholding_kind === "profesional" && v.withholding_rate === 19) issue("withholding_rate", "La retención de un profesional es del 15 % (o del 7 % al inicio de su actividad).");
    }
    if (v.due_date && v.due_date < v.issue_date) issue("due_date", "El vencimiento no puede ser anterior a la fecha de la factura.");
    if (v.direction === "received" && v.payment_status === "pending" && v.payment_date) issue("payment_date", "Un gasto pendiente de pago no puede tener fecha de pago: déjala vacía o márcalo como pagado.");
  });
export type InvoiceInputValues = z.output<typeof InvoiceInput>;

/** Errores de zod → un mensaje por campo (el primero). */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const i of error.issues) {
    const k = String(i.path[0] ?? "form");
    if (!(k in out)) out[k] = i.message;
  }
  return out;
}
