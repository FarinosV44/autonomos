import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AppNav, MobileMenu } from "@/components/app/AppNav";
import { Logo } from "@/components/brand/Logo";
import { SITE } from "@/content/site";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Vista previa del menú móvil", robots: { index: false, follow: false } };

/** Cabecera y menú del panel en móvil SIN sesión, para e2e. Solo con UI_PREVIEW=1 y nunca en producción. */
export default function Page() {
  if (process.env.UI_PREVIEW !== "1" || SITE.isProduction) notFound();
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-40 flex h-16 items-center justify-between gap-3 border-b border-linea bg-blanco px-4 lg:hidden">
        <Link href="/" aria-label="Asesoría Fiscal Digital, ir a la página principal">
          <Logo />
        </Link>
        <MobileMenu>
          <AppNav />
        </MobileMenu>
      </header>
      <main id="contenido" className="p-4">
        {Array.from({ length: 60 }, (_, i) => (
          <p key={i} className="py-2">Contenido de relleno {i + 1}</p>
        ))}
      </main>
    </div>
  );
}
