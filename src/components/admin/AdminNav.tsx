"use client";

import { usePathname } from "next/navigation";
import { useState } from "react";
import { LogoMark } from "@/components/brand/Logo";
import { SiteLink } from "@/components/layout/SiteLink";
import { ADMIN_NAV, isNavActive } from "./nav";

/**
 * Menú lateral del backoffice (patrón de DECA profesional): grupos con título, entrada activa marcada
 * con barra y aria-current, y en móvil una barra superior con el menú desplegable. Sin estado en
 * almacenamiento del navegador: no hace falta y la política estricta lo desaconseja.
 */
function Brand() {
  return (
    <SiteLink href="/admin/" className="flex items-center gap-2.5 no-underline">
      <LogoMark size={22} />
      <span className="leading-tight">
        <span className="block text-[0.95rem] font-[750] tracking-[-0.02em] text-marino">Asesoría Fiscal Digital</span>
        <span className="block text-[0.7rem] font-semibold uppercase tracking-[0.14em] text-tinta-3">Backoffice</span>
      </span>
    </SiteLink>
  );
}

function Links({ pathname }: { pathname: string }) {
  return (
    <div className="flex flex-col gap-4">
      {ADMIN_NAV.map((group) => (
        <div key={group.id}>
          <p className="px-3 pb-1 text-[0.7rem] font-semibold uppercase tracking-[0.12em] text-tinta-3">{group.label}</p>
          <ul className="flex flex-col gap-0.5">
            {group.items.map((item) => {
              const active = isNavActive(pathname, item.href);
              return (
                <li key={item.href}>
                  <SiteLink
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={`relative block rounded-md py-2 pl-4 pr-3 text-[0.95rem] no-underline ${
                      active
                        ? "bg-cuadra-claro font-semibold text-cuadra-oscuro before:absolute before:inset-y-1.5 before:left-1 before:w-[3px] before:rounded-full before:bg-cuadra"
                        : "text-tinta-2 hover:bg-linea-suave hover:text-tinta"
                    }`}
                  >
                    {item.label}
                  </SiteLink>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}

export function AdminNav({ email }: { email: string }) {
  const pathname = usePathname() ?? "/admin/";
  const [open, setOpen] = useState(false);

  return (
    <>
      {/* Móvil y tableta: barra superior con el menú desplegable. */}
      <nav aria-label="Secciones del backoffice" className="sticky top-0 z-30 border-b border-linea bg-blanco lg:hidden">
        <div className="flex items-center justify-between px-4 py-2">
          <Brand />
          <button
            type="button"
            aria-expanded={open}
            aria-controls="admin-menu-movil"
            onClick={() => setOpen((v) => !v)}
            className="inline-flex min-h-11 items-center gap-2 rounded-md border border-linea px-3 text-sm font-semibold text-tinta hover:border-tinta-3"
          >
            {open ? "Cerrar" : "Menú"}
          </button>
        </div>
        {open && (
          <div id="admin-menu-movil" className="max-h-[calc(100dvh-4rem)] overflow-y-auto border-t border-linea p-3">
            <Links pathname={pathname} />
            <p className="mt-4 break-all px-3 text-xs text-tinta-3">{email}</p>
          </div>
        )}
      </nav>

      {/* Escritorio: barra lateral fija. */}
      <nav aria-label="Secciones del backoffice" className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col overflow-y-auto border-r border-linea bg-blanco p-4 lg:flex">
        <div className="mb-6 px-1">
          <Brand />
        </div>
        <Links pathname={pathname} />
        <div className="mt-auto border-t border-linea-suave px-3 pt-4">
          <p className="text-xs text-tinta-3">Sesión de administración</p>
          <p className="break-all text-sm text-tinta-2">{email}</p>
        </div>
      </nav>
    </>
  );
}
