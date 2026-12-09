import { AppLink } from "@/components/app/ui/AppLink";

export interface TabItem {
  href: string;
  label: string;
  /** Identificador para marcar la pestaña activa. */
  id: string;
}

/**
 * Pestañas de navegación entre páginas hermanas (cada una es su propia ruta: se puede enlazar y funciona sin scripts).
 * La activa lleva `aria-current="page"`.
 */
export function RouteTabs({ label, items, current }: { label: string; items: readonly TabItem[]; current: string }) {
  return (
    <nav aria-label={label}>
      <ul className="inline-flex max-w-full flex-wrap gap-1 rounded-xl bg-linea-suave p-1">
        {items.map((t) => {
          const active = t.id === current;
          return (
            <li key={t.id}>
              <AppLink
                href={t.href}
                aria-current={active ? "page" : undefined}
                className={`flex min-h-10 items-center rounded-lg px-4 text-[0.95rem] font-semibold transition-colors ${active ? "bg-blanco text-tinta shadow-[0_1px_3px_rgba(20,35,31,0.15)]" : "text-tinta-2 hover:text-tinta"}`}
              >
                {t.label}
              </AppLink>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** Pestañas fijas de «Ingresos y gastos». */
export const MOVIMIENTOS_TABS: readonly TabItem[] = [
  { id: "movimientos", href: "/app/facturas/", label: "Movimientos" },
  { id: "documentos", href: "/app/documentos/", label: "Documentos" },
  { id: "importar", href: "/app/importar/", label: "Importar" },
  { id: "conciliacion", href: "/app/conciliacion/", label: "Conciliación" },
  { id: "tesoreria", href: "/app/tesoreria/", label: "Tesorería" },
];

/** Pestañas fijas de «Libros e informes». */
export const LIBROS_TABS: readonly TabItem[] = [
  { id: "libros", href: "/app/libros/", label: "Libros fiscales" },
  { id: "informes", href: "/app/informes/", label: "Informes" },
  { id: "amortizaciones", href: "/app/informes/amortizaciones/", label: "Amortizaciones" },
  { id: "simulaciones", href: "/app/simulaciones/", label: "Simulaciones" },
];
