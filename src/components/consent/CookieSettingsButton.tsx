"use client";

import { usePathname } from "next/navigation";
import { openCookieSettings } from "@/lib/consent/consent";
import { isAnalyticsExcludedPath } from "@/lib/security/csp";

/**
 * Reabre el panel de cookies (pie y política de cookies). Es un botón: no navega.
 * En las rutas sin analítica (acceso, registro…) no hay panel que abrir, así que no se pinta.
 */
export function CookieSettingsButton({ className, children = "Configurar cookies" }: { className?: string; children?: React.ReactNode }) {
  const pathname = usePathname();
  if (pathname === null || isAnalyticsExcludedPath(pathname)) return null;
  return (
    <button type="button" className={className} onClick={openCookieSettings}>
      {children}
    </button>
  );
}
