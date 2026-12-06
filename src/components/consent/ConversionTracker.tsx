"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { eventForLink, pushConversion } from "@/lib/consent/conversion-events";
import { isAnalyticsExcludedPath } from "@/lib/security/csp";

/**
 * Un único escuchador de clics (delegado, fase de captura) que convierte los clics en enlaces de contacto
 * (tel:, WhatsApp, mailto:) y de «Pedir presupuesto» (/con-asesor/) en eventos del dataLayer. No pinta nada.
 * Fuera del área privada y del acceso, igual que GTM (ver src/lib/consent/google.ts).
 */
export function ConversionTracker() {
  const pathname = usePathname();
  const excluded = pathname === null || isAnalyticsExcludedPath(pathname);

  useEffect(() => {
    if (excluded) return;
    const onClick = (ev: MouseEvent) => {
      const a = (ev.target as Element | null)?.closest?.("a[href]");
      if (!a) return;
      const location = a.closest("[data-track-location]")?.getAttribute("data-track-location");
      const e = eventForLink(a.getAttribute("href") ?? "", window.location.pathname, location);
      if (e) pushConversion(e);
    };
    document.addEventListener("click", onClick, { capture: true });
    return () => document.removeEventListener("click", onClick, { capture: true });
  }, [excluded]);

  return null;
}
