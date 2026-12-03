"use client";

import "./globals.css";
import { ErrorScreen } from "@/components/errors/ErrorScreen";

/** Último recurso: falla el propio layout raíz. Sustituye a todo el documento, así que lleva su <html> y <body>. */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="es">
      <body className="min-h-dvh antialiased">
        <ErrorScreen
          code="Servicio no disponible"
          title="Lo sentimos, Asesoría Fiscal Digital no está disponible en este momento"
          text="Estamos teniendo un problema técnico. Tus datos están a salvo. Vuelve a intentarlo en unos minutos."
          onRetry={reset}
          primary={{ href: "/", label: "Volver al inicio" }}
          reference={error.digest}
        />
      </body>
    </html>
  );
}
