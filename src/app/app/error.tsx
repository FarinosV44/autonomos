"use client";

import { useEffect } from "react";
import { ErrorScreen } from "@/components/errors/ErrorScreen";

/** Fallo inesperado dentro del panel: reintentar, volver al panel o al inicio. */
export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error("Error en el panel", error.digest ?? "");
  }, [error]);
  return (
    <ErrorScreen
      code="Algo ha fallado"
      title="Lo sentimos, no hemos podido cargar esta parte de tu panel"
      text="Ha habido un problema temporal. Tus datos están a salvo y no se ha perdido nada. Prueba de nuevo o vuelve al panel."
      onRetry={reset}
      primary={{ href: "/app/", label: "Volver a mi panel" }}
      secondary={{ href: "/", label: "Ir al inicio" }}
      reference={error.digest}
    />
  );
}
