/**
 * Emisión de facturas con VERI*FACTU desde la aplicación (/app/facturas/emitir/): validación de la entrada y textos de error.
 * Puro y sin dependencias de servidor (lo usan la acción, la vista previa y las pruebas). Las reglas copian las del núcleo
 * (src/lib/verifactu) y las de issue_invoice (migración 20261203000300) para explicarlas junto al campo; la base de datos y el
 * núcleo las vuelven a comprobar.
 *
 * Los textos de error dicen SOLO el motivo. Lo que ha pasado con la factura (no se ha creado, se ha anulado, queda pendiente de
 * registro) lo añade quien llama con `outcomeSentence`, según lo que de verdad ha ocurrido.
 */
import { z } from "zod";
import { parseEsNumber } from "@/lib/es-number";
import { moneyField } from "@/lib/invoice-input";
import { LINE_MAX_CENTS, VAT_RATES, WITHHOLDING_RATES, toCents } from "@/lib/invoice-row";
import { checkSpanishTaxId } from "@/lib/tax-id";

/** Fecha mínima de expedición que admite la AEAT (núcleo: MIN_ISSUE_DATE). */
export const ISSUE_MIN_DATE = "2024-10-28";
/** Líneas que admite la descripción (cabe entera en el PDF; ver src/lib/invoice-pdf.ts). */
export const CONCEPT_MAX_LINES = 8;

/** Cómo se califica una factura al 0 %: exenta por el art. 20 LIVA (E1) o no sujeta por los arts. 7 y 14 (N1). */
export const ZERO_RATE_OPTIONS = [
  { value: "E1", label: "Exenta (artículo 20 de la Ley del IVA: sanidad, enseñanza, seguros…)" },
  { value: "N1", label: "No sujeta (artículos 7 y 14 de la Ley del IVA)" },
] as const;
export type ZeroRateChoice = (typeof ZERO_RATE_OPTIONS)[number]["value"];

/** Texto de una línea: espacios y saltos seguidos se quedan en un espacio (nombres y domicilios no llevan saltos de línea). */
const oneLine = (max: number, required: string, tooLong: string) =>
  z
    .string({ error: required })
    .transform((v) => v.replace(/\s+/g, " ").trim())
    .pipe(z.string().min(1, required).max(max, tooLong));

/** Serie de la factura: opcional; sin «-» (el separador de serie y número) y solo ASCII imprimible sin " ' < > =. */
const seriesField = z
  .string()
  .trim()
  .max(20, "La serie admite como mucho 20 caracteres.")
  .refine((v) => !v.includes("-"), "La serie no puede llevar guiones («-»): el guion separa la serie del número.")
  .refine((v) => /^[\x20-\x7E]*$/.test(v) && !/["'<>=]/.test(v), "Usa solo letras sin tilde, números y signos sencillos (sin comillas, «<», «>» ni «=»).")
  .optional()
  .transform((v) => v || null);

const quantityField = z
  .string({ error: "Indica la cantidad." })
  .transform((v, ctx) => {
    const n = parseEsNumber(v);
    if (n === null || n <= 0 || n > 999_999 || Math.abs(n * 1000 - Math.round(n * 1000)) > 1e-6) {
      ctx.addIssue({ code: "custom", message: "Escribe una cantidad mayor que cero, con tres decimales como mucho (por ejemplo 1 o 2,5)." });
      return z.NEVER;
    }
    return n;
  });

export function makeIssueInvoiceInput(today: string) {
  return z
    .object({
      request_id: z.uuid({ error: "Vuelve a cargar la página e inténtalo de nuevo." }),
      series: seriesField,
      issue_date: z.iso
        .date({ error: "Indica la fecha de la factura." })
        .refine((v) => v >= ISSUE_MIN_DATE, "La AEAT no admite facturas VERI*FACTU anteriores al 28/10/2024.")
        .refine((v) => v <= today, "La fecha de expedición no puede ser posterior a hoy."),
      operation_date: z.iso.date({ error: "Fecha de la operación no válida." }).refine((v) => v <= today, "La fecha de la operación no puede ser posterior a hoy.").optional(),
      issuer_address: oneLine(200, "Indica tu domicilio fiscal: sale en cada factura.", "El domicilio admite como mucho 200 caracteres."),
      counterparty_name: oneLine(120, "Indica el nombre o la razón social del cliente.", "El nombre admite como mucho 120 caracteres."),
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
      counterparty_address: oneLine(200, "Indica el domicilio del cliente: tiene que constar en la factura.", "El domicilio admite como mucho 200 caracteres."),
      concept: z
        .string({ error: "Describe la operación (qué has vendido o qué servicio has prestado)." })
        .transform((v) => v.replace(/\r\n?/g, "\n").replace(/[ \t]+/g, " ").replace(/\n{2,}/g, "\n").trim())
        .pipe(
          z
            .string()
            .min(1, "Describe la operación (qué has vendido o qué servicio has prestado).")
            .max(500, "La descripción admite como mucho 500 caracteres.")
            .refine((v) => v.split("\n").length <= CONCEPT_MAX_LINES, `La descripción admite como mucho ${CONCEPT_MAX_LINES} líneas.`),
        ),
      quantity: quantityField,
      unit_price: moneyField.pipe(z.number().positive("El precio unitario debe ser mayor que cero (las rectificativas aún no se pueden emitir aquí).")),
      vat_rate: z.coerce.number().refine((v) => (VAT_RATES as readonly number[]).includes(v), "Tipo de IVA no válido."),
      zero_rate: z.enum(["E1", "N1"]).optional(),
      withholding_rate: z.coerce.number().refine((v) => (WITHHOLDING_RATES as readonly number[]).includes(v), "Retención no válida."),
      payment_status: z.enum(["unknown", "pending", "paid"]).default("pending"),
      due_date: z.iso.date({ error: "Fecha de vencimiento no válida." }).optional(),
    })
    .superRefine((v, ctx) => {
      if (v.vat_rate === 0 && !v.zero_rate) ctx.addIssue({ code: "custom", path: ["zero_rate"], message: "Con IVA 0 % indica si la operación está exenta o no sujeta: tiene que constar en la factura." });
      if (v.due_date && v.due_date < v.issue_date) ctx.addIssue({ code: "custom", path: ["due_date"], message: "El vencimiento no puede ser anterior a la fecha de la factura." });
      if (v.quantity * toCents(v.unit_price) > LINE_MAX_CENTS) ctx.addIssue({ code: "custom", path: ["unit_price"], message: "Importe demasiado alto." });
    });
}
export type IssueInvoiceValues = z.output<ReturnType<typeof makeIssueInvoiceInput>>;

/** Número que se guarda en la factura: año y correlativo de la serie («2026-0007»; lo asigna issue_invoice en SQL igual). */
export function formatInvoiceNumber(year: number, n: number): string {
  return `${year}-${String(n).padStart(4, "0")}`;
}

export type IssueState = { ok: boolean; message?: string; errors?: Record<string, string>; code?: string; invoiceId?: string };

/** Enlace a la pantalla del certificado (lo construye la otra unidad de la fase 2). */
export const CERTIFICATE_SETTINGS_PATH = "/app/ajustes/verifactu/";

/**
 * Errores DEFINITIVOS del registro tras crear la factura: reintentar no los arregla (el dato ya está en la factura confirmada),
 * así que la factura se anula. Los demás (cadena ocupada, reloj, almacén, configuración, certificado, perfil, fallo de red) dejan
 * la factura PENDIENTE DE REGISTRO, con «Reintentar» en su ficha.
 */
export function isDefinitiveRegistrationError(code: string): boolean {
  return (
    code.startsWith("invalid_record:") ||
    ["number_not_unique", "issuer_taken", "rectifying_unsupported", "recipient_missing", "description_missing", "zero_rate_treatment_required", "not_issued", "number_missing"].includes(code)
  );
}

/** Qué ha pasado con la factura, para añadir al motivo. */
export function outcomeSentence(outcome: "not_created" | "voided" | "pending", number?: string): string {
  if (outcome === "not_created") return "No se ha creado ninguna factura.";
  if (outcome === "voided") return `La factura ${number} no se ha registrado y se ha anulado: su número queda sin usar.`;
  return `La factura ${number} está creada pero todavía no está registrada en VERI*FACTU: queda pendiente de registro y puedes reintentarlo desde su ficha.`;
}

/**
 * Motivo de un error de emisión o anulación (códigos de registerIssuedInvoice / voidRegisteredInvoice, de issue_invoice y de la
 * acción) → texto para el usuario. Nunca muestra el código en bruto: lo desconocido cae en un mensaje genérico.
 */
export function verifactuErrorMessage(code: string, field?: string, context: "issue" | "void" = "issue"): string {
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
      return "El número asignado ya está en otra factura emitida de esta serie y año.";
    case "invalid_series":
      return "La serie no puede llevar guiones («-»): el guion separa la serie del número.";
    case "period_filed":
      return context === "void"
        ? "El trimestre de esta factura ya está presentado: no se puede anular. Para corregirla habrá que emitir una factura rectificativa; habla con tu asesor."
        : "El trimestre de esa fecha ya está presentado (303, 130, 111 o 115): no se puede emitir una factura con esa fecha.";
    case "cash_basis_unsupported":
      return "Tu perfil indica que aplicas el régimen especial del criterio de caja: la factura tiene que llevar esa mención y la emisión desde aquí todavía no la incluye. Si no lo aplicas, cámbialo en Ajustes.";
    case "sif_not_configured":
      return "La emisión con VERI*FACTU todavía no está activada en este servicio.";
    case "issuer_tax_id_missing":
      return "Falta tu NIF en el perfil: sale en cada factura y en su registro.";
    case "issuer_name_missing":
      return "Falta tu nombre o razón social en Ajustes: sale en cada factura y en su registro.";
    case "issuer_address_missing":
      return "Indica tu domicilio fiscal: sale en cada factura.";
    case "invalid_issue_date":
      return "La fecha de expedición tiene que estar entre el 28/10/2024 y hoy.";
    case "invalid_operation_date":
      return "La fecha de la operación no puede ser posterior a hoy.";
    case "amounts_mismatch":
      return "Los importes no cuadran con la cantidad y el precio. Revísalos.";
    case "invalid_invoice":
      return "Faltan datos del cliente o de la operación. Revisa la factura.";
    case "recipient_missing":
      return "Faltan el nombre y el NIF del cliente.";
    case "description_missing":
      return "Falta la descripción de la operación.";
    case "zero_rate_treatment_required":
      return "Con IVA 0 % hay que indicar si la operación está exenta o no sujeta.";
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
    case "unavailable":
      return "No se ha podido registrar ahora mismo.";
    case "mfa_required":
      return "Verifica tu segundo factor para emitir o anular facturas.";
  }
  if (code.startsWith("invalid_record:")) {
    const sub = code.slice("invalid_record:".length);
    if (sub === "invalid_series") return verifactuErrorMessage("invalid_series");
    if (sub === "invalid_nif") return field?.startsWith("Destinatarios") ? "El NIF del cliente no es válido." : "Tu NIF (el del perfil) no es válido.";
    if (sub === "date_in_future") return field === "FechaOperacion" ? "La fecha de la operación no puede ser posterior a hoy." : "La fecha de expedición no puede ser posterior a hoy.";
    if (sub === "date_before_verifactu") return "La AEAT no admite facturas VERI*FACTU anteriores al 28/10/2024.";
    if (sub === "text_too_long") return "Algún texto es demasiado largo para la AEAT (nombre: 120 caracteres; descripción: 500).";
    if (sub === "invalid_num_serie") return "La serie tiene caracteres que la AEAT no admite.";
    return "Algún dato no cumple las reglas de la AEAT.";
  }
  return "No se ha podido completar la operación.";
}

/** Código conocido dentro del mensaje de un error de issue_invoice; null si no es ninguno. */
export function issueRpcCode(message: string | undefined): string | null {
  const m = message ?? "";
  for (const c of ["mfa_required", "issuer_tax_id_missing", "issuer_name_missing", "cash_basis_unsupported", "issuer_address_missing", "issuer_unverified", "invalid_issue_date", "invalid_operation_date", "period_filed", "invalid_series", "invalid_invoice", "amounts_mismatch", "zero_rate_treatment_required", "number_not_unique"]) {
    if (m.includes(c)) return c;
  }
  return null;
}

/** Estado de remisión de un registro → etiqueta y tono para la ficha. */
export const REMISSION_LABEL: Record<string, { label: string; tone: "info" | "warn" | "error" | "success"; help: string }> = {
  pending: { label: "Pendiente de envío", tone: "info", help: "El registro está guardado y encadenado; se enviará a la AEAT en el próximo envío." },
  sent: { label: "Enviado, sin respuesta", tone: "info", help: "Se ha enviado a la AEAT y esperamos su respuesta." },
  accepted: { label: "Aceptado por la AEAT", tone: "success", help: "La AEAT ha aceptado el registro." },
  accepted_with_errors: { label: "Aceptado con errores", tone: "warn", help: "La AEAT lo ha aceptado, pero señala algún error que conviene corregir." },
  rejected: { label: "Rechazado por la AEAT", tone: "error", help: "La AEAT no lo ha aceptado. Revisa el motivo y, si no sabes cómo corregirlo, escríbenos." },
};
