"use client";

import { useEffect, useState } from "react";
import { SiteLink } from "@/components/layout/SiteLink";

type Me = { initial: string; plan: string | null; free: boolean };

/**
 * Botones de cuenta de la cabecera pública. La página es estática (se cachea), así que el servidor no sabe si hay sesión:
 * tras montar se mira si existe la cookie de sesión de Supabase (`sb-…-auth-token`, sin leer su contenido) y, si existe,
 * se ofrece entrar directo al panel y se pide a /api/cuenta/cabecera la inicial y el plan (nunca el correo). Es solo un
 * atajo visual: /app/ sigue exigiendo sesión válida en el servidor y, si caducó, redirige al acceso.
 */
export function HeaderAccount() {
  const [signedIn, setSignedIn] = useState(false);
  const [me, setMe] = useState<Me | null>(null);
  useEffect(() => {
    const has = document.cookie.split(";").some((c) => /^\s*sb-[^=]*-auth-token(\.\d+)?=/.test(c));
    setSignedIn(has);
    if (!has) return;
    const ctrl = new AbortController();
    fetch("/api/cuenta/cabecera", { credentials: "same-origin", signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d?.signedIn && setMe({ initial: String(d.initial ?? "?").slice(0, 1), plan: d.plan ?? null, free: !!d.free }))
      .catch(() => {});
    return () => ctrl.abort();
  }, []);

  if (signedIn) {
    return (
      <SiteLink href="/app/" data-testid="header-panel" aria-label={me?.plan ? `Ir a mi panel (plan ${me.plan})` : "Ir a mi panel"} className="group flex min-h-[40px] items-center gap-2.5 rounded-full py-1 pl-1 pr-1 sm:pr-1">
        {me && (
          <span data-testid="header-account" className="hidden items-center gap-2 sm:flex">
            <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full bg-marino text-sm font-bold text-white">
              {me.initial}
            </span>
            {me.plan && <span aria-hidden className={`max-w-[11rem] truncate rounded-full px-2 py-0.5 text-xs font-semibold ${me.free ? "bg-linea-suave text-tinta-2" : "bg-cuadra-claro text-cuadra-oscuro"}`}>{me.plan}</span>}
          </span>
        )}
        <span className="btn btn-primario min-h-[40px] whitespace-nowrap px-3 py-2 text-sm sm:px-4 sm:text-base">Ir a mi panel</span>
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
