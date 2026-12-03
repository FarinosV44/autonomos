/** Secciones del backoffice, agrupadas como en el menú lateral. Fuente única del menú y de sus pruebas. */
export interface AdminNavItem {
  href: string;
  label: string;
}

export interface AdminNavGroup {
  id: string;
  label: string;
  items: AdminNavItem[];
}

export const ADMIN_NAV: AdminNavGroup[] = [
  {
    id: "operacion",
    label: "Operación",
    items: [
      { href: "/admin/", label: "Resumen" },
      { href: "/admin/usuarios/", label: "Usuarios" },
      { href: "/admin/suscripciones/", label: "Suscripciones y cobros" },
      { href: "/admin/planes/", label: "Planes y precios" },
      { href: "/admin/consultas/", label: "Consultas" },
      { href: "/admin/solicitudes/", label: "Solicitudes Con asesor" },
    ],
  },
  {
    id: "sitio",
    label: "Sitio",
    items: [{ href: "/admin/contenido/", label: "Contenido y SEO" }],
  },
  {
    id: "sistema",
    label: "Sistema",
    items: [
      { href: "/admin/sistema/", label: "Estado del sistema" },
      { href: "/admin/auditoria/", label: "Auditoría" },
    ],
  },
];

const withSlash = (p: string) => (p.endsWith("/") ? p : `${p}/`);

/** ¿Está activa esta entrada? «Resumen» solo con coincidencia exacta; las demás también en sus subpáginas. */
export function isNavActive(pathname: string, href: string): boolean {
  const p = withSlash(pathname);
  return href === "/admin/" ? p === "/admin/" : p.startsWith(href);
}
