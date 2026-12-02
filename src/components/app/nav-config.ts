import type { AppIconName } from "@/components/app/ui/icons";

export interface AppNavItem {
  href: string;
  label: string;
  icon: AppIconName;
  /** Otras rutas que mantienen esta entrada marcada como activa (pestañas y subpáginas). */
  also?: readonly string[];
  /** Grupo del menú: «main» arriba, «account» tras el separador. */
  group: "main" | "account";
}

/**
 * ÚNICA fuente del menú del área privada (barra lateral y menú móvil). Para añadir una sección basta una línea:
 *   { href: "/app/asistente/", label: "Asistente", icon: "sparkle", group: "main" },
 *   { href: "/app/renta/", label: "Renta", icon: "calculator", group: "main" },
 * El orden del array es el orden en pantalla. Las rutas que no aparecen aquí (p. ej. /app/integraciones/) siguen
 * existiendo; solo se agrupan o se ocultan del menú.
 */
export const APP_NAV: readonly AppNavItem[] = [
  { href: "/app/", label: "Resumen", icon: "home", group: "main" },
  { href: "/app/facturas/", label: "Ingresos y gastos", icon: "receipt", also: ["/app/importar/", "/app/documentos/", "/app/conciliacion/"], group: "main" },
  { href: "/app/impuestos/", label: "Impuestos", icon: "percent", also: ["/app/renta/", "/app/decisiones/", "/app/trimestre/", "/app/ano-fiscal/", "/app/cierre-de-ano/"], group: "main" },
  { href: "/app/asistente/", label: "Asistente", icon: "sparkle", group: "main" },
  { href: "/app/libros/", label: "Libros e informes", icon: "book", also: ["/app/informes/", "/app/simulaciones/"], group: "main" },
  { href: "/app/alertas/", label: "Avisos", icon: "bell", group: "account" },
  { href: "/app/plan/", label: "Plan y suscripción", icon: "card", also: ["/app/suscripcion/"], group: "account" },
  { href: "/app/ajustes/", label: "Ajustes", icon: "settings", also: ["/app/integraciones/"], group: "account" },
];

const norm = (p: string) => (p.endsWith("/") ? p : `${p}/`);

/** ¿Está esta entrada activa en la ruta actual? Resumen solo en /app/ exacto; el resto, por prefijo de segmento. */
export function isNavActive(item: AppNavItem, pathname: string): boolean {
  const here = norm(pathname);
  if (item.href === "/app/") return here === "/app/";
  return [item.href, ...(item.also ?? [])].some((h) => here.startsWith(norm(h)));
}
