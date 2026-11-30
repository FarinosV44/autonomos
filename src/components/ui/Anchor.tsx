import Link from "next/link";
import type { ComponentProps } from "react";

/**
 * Rutas que se enlazan SIEMPRE con <a> simple (navegación completa, sin prefetch ni RSC):
 * el trabajo de CSP estricta lo exige para el acceso, el registro, los precios y el área privada.
 */
const PLAIN_PREFIXES = ["/acceso/", "/registro/", "/precios/", "/app/"];

export function needsPlainAnchor(href: string): boolean {
  return PLAIN_PREFIXES.some((p) => href === p || href.startsWith(p) || href === p.slice(0, -1));
}

type AnchorProps = Omit<ComponentProps<"a">, "href"> & { href: string };

/** Enlace interno: <a> simple para las rutas protegidas por la CSP y next/link para el resto. */
export function Anchor({ href, children, ...rest }: AnchorProps) {
  if (needsPlainAnchor(href) || /^(https?:|mailto:|tel:|#)/.test(href)) {
    return (
      <a href={href} {...rest}>
        {children}
      </a>
    );
  }
  return (
    <Link href={href} {...rest}>
      {children}
    </Link>
  );
}
