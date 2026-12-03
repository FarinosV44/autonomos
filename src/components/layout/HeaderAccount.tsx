"use client";

import { useEffect, useState } from "react";
import { SiteLink } from "@/components/layout/SiteLink";

/**
 * Botones de cuenta de la cabecera pública. La página es estática (se cachea), así que el servidor no sabe si hay sesión:
 * tras montar se mira si existe la cookie de sesión de Supabase (`sb-…-auth-token`, sin leer su contenido) y, si existe,
 * se ofrece entrar directo al panel. Es solo un atajo visual: /app/ sigue exigiendo sesión válida en el servidor y, si
 * caducó, redirige al acceso.
 */
export function HeaderAccount() {
  const [signedIn, setSignedIn] = useState(false);
  useEffect(() => {
    setSignedIn(document.cookie.split(";").some((c) => /^\s*sb-[^=]*-auth-token(\.\d+)?=/.test(c)));
  }, []);

  if (signedIn) {
    return (
      <SiteLink href="/app/" data-testid="header-panel" className="btn btn-primario min-h-[40px] whitespace-nowrap px-3 py-2 text-sm sm:px-4 sm:text-base">
        Ir a mi panel
      </SiteLink>
    );
  }
  return (
    <>
      <SiteLink href="/acceso/" className="hidden rounded-md px-3 py-2 text-tinta-2 hover:text-tinta sm:inline-block">
        Entrar
      </SiteLink>
      <SiteLink href="/registro/" className="btn btn-primario min-h-[40px] whitespace-nowrap px-3 py-2 text-sm sm:px-4 sm:text-base">
        Empezar gratis
      </SiteLink>
    </>
  );
}
