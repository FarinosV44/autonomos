import Link from "next/link";
import type { ReactNode } from "react";
import { SITE } from "@/content/site";
import { isStrictCspPath } from "@/lib/security/csp";

/** Ruta del destino. Resuelve hrefs absolutos del propio sitio (https://dominio/registro/) y relativos. */
function hrefPath(href: string): string {
  try {
    return new URL(href, SITE.url).pathname;
  } catch {
    return href.split(/[?#]/)[0];
  }
}

/**
 * Enlace interno que elige entre <a> y next/link según la CSP del destino.
 *
 * Las rutas con sesión (isStrictCspPath) llevan una CSP con nonce que decide el proxy en la petición
 * de DOCUMENTO. Si next/link llevara a ellas desde una página pública (CSP laxa), la navegación sería
 * del lado del cliente: el documento seguiría con la CSP laxa y la ruta estricta quedaría sin proteger.
 * Con <a> el navegador pide el documento y recibe la política estricta (y no se precarga una ruta
 * dinámica desde páginas estáticas).
 */
export function SiteLink({ href, className, children }: { href: string; className?: string; children: ReactNode }) {
  if (isStrictCspPath(hrefPath(href))) {
    return (
      <a href={href} className={className}>
        {children}
      </a>
    );
  }
  return (
    <Link href={href} className={className}>
      {children}
    </Link>
  );
}
