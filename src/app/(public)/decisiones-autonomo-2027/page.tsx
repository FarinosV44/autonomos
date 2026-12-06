import type { Metadata } from "next";
import Link from "next/link";
import { AdvisorCta } from "@/components/advisory/AdvisorCta";
import { Breadcrumbs, ContentSections, RichText } from "@/components/content/Sections";
import { SiteLink } from "@/components/layout/SiteLink";
import { JsonLd } from "@/components/seo/JsonLd";
import { breadcrumbLd, faqLd, tableDatasetLd, webApplicationLd } from "@/components/seo/structured-data";
import { Decisiones2027 } from "@/components/tools/Decisiones2027";
import { TOOL_SERVICE } from "@/content/advisor";
import {
  DECISIONES_CONSULTED,
  DECISIONES_FAQ,
  DECISIONES_LINKS,
  DECISIONES_PAGE,
  DECISIONES_PATH,
  DECISIONES_SECTIONS,
  DECISIONES_SOURCES,
  DECISIONES_UPDATED,
} from "@/content/decisiones-2027";
import { formatDate } from "@/lib/format";
import { socialMetadata } from "@/lib/og-metadata";

export const metadata: Metadata = {
  title: { absolute: DECISIONES_PAGE.metaTitle },
  description: DECISIONES_PAGE.metaDescription,
  alternates: { canonical: DECISIONES_PATH, types: { "text/markdown": `${DECISIONES_PATH.replace(/\/$/, "")}.md` } },
  ...socialMetadata({ title: DECISIONES_PAGE.metaTitle, description: DECISIONES_PAGE.metaDescription, path: DECISIONES_PATH }),
};

export default function Page() {
  const crumbs = [
    { href: "/", label: "Inicio" },
    { href: "/herramientas/", label: "Calculadoras" },
    { href: DECISIONES_PATH, label: DECISIONES_PAGE.title },
  ];
  const datasets = DECISIONES_SECTIONS.map((s) => (s.table ? tableDatasetLd(s.table, DECISIONES_PATH, DECISIONES_UPDATED) : null)).filter((x) => x !== null);
  return (
    <article>
      <JsonLd data={[breadcrumbLd(crumbs), webApplicationLd({ name: DECISIONES_PAGE.title, path: DECISIONES_PATH, description: DECISIONES_PAGE.metaDescription, updatedAt: DECISIONES_UPDATED }), faqLd(DECISIONES_FAQ), ...datasets]} />
      <div className="mx-auto max-w-6xl px-4 pt-6 sm:px-6">
        <Breadcrumbs crumbs={crumbs} />
        <header className="mt-6 max-w-3xl">
          <h1 className="text-[2rem] font-[750] sm:text-5xl">{DECISIONES_PAGE.h1}</h1>
          <p className="mt-4 text-lg text-tinta-2">{DECISIONES_PAGE.lead}</p>
          <p className="mt-3 text-sm text-tinta-3">
            Gratis y sin registro · Los datos se calculan en tu navegador · Actualizado el <time dateTime={DECISIONES_UPDATED}>{formatDate(DECISIONES_UPDATED)}</time>
          </p>
        </header>
      </div>

      <div className="mx-auto mt-10 max-w-6xl px-4 sm:px-6">
        <Decisiones2027 />
        <p className="mt-4 text-sm text-tinta-3">
          ¿Tienes cuenta?{" "}
          <SiteLink href="/app/decisiones/" className="text-cuadra underline underline-offset-4">
            Abre la versión con tus datos
          </SiteLink>
          : rellena el formulario con las cifras de tu libro de facturas.
        </p>
        <AdvisorCta servicio={TOOL_SERVICE["decisiones-autonomo-2027"]} className="mt-8" />
      </div>

      <div className="mx-auto mt-16 grid max-w-6xl gap-12 px-4 sm:px-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="prosa">
          <ContentSections sections={DECISIONES_SECTIONS} context="decisiones-2027" />
          <section>
            <h2>Preguntas frecuentes</h2>
            {DECISIONES_FAQ.map((f) => (
              <div key={f.q}>
                <h3>{f.q}</h3>
                <p>
                  <RichText text={f.a} />
                </p>
              </div>
            ))}
          </section>
          <section>
            <h2>Fuentes oficiales</h2>
            <p>
              Consultadas el <time dateTime={DECISIONES_CONSULTED}>{formatDate(DECISIONES_CONSULTED)}</time>.
            </p>
            <ul>
              {DECISIONES_SOURCES.map((s) => (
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
        <aside className="space-y-6 lg:pt-8">
          <nav aria-label="Guías y calculadoras relacionadas" className="rounded-lg border border-linea bg-blanco p-5">
            <p className="font-semibold">Relacionado</p>
            <ul className="mt-3 space-y-2">
              {DECISIONES_LINKS.map((l) => (
                <li key={l.href}>
                  <Link href={l.href} className="text-cuadra underline-offset-4 hover:underline">
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
          <div className="rounded-lg border border-linea bg-blanco p-5 text-sm text-tinta-2">
            <p className="font-semibold text-tinta">Úsala desde tu IA</p>
            <p className="mt-2">
              El asistente está en nuestro servidor MCP como <code>compare_decisions_2027</code>, con el mismo resultado. <Link className="text-cuadra underline" href="/mcp/">Cómo conectarlo</Link>.
            </p>
          </div>
        </aside>
      </div>
    </article>
  );
}
