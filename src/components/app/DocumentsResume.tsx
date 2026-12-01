"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/**
 * Reanuda la lectura al volver a la bandeja: pide al servidor que lea los documentos pendientes o atascados (la
 * transición a «procesando» es atómica: pedirlo dos veces no lee dos veces) y refresca la página cada pocos segundos
 * mientras haya alguno leyéndose. Sin scripts, la página sigue funcionando: basta con recargarla.
 */
export function DocumentsResume({ pendingIds, active }: { pendingIds: string[]; active: boolean }) {
  const router = useRouter();
  const key = pendingIds.join(",");

  useEffect(() => {
    if (!key) return;
    void fetch("/api/documentos/procesar", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ids: key.split(",").slice(0, 20) }),
      credentials: "same-origin",
    }).catch(() => null);
  }, [key]);

  useEffect(() => {
    if (!active) return;
    let n = 0;
    const t = setInterval(() => {
      n += 1;
      if (n > 75) clearInterval(t);
      router.refresh();
    }, 4000);
    return () => clearInterval(t);
  }, [active, router]);

  if (!active) return null;
  return (
    <p role="status" className="text-sm text-tinta-2" data-testid="documents-processing">
      Leyendo documentos… Esta página se actualiza sola; puedes salir y volver cuando quieras.
    </p>
  );
}
