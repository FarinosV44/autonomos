import { useId } from "react";
import { SiteLink } from "@/components/layout/SiteLink";
import { Icon } from "@/components/ui/Icon";
import { getPlan } from "@/content/pricing";
import { PROFESSIONAL_PROVIDER } from "@/content/provider";
import { ACTIVE_SERVICES } from "@/content/services";
import { SITE } from "@/content/site";
import { advisorRequestHref, phoneHref, whatsappHref } from "@/lib/contact-links";
import { formatEur } from "@/lib/format";

/**
 * Puerta al servicio profesional «Con asesor» desde calculadoras y guías gratuitas. Componente de servidor, sin
 * JavaScript: enlaces normales. Precio, plazo y prestador salen de las fuentes únicas (pricing, provider, site).
 * `servicio` (id del catálogo) preselecciona el servicio en /con-asesor/; un id no válido se descarta.
 */
export function AdvisorCta({ servicio, className = "" }: { servicio?: string | null; className?: string }) {
  const headingId = useId();
  const tiers = getPlan("profesional").tiers ?? [];
  const from = Math.min(...tiers.map((t) => t.monthly));
  const p = PROFESSIONAL_PROVIDER;
  const c = SITE.contact;
  const href = advisorRequestHref(
    servicio,
    ACTIVE_SERVICES().map((s) => s.id),
  );
  return (
    <aside aria-labelledby={headingId} data-testid="advisor-cta" data-track-location="advisor_block" className={`no-print rounded-2xl border border-cuadra/30 bg-cuadra-claro p-5 sm:p-6 ${className}`}>
      <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between lg:gap-10">
        <div className="min-w-0 max-w-2xl">
          <p id={headingId} className="text-xl font-[750] leading-tight sm:text-2xl">
            ¿Prefieres que lo revise un asesor?
          </p>
          <p className="mt-2 text-tinta-2">
            Un abogado colegiado de {p.name} revisa tus trimestrales y, desde el nivel Completo, presenta tus modelos con tu autorización. Se contrata con hoja de encargo y sin permanencia.
          </p>
          <p className="mt-2 text-sm text-tinta-2">
            Plan Con asesor desde <span className="cifra font-semibold text-tinta">{formatEur(from)}</span> al mes + IVA. Te respondemos en {p.responseTime}; pedir presupuesto no tiene coste ni te compromete y la primera consulta, de {p.freeConsultation.minutes} minutos, es gratis.
          </p>
        </div>
        <div className="flex shrink-0 flex-col gap-3 sm:flex-row lg:flex-col">
          <SiteLink href={href} className="btn btn-primario" data-testid="advisor-cta-request">
            Pedir presupuesto
            <Icon name="arrowRight" className="size-5" />
          </SiteLink>
          <div className="flex flex-wrap gap-3">
            <a href={phoneHref()} className="btn btn-secundario">
              <Icon name="phone" className="size-4" />
              <span className="sr-only">Llamar al </span>
              {c.phone}
            </a>
            <a href={whatsappHref()} target="_blank" rel="noopener noreferrer" className="btn btn-secundario">
              <Icon name="whatsapp" className="size-4" />
              WhatsApp
              <span className="sr-only"> (se abre en una pestaña nueva)</span>
            </a>
          </div>
        </div>
      </div>
    </aside>
  );
}
