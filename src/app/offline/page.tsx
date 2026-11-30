import type { Metadata } from "next";
import { Logo } from "@/components/brand/Logo";

export const metadata: Metadata = { title: "Sin conexión", robots: { index: false, follow: false } };

/** Página estática que el service worker muestra cuando no hay conexión. Sin datos personales ni llamadas a la red. */
export default function OfflinePage() {
  return (
    <main id="contenido" className="mx-auto grid min-h-dvh max-w-xl content-center gap-6 px-6 py-16">
      <Logo />
      <h1 className="text-3xl font-[750]">Sin conexión</h1>
      <p className="text-lg text-tinta-2">
        No hemos podido conectar con Asesoría Fiscal Digital. Comprueba tu conexión a internet e inténtalo de nuevo. Por seguridad, tus datos fiscales no se guardan en el dispositivo para verlos sin conexión.
      </p>
      <p>
        <a href="/" className="btn btn-primario">Reintentar</a>
      </p>
    </main>
  );
}
