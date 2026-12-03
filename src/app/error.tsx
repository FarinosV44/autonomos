"use client";

import { useEffect } from "react";
import { ErrorScreen } from "@/components/errors/ErrorScreen";

/** Fallo inesperado en cualquier página (fuera del panel): mensaje amable, reintentar y volver al inicio. */
export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    // Solo el código de la incidencia: el detalle ya queda en el registro del servidor.
    console.error("Error de página", error.digest ?? "");
  }, [error]);
  return (
    <ErrorScreen
      code="Algo ha fallado"
      title="Lo sentimos, Asesoría Fiscal Digital no está disponible en este momento"
      text="Hemos tenido un problema al cargar esta página. Tus datos están a salvo. Prueba de nuevo en unos segundos o vuelve al inicio."
      onRetry={reset}
      primary={{ href: "/", label: "Volver al inicio" }}
      reference={error.digest}
    />
  );
}
