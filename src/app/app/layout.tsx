import type { Metadata } from "next";
import Link from "next/link";
import { Logo } from "@/components/brand/Logo";
import { InstallApp } from "@/components/pwa/InstallApp";
import { requirePrivacyAccepted, requireSessionUser } from "@/server/session";
import { signOut } from "./actions";

export const metadata: Metadata = { title: "Tu cuenta", robots: { index: false, follow: false } };

const NAV = [
  { href: "/app/", label: "Resumen" },
  { href: "/app/facturas/", label: "Ingresos y gastos" },
  { href: "/app/impuestos/", label: "Impuestos" },
  { href: "/app/asistente/", label: "Asistente" },
  { href: "/app/libros/", label: "Libros fiscales" },
  { href: "/app/informes/", label: "Informes" },
  { href: "/app/importar/", label: "Importar" },
  { href: "/app/simulaciones/", label: "Simulaciones" },
  { href: "/app/alertas/", label: "Avisos" },
  { href: "/app/integraciones/", label: "IA e integraciones" },
  { href: "/app/ajustes/", label: "Ajustes" },
];

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  // Sesión y segundo factor (aal2 si hay factor verificado) comprobados en el servidor.
  const { supabase, user } = await requireSessionUser("/app/");
  // Condiciones aceptadas (un alta con Google nace sin aceptación): si no constan, antes de nada a /aceptar-condiciones/.
  await requirePrivacyAccepted(supabase, user.id);

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[15rem_1fr]">
      <aside className="border-b border-linea bg-blanco lg:min-h-dvh lg:border-b-0 lg:border-r">
        <div className="flex h-16 items-center px-5">
          <Link href="/app/" aria-label="Asesoría Fiscal Digital, resumen">
            <Logo />
          </Link>
        </div>
        <nav aria-label="Área privada" className="overflow-x-auto px-3 pb-3 lg:pb-0">
          <ul className="flex gap-1 lg:flex-col">
            {NAV.map((n) => (
              <li key={n.href} className="shrink-0">
                <Link href={n.href} className="block rounded-md px-3 py-2 text-tinta-2 hover:bg-linea-suave hover:text-tinta">
                  {n.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <InstallApp className="px-3 pb-3 pt-3 lg:pt-6" />
        <form action={signOut} className="hidden px-3 pt-6 lg:block">
          <p className="truncate px-3 text-sm text-tinta-3">{user.email}</p>
          <button className="mt-1 rounded-md px-3 py-2 text-sm text-tinta-2 hover:bg-linea-suave">Cerrar sesión</button>
        </form>
      </aside>
      <main id="contenido" className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-8">
        {children}
      </main>
    </div>
  );
}
