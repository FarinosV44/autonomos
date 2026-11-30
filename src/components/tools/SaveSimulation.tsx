"use client";

import { useState, useTransition } from "react";
import { saveSimulation, type SimulationState } from "@/app/app/simulaciones/actions";
import { SiteLink } from "@/components/layout/SiteLink";

/** «Guardar esta simulación» en tu cuenta. Sin sesión, invita a iniciarla sin perder lo escrito. */
export function SaveSimulation({ slug, values }: { slug: string; values: Record<string, unknown> }) {
  const [state, setState] = useState<SimulationState | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="no-print border-t border-linea-suave p-4 sm:px-6">
      <button
        type="button"
        className="btn btn-secundario"
        disabled={pending}
        onClick={() =>
          start(async () => {
            try {
              setState(await saveSimulation(slug, values));
            } catch {
              setState({ ok: false, message: "No se ha podido guardar. Inténtalo de nuevo." });
            }
          })
        }
      >
        {pending ? "Guardando…" : "Guardar esta simulación"}
      </button>
      <p role="status" className={`mt-2 text-sm ${state?.ok ? "text-cuadra" : "text-aviso"}`}>
        {state?.message}
        {state?.needsLogin && (
          <>
            {" "}
            <SiteLink href="/acceso/?next=/app/simulaciones/" className="underline underline-offset-2">Iniciar sesión</SiteLink> o{" "}
            <SiteLink href="/registro/" className="underline underline-offset-2">crear una cuenta gratis</SiteLink>. Tus datos se conservan en este navegador.
          </>
        )}
      </p>
    </div>
  );
}
