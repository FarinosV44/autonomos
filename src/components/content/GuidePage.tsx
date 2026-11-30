import type { Metadata } from "next";
import Link from "next/link";
import { Breadcrumbs, ContentSections, RichText } from "@/components/content/Sections";
import { JsonLd } from "@/components/seo/JsonLd";
import { articleLd, breadcrumbLd, faqLd, tableDatasetLd } from "@/components/seo/structured-data";
import { type GuideDef, guidePath } from "@/content/guides";
import { SERVICES } from "@/content/services";
import { TOOLS, type ToolDef, toolPath } from "@/content/tools";
import { formatDate } from "@/lib/format";

export function guideMetadata(g: GuideDef): Metadata {
  const path = guidePath(g.slug);
  return {
    title: { absolute: g.metaTitle },
    description: g.metaDescription,
    alternates: { canonical: path, types: { "text/markdown": `/${g.slug}.md` } },
    openGraph: { type: "article", title: g.metaTitle, description: g.metaDescription, url: path },
  };
}

/** Guía pilar con su servicio profesional dentro (SEO-STRATEGY §3.3 y §5: el servicio vive en el pilar). */
export function GuidePage({ guide, children }: { guide: GuideDef; children?: React.ReactNode }) {
  const path = guidePath(guide.slug);
  const crumbs = [{ href: "/", label: "Inicio" }, ...(guide.parent ? [guide.parent] : []), { href: path, label: guide.title }];
  const service = SERVICES.find((s) => s.id === guide.serviceId);
  const related = guide.related.map((s) => TOOLS.find((t) => t.slug === s)).filter((t): t is ToolDef => Boolean(t));

  const datasets = guide.sections.flatMap((s) => (s.table ? [tableDatasetLd(s.table, path, guide.updatedAt)] : [])).filter((d): d is NonNullable<typeof d> => d !== null);

  return (
    <article className="mx-auto max-w-6xl px-4 pb-12 pt-6 sm:px-6">
      <JsonLd
        data={[
          breadcrumbLd(crumbs),
          articleLd({ headline: guide.h1, description: guide.metaDescription, path, datePublished: guide.publishedAt, dateModified: guide.updatedAt }),
          faqLd(guide.faq),
          ...datasets,
        ]}
      />
      <Breadcrumbs crumbs={crumbs} />
      <header className="mt-6 max-w-3xl">
        <h1 className="text-[2rem] font-[750] sm:text-5xl">{guide.h1}</h1>
        <p className="mt-4 text-lg text-tinta-2">{guide.lead}</p>
        <p className="mt-3 text-sm text-tinta-3">
          Publicado el <time dateTime={guide.publishedAt}>{formatDate(guide.publishedAt)}</time> · Actualizado el <time dateTime={guide.updatedAt}>{formatDate(guide.updatedAt)}</time> · Información general, pendiente de revisión profesional
        </p>
      </header>

      <div className="mt-10 grid gap-12 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="prosa">
          {children}
          <ContentSections sections={guide.sections} context={guide.slug.split(`/`).join(`-`)} />
          <section>
            <h2>Preguntas frecuentes</h2>
            {guide.faq.map((f) => (
              <div key={f.q}>
                <h3>{f.q}</h3>
                <p><RichText text={f.a} /></p>
              </div>
            ))}
          </section>
          <section>
            <h2>Fuentes oficiales</h2>
            {guide.consultedAt && (
              <p>
                Consultadas el <time dateTime={guide.consultedAt}>{formatDate(guide.consultedAt)}</time>.
              </p>
            )}
            <ul>
              {guide.sources.map((s) => (
                <li key={s.url}>
                  <a href={s.url} rel="noopener" target="_blank">
                    {s.title}
                    <span className="sr-only"> (se abre en una pestaña nueva)</span>
                  </a>
                </li>
              ))}
            </ul>
          </section>
        </div>
        <aside className="space-y-6">
          {service && (
            <div className="rounded-lg border border-cuadra/30 bg-cuadra-claro p-5" data-testid="guide-service">
              <p className="text-lg font-semibold">Servicio de {service.name.toLowerCase()}</p>
              <p className="mt-2 text-tinta-2">{service.summary}</p>
              <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-tinta-2">
                {service.scope.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
              {service.active ? (
                <Link href="/servicios/" className="btn btn-primario mt-4 w-full">
                  Contratar
                </Link>
              ) : (
                <>
                  <p className="mt-4 font-semibold">Contratación próximamente</p>
                  <p className="mt-1 text-sm text-tinta-2">Abriremos la contratación en línea cuando estén verificados el profesional responsable, la hoja de encargo y las condiciones.</p>
                  <Link href="/contacto/" className="btn btn-secundario mt-4 w-full">
                    Avísame o pregunta
                  </Link>
                </>
              )}
            </div>
          )}
          {guide.links && guide.links.length > 0 && (
            <nav aria-label="Guías y modelos relacionados" className="rounded-lg border border-linea bg-blanco p-5">
              <p className="font-semibold">Guías y modelos relacionados</p>
              <ul className="mt-3 space-y-2">
                {guide.links.map((l) => (
                  <li key={l.href}>
                    <Link href={l.href} className="text-cuadra underline-offset-4 hover:underline">
                      {l.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          )}
          {related.length > 0 && (
            <nav aria-label="Calculadoras relacionadas" className="rounded-lg border border-linea bg-blanco p-5">
              <p className="font-semibold">Calculadoras relacionadas</p>
              <ul className="mt-3 space-y-2">
                {related.map((r) => (
                  <li key={r.slug}>
                    <Link href={toolPath(r.slug)} className="text-cuadra underline-offset-4 hover:underline">
                      {r.title}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          )}
        </aside>
      </div>
    </article>
  );
}
