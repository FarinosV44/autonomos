import { Logo } from "@/components/brand/Logo";
import { SiteLink } from "@/components/layout/SiteLink";
import { Icon } from "@/components/ui/Icon";
import { SITE } from "@/content/site";
import { MoreMenu } from "./MoreMenu";

// Mismas entradas que antes: el menú móvil no cambia (decisión del titular).
const NAV = [
  { href: "/herramientas/", label: "Calculadoras" },
  { href: "/calendario-fiscal/", label: "Calendario" },
  { href: "/precios/", label: "Precios" },
  { href: "/mcp/", label: "Integraciones IA" },
];

// Solo escritorio (desplegable «Más»). Solo páginas que existen.
const MORE = [
  { href: "/modelos/", label: "Modelos de Hacienda", hint: "303, 130, 390 y 347 con su calculadora" },
  { href: "/servicios/", label: "Servicios profesionales", hint: "Cuando la calculadora no basta" },
  { href: "/alta-autonomo/", label: "Alta de autónomo", hint: "Modelo 036 y RETA, paso a paso" },
  { href: "/baja-autonomo/", label: "Baja de autónomo", hint: "Qué cerrar y qué presentar" },
  { href: "/developers/", label: "API para desarrolladores", hint: "OpenAPI con desglose y fuentes" },
  { href: "/metodologia/", label: "Cómo calculamos", hint: "Fuentes y reglas del motor" },
  { href: "/contacto/", label: "Contacto", hint: "Teléfono, correo y WhatsApp" },
];

const WHATSAPP_TEXT = encodeURIComponent("Hola, os escribo desde asesoriafiscaldigital.es.");

/**
 * Barra de contacto (solo escritorio; se va con el scroll) y cabecera pegajosa.
 * En móvil la cabecera es la de siempre: la barra de contacto no se muestra.
 * Los enlaces a /acceso/, /registro/, /precios/ y /app/ son <a> simples (CSP estricta).
 */
export function SiteHeader() {
  const c = SITE.contact;
  const link = "inline-flex min-h-[28px] items-center gap-1.5 rounded px-1 underline-offset-4 hover:text-white hover:underline";
  return (
    <>
      <div className="hidden bg-marino text-[0.8125rem] text-white/85 lg:block">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-6 px-6 py-1">
          <p className="flex items-center gap-2">
            <Icon name="shield" className="size-4 text-[#8fd0bd]" />
            Cálculos con fuentes oficiales: BOE, Agencia Tributaria y Seguridad Social
          </p>
          <ul className="flex items-center gap-5">
            <li>
              <a href={`tel:${c.phoneIntl}`} className={link}>
                <Icon name="phone" className="size-4" />
                <span className="sr-only">Teléfono: </span>
                {c.phone}
              </a>
            </li>
            <li>
              <a href={`https://wa.me/${c.whatsappIntl.replace("+", "")}?text=${WHATSAPP_TEXT}`} target="_blank" rel="noopener noreferrer" className={link}>
                <Icon name="whatsapp" className="size-4" />
                WhatsApp
                <span className="sr-only"> (se abre en una pestaña nueva)</span>
              </a>
            </li>
            <li>
              <a href={`mailto:${c.email}`} className={link}>
                <Icon name="mail" className="size-4" />
                <span className="sr-only">Correo: </span>
                {c.email}
              </a>
            </li>
          </ul>
        </div>
      </div>
      <header className="sticky top-0 z-40 border-b border-linea bg-papel/90 backdrop-blur supports-[backdrop-filter]:bg-papel/75">
        <a href="#contenido" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-3 focus:rounded-md focus:bg-blanco focus:px-3 focus:py-2">
          Saltar al contenido
        </a>
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-6 px-4 sm:px-6 lg:gap-3 xl:gap-6">
          <SiteLink href="/" aria-label="Asesoría Fiscal Digital, inicio">
            <Logo />
          </SiteLink>
          <nav aria-label="Principal" className="hidden lg:block">
            <ul className="flex items-center gap-1">
              {NAV.map((n) => (
                <li key={n.href}>
                  <SiteLink href={n.href} className="inline-flex min-h-[44px] items-center whitespace-nowrap rounded-md px-2 text-tinta-2 transition-colors hover:bg-cuadra-claro xl:px-3 hover:text-cuadra-oscuro">
                    {n.label}
                  </SiteLink>
                </li>
              ))}
              {/* Solo escritorio (lg+): una única entrada extra, que no está en el menú móvil. */}
              <li>
                <MoreMenu label="Más" items={MORE} />
              </li>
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
          <ul className="mx-auto flex max-w-6xl justify-between gap-0.5 overflow-x-auto px-2">
            {NAV.map((n) => (
              <li key={n.href} className="shrink-0">
                <SiteLink href={n.href} className="inline-block px-2 py-2.5 text-[0.8125rem] text-tinta-2 min-[420px]:px-2.5 min-[420px]:text-sm">
                  {n.label}
                </SiteLink>
              </li>
            ))}
          </ul>
        </nav>
      </header>
    </>
  );
}
