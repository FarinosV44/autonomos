import Link from "next/link";
import { Logo } from "@/components/brand/Logo";
import { SiteLink } from "./SiteLink";

const NAV = [
  { href: "/herramientas/", label: "Calculadoras" },
  { href: "/calendario-fiscal/", label: "Calendario" },
  { href: "/precios/", label: "Precios" },
  { href: "/mcp/", label: "Para tu IA" },
];

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-40 border-b border-linea bg-papel/90 backdrop-blur supports-[backdrop-filter]:bg-papel/75">
      <a href="#contenido" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-3 focus:rounded-md focus:bg-blanco focus:px-3 focus:py-2">
        Saltar al contenido
      </a>
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-6 px-4 sm:px-6">
        <Link href="/" aria-label="Asesoría Fiscal Digital, inicio">
          <Logo />
        </Link>
        <nav aria-label="Principal" className="hidden lg:block">
          <ul className="flex items-center gap-1">
            {NAV.map((n) => (
              <li key={n.href}>
                <SiteLink href={n.href} className="inline-flex min-h-[44px] items-center whitespace-nowrap rounded-md px-3 text-tinta-2 hover:bg-linea-suave hover:text-tinta">
                  {n.label}
                </SiteLink>
              </li>
            ))}
          </ul>
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <SiteLink href="/acceso/" className="hidden rounded-md px-3 py-2 text-tinta-2 hover:text-tinta sm:inline-block">
            Entrar
          </SiteLink>
          <SiteLink href="/registro/" className="btn btn-primario min-h-[40px] whitespace-nowrap px-3 py-2 text-sm sm:px-4 sm:text-base">
            Empezar gratis
          </SiteLink>
        </div>
      </div>
      <nav aria-label="Principal móvil" className="border-t border-linea-suave lg:hidden">
        <ul className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-2">
          {NAV.map((n) => (
            <li key={n.href} className="shrink-0">
              <SiteLink href={n.href} className="inline-block px-3 py-2.5 text-sm text-tinta-2">
                {n.label}
              </SiteLink>
            </li>
          ))}
        </ul>
      </nav>
    </header>
  );
}
