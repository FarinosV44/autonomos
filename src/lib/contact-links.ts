import { SITE } from "@/content/site";

/**
 * Enlaces de contacto derivados de `SITE.contact` (fuente única del teléfono y el WhatsApp).
 * Los usan el bloque «¿Prefieres que lo revise un asesor?» y la barra de contacto del móvil.
 */
const WHATSAPP_TEXT = "Hola, os escribo desde asesoriafiscaldigital.es.";

export function phoneHref(): string {
  return `tel:${SITE.contact.phoneIntl}`;
}

export function whatsappHref(): string {
  return `https://wa.me/${SITE.contact.whatsappIntl.replace("+", "")}?text=${encodeURIComponent(WHATSAPP_TEXT)}`;
}

/** Destino de la solicitud del servicio profesional; `servicio` solo se añade si es un id del catálogo activo. */
export function advisorRequestHref(servicio?: string | null, validIds?: readonly string[]): string {
  const ok = servicio && validIds?.includes(servicio);
  return `/con-asesor/${ok ? `?servicio=${encodeURIComponent(servicio)}` : ""}#solicitud`;
}
