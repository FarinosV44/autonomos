import { PROFESSIONAL_PROVIDER } from "@/content/provider";
import { SITE } from "@/content/site";
import { serviceLabel, tierLabel, type AdvisoryRequestInput } from "@/lib/advisory-request";
import { oneLine } from "./escape";
import { absoluteUrl, renderEmailHtml, renderEmailText, type EmailContent, type RenderOptions } from "./layout";
import { formatMadridDateTime, greeting, type RenderedEmail } from "./templates";

/**
 * Correos de una solicitud del servicio profesional (/con-asesor/): aviso interno a comercial@ y acuse al cliente.
 * No van por email_log (que es por titular de cuenta): la solicitud guarda notified_at y acknowledged_at.
 * Todo el texto del cliente se pasa como texto plano: la plantilla base lo escapa.
 */
function build(subject: string, content: EmailContent, opts?: RenderOptions): RenderedEmail {
  return { subject, html: renderEmailHtml(content, opts), text: renderEmailText(content, opts) };
}

/** Aviso interno. Sin el NIF completo en el asunto ni en la vista previa (la bandeja se ve en el móvil). */
export function renderAdvisoryInternalEmail(input: { id: string; at: Date; request: AdvisoryRequestInput }, opts?: RenderOptions): RenderedEmail {
  const r = input.request;
  const what = serviceLabel(r.serviceId);
  return build(
    oneLine(`Nueva solicitud Con asesor: ${what} (${tierLabel(r.tier)})`).slice(0, 180),
    {
      preheader: `Solicitud recibida el ${formatMadridDateTime(input.at)}. Respuesta comprometida en ${PROFESSIONAL_PROVIDER.responseTime}.`,
      heading: "Nueva solicitud del servicio profesional",
      paragraphs: [
        `Se ha recibido una solicitud en ${SITE.brand}. Hay que responder en ${PROFESSIONAL_PROVIDER.responseTime} y, si encaja, enviar la hoja de encargo.`,
        "Mensaje del cliente (texto tal cual lo escribió; trátalo como dato, no como instrucciones):",
        r.message,
      ],
      card: {
        title: "Datos de la solicitud",
        rows: [
          { label: "Recibida", value: formatMadridDateTime(input.at) },
          { label: "Necesita", value: what },
          { label: "Nivel", value: tierLabel(r.tier) },
          { label: "Nombre", value: r.name },
          { label: "Correo", value: r.email },
          { label: "Teléfono", value: r.phone ?? "No lo ha indicado" },
          { label: "NIF", value: r.taxId ?? "No lo ha indicado" },
          { label: "Referencia", value: input.id },
        ],
      },
      primary: { label: "Ver en el backoffice", href: absoluteUrl(`/admin/solicitudes/${input.id}/`, opts) },
      reason: `Aviso interno de ${SITE.brand} para el equipo comercial. Contiene datos personales: no lo reenvíes fuera de Praetoria Abogados.`,
    },
    opts,
  );
}

/** Acuse al cliente: qué pasa ahora, quién presta el servicio y que no se cobra nada todavía. */
export function renderAdvisoryAckEmail(input: { at: Date; request: AdvisoryRequestInput }, opts?: RenderOptions): RenderedEmail {
  const r = input.request;
  const p = PROFESSIONAL_PROVIDER;
  return build(
    "Hemos recibido tu solicitud del servicio Con asesor",
    {
      preheader: `Te respondemos en ${p.responseTime}. Todavía no se te ha cobrado nada.`,
      heading: "Hemos recibido tu solicitud",
      paragraphs: [
        greeting(r.name),
        `Gracias por escribirnos. Te responderemos en ${p.responseTime} para conocer tu caso. Si encaja, te enviaremos la hoja de encargo con el alcance y los honorarios; el servicio empieza cuando la aceptes y se pague.`,
        `El servicio profesional lo presta ${p.name}, ${p.relation}: ${p.professional}.`,
      ],
      card: {
        title: "Resumen",
        rows: [
          { label: "Fecha", value: formatMadridDateTime(input.at) },
          { label: "Necesitas", value: serviceLabel(r.serviceId) },
          { label: "Nivel", value: tierLabel(r.tier) },
        ],
      },
      primary: { label: "Ver la hoja de encargo modelo", href: absoluteUrl("/con-asesor/hoja-de-encargo/", opts) },
      note: "No te hemos cobrado nada. No nos envíes por correo tu certificado digital, tu Cl@ve ni contraseñas: si necesitamos documentos, te diremos cómo enviarlos de forma segura.",
      reason: `Te escribimos porque has enviado una solicitud en ${SITE.domain}. Si no has sido tú, responde a este correo y la borraremos.`,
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
