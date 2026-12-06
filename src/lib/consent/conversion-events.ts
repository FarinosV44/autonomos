/**
 * Eventos de conversión para el dataLayer de Google Tag Manager (GA4 se configura dentro de GTM).
 *
 * - Sin datos personales: solo el tipo de acción, la ruta de la página (sin consulta ni fragmento) y, como mucho,
 *   el id del servicio o del nivel elegidos. Nunca el teléfono, el correo, el nombre ni el mensaje.
 * - Se empujan al dataLayer aunque GTM aún no haya cargado (se encolan). El consentimiento lo aplica Consent Mode v2
 *   (src/lib/consent/google.ts): sin aceptar, las etiquetas de Google no escriben cookies.
 * - Nunca en el área privada ni en el acceso (isAnalyticsExcludedPath): lo decide quien llama.
 */

export type ConversionEvent =
  | { event: "contact_click"; method: "phone" | "whatsapp" | "email"; page_path: string }
  | { event: "advisor_cta_click"; cta_location: string; service?: string; page_path: string }
  | { event: "generate_lead"; lead_type: "advisory_request"; service?: string; tier?: string; page_path: string };

const ID = /^[a-z0-9_-]{1,40}$/;

/** Ruta sin consulta ni fragmento (pueden llevar datos que no deben salir). */
export function cleanPath(pathname: string): string {
  const p = pathname.split(/[?#]/)[0] || "/";
  return p.length > 200 ? p.slice(0, 200) : p;
}

const safeId = (v: string | null | undefined): string | undefined => (v && ID.test(v) ? v : undefined);

/**
 * Traduce el enlace pulsado a un evento, o null si no es una conversión.
 * `href` es el atributo tal cual; `location` sale de `data-track-location` del propio enlace o de un ancestro.
 */
export function eventForLink(href: string, pagePath: string, location?: string | null): ConversionEvent | null {
  const page_path = cleanPath(pagePath);
  const h = href.trim();
  if (/^tel:/i.test(h)) return { event: "contact_click", method: "phone", page_path };
  if (/^mailto:/i.test(h)) return { event: "contact_click", method: "email", page_path };
  if (/^https:\/\/(wa\.me|api\.whatsapp\.com)\//i.test(h)) return { event: "contact_click", method: "whatsapp", page_path };
  let url: URL;
  try {
    url = new URL(h, "https://asesoriafiscaldigital.es");
  } catch {
    return null;
  }
  if (url.hostname !== "asesoriafiscaldigital.es") return null;
  if (!/^\/con-asesor\/?$/.test(url.pathname)) return null;
  // Dentro de /con-asesor/ los enlaces a su propio formulario no son una entrada al embudo.
  if (/^\/con-asesor\/?$/.test(page_path)) return null;
  const service = safeId(url.searchParams.get("servicio"));
  return { event: "advisor_cta_click", cta_location: safeId(location) ?? "link", ...(service ? { service } : {}), page_path };
}

/** Solicitud de Con asesor enviada con éxito. */
export function leadEvent(pagePath: string, service?: string, tier?: string): ConversionEvent {
  const s = safeId(service);
  const t = safeId(tier);
  return { event: "generate_lead", lead_type: "advisory_request", ...(s ? { service: s } : {}), ...(t ? { tier: t } : {}), page_path: cleanPath(pagePath) };
}

/** Empuja al dataLayer del navegador (sin efecto en el servidor). */
export function pushConversion(e: ConversionEvent): void {
  if (typeof window === "undefined") return;
  window.dataLayer = window.dataLayer || [];
  window.dataLayer.push(e);
}
