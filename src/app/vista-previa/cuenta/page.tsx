import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AccountCard } from "@/components/app/AccountCard";
import { SITE } from "@/content/site";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Vista previa del bloque de cuenta", robots: { index: false, follow: false } };

/**
 * Bloque de cuenta del menú de la app SIN sesión, solo para las pruebas end-to-end (alineación, desbordes y accesibilidad) con
 * planes de nombre corto y largo, en el ancho real del menú lateral. Solo con UI_PREVIEW=1 (lo fija playwright.config.ts);
 * en cualquier otro entorno, 404 y nunca en producción. «Cerrar sesión» no hace nada aquí.
 */
async function noop(): Promise<void> {
  "use server";
}

const CASES = [
  { email: "ana@ejemplo.es", planLabel: "Gratis", free: true },
  { email: "maria.garcia@estudio-arquitectura.es", planLabel: "Digital", free: false },
  { email: "un.correo.muy.largo.de.prueba@dominio-bastante-largo.com", planLabel: "Profesional · cortesía", free: false },
];

export default function Page() {
  if (process.env.UI_PREVIEW !== "1" || SITE.isProduction) notFound();
  return (
    <main className="flex flex-wrap gap-6 bg-blanco p-6">
      {CASES.map((c) => (
        <div key={c.email} className="w-[17rem] border-r border-linea p-3">
          <AccountCard email={c.email} planLabel={c.planLabel} free={c.free} signOutAction={noop} />
        </div>
      ))}
    </main>
  );
}
