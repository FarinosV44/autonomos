"use client";

import { usePathname } from "next/navigation";
import { Icon } from "@/components/ui/Icon";
import { SITE } from "@/content/site";
import { advisorRequestHref, phoneHref, whatsappHref } from "@/lib/contact-links";
import { isAnalyticsExcludedPath } from "@/lib/security/csp";

/** Sin barra: área privada, acceso y alta (formularios) y la propia solicitud de /con-asesor/. */
function hidden(pathname: string): boolean {
  return isAnalyticsExcludedPath(pathname) || pathname === "/con-asesor" || pathname.startsWith("/con-asesor/");
}

const item = "inline-flex min-h-12 flex-1 flex-col items-center justify-center gap-0.5 rounded-lg px-1 text-[0.8125rem] font-semibold leading-tight";

/**
 * Barra fija de contacto solo en móvil (oculta desde md). Va por debajo del aviso de cookies (z-40 frente a z-50) y deja
 * un espaciador al final de la página para no tapar el pie. Respeta el área segura del dispositivo.
 */
export function MobileContactBar() {
  const pathname = usePathname() ?? "";
  if (hidden(pathname)) return null;
  return (
    <>
      <div aria-hidden="true" className="no-print h-[calc(4.5rem+env(safe-area-inset-bottom))] bg-marino md:hidden" />
      <nav aria-label="Contacto rápido" data-testid="mobile-contact-bar" data-track-location="mobile_bar" className="no-print fixed inset-x-0 bottom-0 z-40 border-t border-linea bg-blanco pb-[env(safe-area-inset-bottom)] shadow-pop md:hidden">
        <div className="mx-auto flex max-w-xl items-stretch gap-1 px-2 py-1.5">
          <a href={phoneHref()} className={`${item} text-tinta`}>
            <Icon name="phone" className="size-5" />
            <span>
              Llamar<span className="sr-only"> al {SITE.contact.phone}</span>
            </span>
          </a>
          <a href={whatsappHref()} target="_blank" rel="noopener noreferrer" className={`${item} text-tinta`}>
            <Icon name="whatsapp" className="size-5" />
            <span>
              WhatsApp<span className="sr-only"> (se abre en una pestaña nueva)</span>
            </span>
          </a>
          <a href={advisorRequestHref()} className={`${item} flex-[1.3] bg-cuadra text-white`}>
            <Icon name="arrowRight" className="size-5" />
            <span>Pedir presupuesto</span>
          </a>
        </div>
      </nav>
    </>
  );
}
