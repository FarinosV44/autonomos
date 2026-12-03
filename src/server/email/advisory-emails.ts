import { PROFESSIONAL_PROVIDER } from "@/content/provider";
import { SITE } from "@/content/site";
import type { AdvisoryRequestInput } from "@/lib/advisory-request";
import { absoluteUrl, renderEmailHtml, renderEmailText, type EmailContent, type RenderOptions } from "./layout";
import { formatMadridDateTime, type RenderedEmail } from "./templates";

/**
 * Correos de una solicitud del servicio profesional (/con-asesor/): aviso interno a comercial@ y acuse al cliente.
 * No van por email_log (que es por titular de cuenta): la solicitud guarda notified_at y acknowledged_at.
 * - El aviso interno lleva solo la referencia, la fecha y el enlace al backoffice: los datos se ven allí, tras el acceso
 *   de administrador, y no quedan copiados en bandejas de correo.
 * - El acuse no repite NADA de lo que escribió quien envía el formulario (ni nombre ni mensaje): el formulario acepta
 *   cualquier correo, así que no puede servir para hacer llegar texto ajeno a un tercero. Además tiene cupo propio.
 */
function build(subject: string, content: EmailContent, opts?: RenderOptions): RenderedEmail {
  return { subject, html: renderEmailHtml(content, opts), text: renderEmailText(content, opts) };
}

/** Aviso interno: referencia, fecha y enlace al backoffice. Sin datos personales. */
export function renderAdvisoryInternalEmail(input: { id: string; at: Date }, opts?: RenderOptions): RenderedEmail {
  const when = formatMadridDateTime(input.at);
  return build(
    "Nueva solicitud del servicio Con asesor",
    {
      preheader: `Solicitud recibida el ${when}. Respuesta comprometida en ${PROFESSIONAL_PROVIDER.responseTime}.`,
      heading: "Nueva solicitud del servicio profesional",
      paragraphs: [
        `Se ha recibido una solicitud en ${SITE.brand}. Hay que responder en ${PROFESSIONAL_PROVIDER.responseTime} y, si encaja, enviar la hoja de encargo.`,
        "Los datos de la solicitud solo se consultan en el backoffice.",
      ],
      card: {
        title: "Solicitud",
        rows: [
          { label: "Referencia", value: input.id },
          { label: "Recibida", value: when },
        ],
      },
      primary: { label: "Ver en el backoffice", href: absoluteUrl(`/admin/solicitudes/${input.id}/`, opts) },
      reason: `Aviso interno de ${SITE.brand} para el equipo comercial.`,
    },
    opts,
  );
}

/**
 * Acuse al cliente: qué pasa ahora, quién presta el servicio y que no se cobra nada todavía. Saludo genérico y sin
 * eco de los datos del formulario (ver la cabecera). Recibe la solicitud solo para la firma de la función.
 */
export function renderAdvisoryAckEmail(input: { at: Date; request?: AdvisoryRequestInput }, opts?: RenderOptions): RenderedEmail {
  const p = PROFESSIONAL_PROVIDER;
  return build(
    "Hemos recibido tu solicitud del servicio Con asesor",
    {
      preheader: `Te respondemos en ${p.responseTime}. Todavía no se te ha cobrado nada.`,
      heading: "Hemos recibido tu solicitud",
      paragraphs: [
        "Hola:",
        `Gracias por escribirnos. Te responderemos en ${p.responseTime} para conocer tu caso. Si encaja, te enviaremos la hoja de encargo con el alcance y los honorarios; el servicio empieza cuando la aceptes y se pague.`,
        `El servicio profesional lo presta ${p.name}, ${p.relation}: ${p.professional}.`,
      ],
      card: {
        title: "Resumen",
        rows: [{ label: "Fecha de la solicitud", value: formatMadridDateTime(input.at) }],
      },
      primary: { label: "Ver la hoja de encargo modelo", href: absoluteUrl("/con-asesor/hoja-de-encargo/", opts) },
      note: "No te hemos cobrado nada. No nos envíes por correo tu certificado digital, tu Cl@ve ni contraseñas: si necesitamos documentos, te diremos cómo enviarlos de forma segura.",
      reason: `Te escribimos porque se ha enviado una solicitud con esta dirección en ${SITE.domain}. Si no has sido tú, responde a este correo y la borraremos.`,
    },
    opts,
  );
}

/** Ejemplo con datos ficticios (pruebas y vista previa). */
export const SAMPLE_ADVISORY_REQUEST: AdvisoryRequestInput = {
  tier: "completo",
  serviceId: "trimestrales",
  name: "María José Fernández de la Peña",
  email: "maria@example.test",
  phone: "600 000 000",
  taxId: "12345678Z",
  message: "Soy diseñadora autónoma y quiero que me llevéis los trimestrales a partir de enero.",
};
