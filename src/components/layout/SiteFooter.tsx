import { Logo } from "@/components/brand/Logo";
import { SiteLink } from "./SiteLink";
import { SITE } from "@/content/site";
import { TOOLS, toolPath } from "@/content/tools";

export function SiteFooter() {
  return (
    <footer className="mt-24 border-t border-linea bg-blanco">
      <div className="mx-auto grid max-w-6xl gap-10 px-4 py-12 sm:px-6 md:grid-cols-[1.4fr_1fr_1fr_1fr]">
        <div>
          <Logo />
          <p className="mt-3 max-w-xs text-sm text-tinta-2">
            Asesoría fiscal online para autónomos. Cálculos deterministas con fuentes oficiales y revisión humana cuando hace falta.
          </p>
          <ul className="mt-4 space-y-1 text-sm">
            <li><a className="text-tinta-2 hover:text-tinta" href={`mailto:${SITE.contact.email}`}>{SITE.contact.email}</a></li>
            <li><a className="text-tinta-2 hover:text-tinta" href={`tel:${SITE.contact.phoneIntl}`}>{SITE.contact.phone}</a></li>
          </ul>
        </div>
        <FooterCol title="Calculadoras" links={TOOLS.slice(0, 6).map((t) => ({ href: toolPath(t.slug), label: t.title }))} />
        <FooterCol
          title="Producto"
          links={[
            { href: "/precios/", label: "Precios" },
            { href: "/servicios/", label: "Servicios profesionales" },
            { href: "/calendario-fiscal/", label: "Calendario fiscal" },
            { href: "/modelos/", label: "Modelos de Hacienda" },
            { href: "/alta-autonomo/", label: "Alta de autónomo" },
            { href: "/baja-autonomo/", label: "Baja de autónomo" },
            { href: "/gastos-deducibles-autonomos/", label: "Gastos deducibles de autónomos" },
            { href: "/autonomos/impuestos/", label: "Qué impuestos paga un autónomo" },
            { href: "/glosario/", label: "Glosario fiscal" },
            { href: "/mcp/", label: "Servidor MCP" },
            { href: "/developers/", label: "API para desarrolladores" },
            { href: "/contacto/", label: "Contacto" },
          ]}
        />
        <FooterCol
          title="Confianza"
          links={[
            { href: "/seguridad/", label: "Seguridad y privacidad" },
            { href: "/metodologia/", label: "Cómo calculamos" },
            { href: "/legal/privacidad/", label: "Política de privacidad" },
            { href: "/legal/aviso-legal/", label: "Aviso legal" },
            { href: "/legal/condiciones/", label: "Condiciones de contratación" },
            { href: "/legal/cookies/", label: "Cookies" },
          ]}
        />
      </div>
      <div className="border-t border-linea-suave">
        <p className="mx-auto max-w-6xl px-4 py-5 text-sm text-tinta-3 sm:px-6">
          Los resultados de las calculadoras son estimaciones orientativas basadas en la normativa indicada en cada una. No sustituyen el asesoramiento profesional sobre tu caso concreto.
        </p>
      </div>
    </footer>
  );
}

function FooterCol({ title, links }: { title: string; links: Array<{ href: string; label: string }> }) {
  return (
    <div>
      <p className="font-semibold">{title}</p>
      <ul className="mt-3 space-y-2 text-sm">
        {links.map((l) => (
          <li key={l.href}>
            <SiteLink className="text-tinta-2 hover:text-tinta" href={l.href}>
              {l.label}
            </SiteLink>
          </li>
        ))}
      </ul>
    </div>
  );
}
