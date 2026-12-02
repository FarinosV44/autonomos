import { LogoMark } from "@/components/brand/Logo";
import { CookieSettingsButton } from "@/components/consent/CookieSettingsButton";
import { InstallApp } from "@/components/pwa/InstallApp";
import { Icon } from "@/components/ui/Icon";
import { SiteLink } from "./SiteLink";
import { SITE } from "@/content/site";
import { TOOLS, toolPath } from "@/content/tools";

export function SiteFooter() {
  const link = "text-white/75 underline-offset-4 hover:text-white hover:underline";
  return (
    <footer className="mt-24 bg-marino text-white">
      <div className="mx-auto grid max-w-6xl gap-10 px-4 py-14 sm:px-6 md:grid-cols-[1.4fr_1fr_1fr_1fr]">
        <div>
          <p className="inline-flex items-center gap-2.5">
            <span className="grid place-items-center rounded-md bg-white px-2 py-1.5">
              <LogoMark size={22} />
            </span>
            <span className="text-lg font-[750] tracking-[-0.02em]">Asesoría Fiscal Digital</span>
          </p>
          <p className="mt-4 max-w-xs text-sm text-white/75">
            Asesoría fiscal online para autónomos y pymes. Cálculos deterministas con fuentes oficiales y revisión humana cuando hace falta.
          </p>
          <ul className="mt-5 space-y-2 text-sm">
            <li className="flex items-center gap-2">
              <Icon name="mail" className="size-4 text-[#8fd0bd]" />
              <a className={link} href={`mailto:${SITE.contact.email}`}>{SITE.contact.email}</a>
            </li>
            <li className="flex items-center gap-2">
              <Icon name="phone" className="size-4 text-[#8fd0bd]" />
              <a className={link} href={`tel:${SITE.contact.phoneIntl}`}>{SITE.contact.phone}</a>
            </li>
          </ul>
          <InstallApp tone="dark" className="mt-5" />
        </div>
        <FooterCol title="Calculadoras" links={TOOLS.slice(0, 6).map((t) => ({ href: toolPath(t.slug), label: t.title }))} />
        <FooterCol
          title="Producto"
          links={[
            { href: "/precios/", label: "Precios" },
            { href: "/servicios/", label: "Servicios profesionales" },
            { href: "/calendario-fiscal/", label: "Calendario fiscal" },
            { href: "/modelos/", label: "Modelos de Hacienda" },
            { href: "/autonomos/", label: "Guías para autónomos" },
            { href: "/blog/", label: "Blog" },
            { href: "/alta-autonomo/", label: "Alta de autónomo" },
            { href: "/baja-autonomo/", label: "Baja de autónomo" },
            { href: "/gastos-deducibles-autonomos/", label: "Gastos deducibles de autónomos" },
            { href: "/autonomos/impuestos/", label: "Qué impuestos paga un autónomo" },
            { href: "/decisiones-autonomo-2027/", label: "Decisiones fiscales de 2027" },
            { href: "/renta-autonomo/", label: "La renta del autónomo" },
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
      <div className="border-t border-marino-linea">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-5 text-sm text-white/70 sm:px-6 md:flex-row md:items-center md:justify-between">
          <p>
            Los resultados de las calculadoras son estimaciones orientativas basadas en la normativa indicada en cada una. No sustituyen el asesoramiento profesional sobre tu caso concreto.
          </p>
          <CookieSettingsButton className="min-h-11 shrink-0 self-start px-1 text-white/85 underline underline-offset-4 hover:text-white md:self-auto" />
        </div>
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
            <SiteLink className="text-white/75 underline-offset-4 hover:text-white hover:underline" href={l.href}>
              {l.label}
            </SiteLink>
          </li>
        ))}
      </ul>
    </div>
  );
}
