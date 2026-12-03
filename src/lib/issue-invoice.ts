/**
 * Emisión de facturas con VERI*FACTU desde la aplicación (/app/facturas/emitir/): validación de la entrada y textos de error.
 * Puro y sin dependencias de servidor (lo usan la acción, la vista previa y las pruebas). Las reglas copian las del núcleo
 * (src/lib/verifactu) para explicarlas junto al campo ANTES de reservar un número; el núcleo y la base de datos las vuelven a
 * comprobar al registrar.
 */
import { z } from "zod";
import { moneyField } from "@/lib/invoice-input";
import { VAT_RATES, WITHHOLDING_RATES } from "@/lib/invoice-row";
import { checkSpanishTaxId } from "@/lib/tax-id";

/** Fecha mínima de expedición que admite la AEAT (núcleo: MIN_ISSUE_DATE). */
export const ISSUE_MIN_DATE = "2024-10-28";

/** Cómo se califica una factura al 0 %: exenta por el art. 20 LIVA (E1) o no sujeta por los arts. 7 y 14 (N1). */
export const ZERO_RATE_OPTIONS = [
  { value: "E1", label: "Exenta (artículo 20 de la Ley del IVA: sanidad, enseñanza, seguros…)" },
  { value: "N1", label: "No sujeta (artículos 7 y 14 de la Ley del IVA)" },
] as const;
export type ZeroRateChoice = (typeof ZERO_RATE_OPTIONS)[number]["value"];

const text = (max: number, required: string, tooLong: string) => z.string({ error: required }).trim().min(1, required).max(max, tooLong);

/** Serie de la factura: opcional; sin «-» (el separador de serie y número) y solo ASCII imprimible sin " ' < > =. */
const seriesField = z
  .string()
  .trim()
  .max(20, "La serie admite como mucho 20 caracteres.")
  .refine((v) => !v.includes("-"), "La serie no puede llevar guiones («-»): el guion separa la serie del número.")
  .refine((v) => /^[\x20-\x7E]*$/.test(v) && !/["'<>=]/.test(v), "Usa solo letras sin tilde, números y signos sencillos (sin comillas, «<», «>» ni «=»).")
  .optional()
  .transform((v) => v || null);

export function makeIssueInvoiceInput(today: string) {
  return z
    .object({
      series: seriesField,
      issue_date: z.iso
        .date({ error: "Indica la fecha de la factura." })
        .refine((v) => v >= ISSUE_MIN_DATE, "La AEAT no admite facturas VERI*FACTU anteriores al 28/10/2024.")
        .refine((v) => v <= today, "La fecha de expedición no puede ser posterior a hoy."),
      counterparty_name: text(120, "Indica el nombre o la razón social del cliente.", "El nombre admite como mucho 120 caracteres."),
      counterparty_tax_id: z
        .string({ error: "Indica el NIF del cliente." })
        .trim()
        .min(1, "Indica el NIF del cliente.")
        .transform((v, ctx) => {
          const c = checkSpanishTaxId(v);
          if (!c.valid || c.normalized.length !== 9) {
            ctx.addIssue({ code: "custom", message: "El NIF del cliente no es válido. Revisa la letra o el dígito de control (solo NIF españoles)." });
            return z.NEVER;
          }
          return c.normalized;
        }),
      concept: text(500, "Describe la operación (qué has vendido o qué servicio has prestado).", "La descripción admite como mucho 500 caracteres."),
      base: moneyField.pipe(z.number().positive("La base imponible debe ser mayor que cero (las rectificativas aún no se pueden emitir aquí).")),
      vat_rate: z.coerce.number().refine((v) => (VAT_RATES as readonly number[]).includes(v), "Tipo de IVA no válido."),
      zero_rate: z.enum(["E1", "N1"]).optional(),
      withholding_rate: z.coerce.number().refine((v) => (WITHHOLDING_RATES as readonly number[]).includes(v), "Retención no válida."),
      payment_status: z.enum(["unknown", "pending", "paid"]).default("pending"),
      due_date: z.iso.date({ error: "Fecha de vencimiento no válida." }).optional(),
    })
    .superRefine((v, ctx) => {
      if (v.vat_rate === 0 && !v.zero_rate) ctx.addIssue({ code: "custom", path: ["zero_rate"], message: "Con IVA 0 % indica si la operación está exenta o no sujeta: tiene que constar en la factura." });
      if (v.due_date && v.due_date < v.issue_date) ctx.addIssue({ code: "custom", path: ["due_date"], message: "El vencimiento no puede ser anterior a la fecha de la factura." });
    });
}
export type IssueInvoiceValues = z.output<ReturnType<typeof makeIssueInvoiceInput>>;

/** Número que se guarda en la factura: año y correlativo de la serie («2026-0007»). Con la serie: «A-2026-0007». */
export function formatInvoiceNumber(year: number, n: number): string {
  return `${year}-${String(n).padStart(4, "0")}`;
}

export type IssueState = { ok: boolean; message?: string; errors?: Record<string, string>; code?: string; invoiceId?: string };

/** Enlace a la pantalla del certificado (lo construye la otra unidad de la fase 2). */
export const CERTIFICATE_SETTINGS_PATH = "/app/ajustes/verifactu/";

/**
 * Error de emisión o anulación (códigos de registerIssuedInvoice / voidRegisteredInvoice y de la acción) → texto para el usuario.
 * Nunca muestra el código en bruto: lo desconocido cae en un mensaje genérico.
 */
export function verifactuErrorMessage(code: string, field?: string): string {
  switch (code) {
    case "issuer_unverified":
      return "Sube tu certificado en Ajustes → Certificado y VeriFactu. Sin él no podemos registrar facturas a tu nombre.";
    case "certificate_expired":
      return "Tu certificado electrónico ha caducado. Sube uno vigente en Ajustes → Certificado y VeriFactu.";
    case "certificate_mismatch":
      return "El NIF de tu certificado no coincide con el de tu perfil. Revísalo en Ajustes → Certificado y VeriFactu.";
    case "issuer_taken":
      return "Ese NIF ya emite facturas desde otra cuenta. Si es tuyo, escríbenos para revisarlo.";
    case "number_not_unique":
      return "El número reservado ya estaba en otra factura emitida de esta serie y año (por ejemplo, una que registraste a mano). La factura no se ha registrado y queda anulada; vuelve a emitirla y se usará el número siguiente.";
    case "invalid_series":
      return "La serie no puede llevar guiones («-»): el guion separa la serie del número.";
    case "period_filed":
      return "El trimestre de esta factura ya está presentado: no se puede anular. Para corregirla habrá que emitir una factura rectificativa; habla con tu asesor.";
    case "sif_not_configured":
      return "La emisión con VERI*FACTU todavía no está activada en este servicio. No se ha registrado nada; inténtalo más adelante.";
    case "issuer_tax_id_missing":
      return "Falta tu NIF en Ajustes → Perfil: sale en cada factura y en su registro.";
    case "issuer_name_missing":
      return "Falta tu nombre o razón social en Ajustes → Perfil: sale en cada factura y en su registro.";
    case "recipient_missing":
      return "Indica el nombre y el NIF del cliente.";
    case "description_missing":
      return "Describe la operación.";
    case "zero_rate_treatment_required":
      return "Con IVA 0 % indica si la operación está exenta o no sujeta.";
    case "not_registered":
      return "Esta factura no tiene registro VERI*FACTU: anúlala desde «Anular este movimiento».";
    case "invoice_not_found":
      return "No encontramos esa factura.";
    case "not_confirmed":
      return "Esa factura ya está anulada.";
    case "plan_limit":
      return "Has llegado al límite de operaciones de tu plan este mes.";
    case "chain_busy":
    case "clock_behind":
    case "store_rejected":
    case "number_reservation_failed":
      return "No se ha podido registrar ahora mismo. No se ha emitido nada con validez; inténtalo de nuevo en unos segundos.";
    case "mfa_required":
      return "Verifica tu segundo factor para emitir o anular facturas.";
  }
  if (code.startsWith("invalid_record:")) {
    const sub = code.slice("invalid_record:".length);
    if (sub === "invalid_series") return verifactuErrorMessage("invalid_series");
    if (sub === "invalid_nif") return field?.startsWith("Destinatarios") ? "El NIF del cliente no es válido." : "Tu NIF (el del perfil) no es válido: revísalo en Ajustes → Perfil.";
    if (sub === "date_in_future") return "La fecha de expedición no puede ser posterior a hoy.";
    if (sub === "date_before_verifactu") return "La AEAT no admite facturas VERI*FACTU anteriores al 28/10/2024.";
    if (sub === "text_too_long") return "Algún texto es demasiado largo para la AEAT (nombre: 120 caracteres; descripción: 500).";
    if (sub === "invalid_num_serie") return "La serie tiene caracteres que la AEAT no admite.";
    return "Algún dato no cumple las reglas de la AEAT. Revisa la factura.";
  }
  return "No se ha podido completar la operación. Inténtalo de nuevo.";
}

/** Estado de remisión de un registro → etiqueta y tono para la ficha. */
export const REMISSION_LABEL: Record<string, { label: string; tone: "info" | "warn" | "error" | "success"; help: string }> = {
  pending: { label: "Pendiente de envío", tone: "info", help: "El registro está guardado y encadenado; se enviará a la AEAT en el próximo envío." },
  sent: { label: "Enviado, sin respuesta", tone: "info", help: "Se ha enviado a la AEAT y esperamos su respuesta." },
  accepted: { label: "Aceptado por la AEAT", tone: "success", help: "La AEAT ha aceptado el registro." },
  accepted_with_errors: { label: "Aceptado con errores", tone: "warn", help: "La AEAT lo ha aceptado, pero señala algún error que conviene corregir." },
  rejected: { label: "Rechazado por la AEAT", tone: "error", help: "La AEAT no lo ha aceptado. Revisa el motivo y, si no sabes cómo corregirlo, escríbenos." },
};
