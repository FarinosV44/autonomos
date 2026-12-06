import { SITE } from "@/content/site";

/**
 * /.well-known/security.txt (RFC 9116). Contacto: el correo público del sitio (SITE.contact.email).
 * `Expires` es obligatorio: se calcula a un año vista en cada respuesta, así que no caduca sin que nadie lo toque.
 */
export function securityTxt(now: Date = new Date()): string {
  const expires = new Date(now);
  expires.setUTCFullYear(expires.getUTCFullYear() + 1);
  return [
    `Contact: mailto:${SITE.contact.email}`,
    `Expires: ${expires.toISOString()}`,
    `Preferred-Languages: es, en`,
    `Canonical: ${SITE.url}/.well-known/security.txt`,
    ``,
  ].join("\n");
}
