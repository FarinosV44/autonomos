"use client";

import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { AppLink } from "@/components/app/ui/AppLink";
import { APP_NAV, isNavActive, type AppNavItem } from "./nav-config";
import { AppIcon } from "./ui/icons";

function NavGroup({ items, pathname, label }: { items: readonly AppNavItem[]; pathname: string; label?: string }) {
  if (items.length === 0) return null;
  return (
    <ul className="space-y-1" aria-label={label}>
      {items.map((n) => {
        const active = isNavActive(n, pathname);
        return (
          <li key={n.href}>
            <AppLink
              href={n.href}
              aria-current={active ? "page" : undefined}
              className={`group relative flex min-h-11 items-center gap-3 rounded-xl px-3 py-2.5 font-medium transition-colors ${active ? "bg-cuadra-claro text-cuadra-oscuro" : "text-tinta-2 hover:bg-linea-suave hover:text-tinta"}`}
            >
              {active && <span aria-hidden className="absolute -left-3 top-2 bottom-2 w-1 rounded-r-full bg-cuadra" />}
              <AppIcon name={n.icon} className={`size-5 ${active ? "text-cuadra" : "text-tinta-3 group-hover:text-tinta-2"}`} strokeWidth={active ? 2.1 : 1.8} />
              <span className="min-w-0 truncate">{n.label}</span>
            </AppLink>
          </li>
        );
      })}
    </ul>
  );
}

/** Menú del área privada, con la entrada activa marcada (aria-current). Se alimenta de nav-config.ts. */
export function AppNav() {
  const pathname = usePathname() ?? "/app/";
  return (
    <nav aria-label="Área privada" className="space-y-5">
      <NavGroup items={APP_NAV.filter((n) => n.group === "main")} pathname={pathname} />
      <div className="border-t border-linea-suave pt-5">
        <NavGroup items={APP_NAV.filter((n) => n.group === "account")} pathname={pathname} />
      </div>
    </nav>
  );
}

/** Nombre de la sección actual, para el botón del menú móvil. */
function currentLabel(pathname: string) {
  return APP_NAV.find((n) => isNavActive(n, pathname))?.label ?? "Menú";
}

/**
 * Menú móvil: botón con la sección actual que abre un panel a pantalla completa bajo la barra superior.
 * Esc lo cierra y devuelve el foco al botón; el contenido (menú, instalar app, cerrar sesión) llega como `children`.
 */
export function MobileMenu({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? "/app/";
  // El menú queda abierto solo en la ruta donde se abrió: al navegar (el diseño no se vuelve a montar) se cierra solo.
  const [openAt, setOpenAt] = useState<string | null>(null);
  const open = openAt === pathname;
  const setOpen = (v: boolean | ((o: boolean) => boolean)) => setOpenAt((cur) => ((typeof v === "function" ? v(cur === pathname) : v) ? pathname : null));
  const button = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        button.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [open]);

  return (
    <div className="min-w-0 lg:hidden">
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-linea bg-blanco px-3 font-semibold text-tinta hover:border-tinta-3 sm:px-3.5"
      >
        <AppIcon name={open ? "close" : "menu"} className="size-5" />
        <span className="sr-only sm:not-sr-only sm:max-w-[10rem] sm:truncate">{open ? "Cerrar" : currentLabel(pathname)}</span>
      </button>
      {open && (
        <div id={panelId} className="fixed inset-x-0 bottom-0 top-16 z-40 overflow-y-auto overscroll-contain border-t border-linea bg-blanco p-4 pb-8">
          {children}
        </div>
      )}
    </div>
  );
}
