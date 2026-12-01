import Link from "next/link";
import type { ComponentProps } from "react";
import { SiteLink } from "@/components/layout/SiteLink";

/**
 * Enlace interno del área privada. Entre pantallas de /app (misma CSP estricta con nonce) navega del lado del cliente
 * con next/link, sin recargar el menú ni el diseño; hacia el resto del sitio delega en SiteLink, que elige entre
 * `<a>` y next/link según la CSP del destino.
 */
export function AppLink({ href, children, ...rest }: Omit<ComponentProps<"a">, "href"> & { href: string }) {
  if (href.startsWith("/app/") || href === "/app") {
    return (
      <Link href={href} {...rest}>
        {children}
      </Link>
    );
  }
  return (
    <SiteLink href={href} {...rest}>
      {children}
    </SiteLink>
  );
}
