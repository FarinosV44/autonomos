import type { Metadata } from "next";
import Link from "next/link";
import { AdvisorCta } from "@/components/advisory/AdvisorCta";
import { Breadcrumbs, ContentSections, RichText } from "@/components/content/Sections";
import { SiteLink } from "@/components/layout/SiteLink";
import { JsonLd } from "@/components/seo/JsonLd";
import { breadcrumbLd, faqLd, tableDatasetLd, webApplicationLd } from "@/components/seo/structured-data";
import { Amortizacion } from "@/components/tools/Amortizacion";
import { TOOL_SERVICE } from "@/content/advisor";
import { AMORT_CONSULTED, AMORT_FAQ, AMORT_LINKS, AMORT_PAGE, AMORT_PATH, AMORT_SECTIONS, AMORT_SOURCES, AMORT_UPDATED } from "@/content/amortizacion";
import { formatDate } from "@/lib/format";
import { socialMetadata } from "@/lib/og-metadata";

export const metadata: Metadata = {
  title: { absolute: AMORT_PAGE.metaTitle },
  description: AMORT_PAGE.metaDescription,
  alternates: { canonical: AMORT_PATH, types: { "text/markdown": `${AMORT_PATH.replace(/\/$/, "")}.md` } },
  ...socialMetadata({ title: AMORT_PAGE.metaTitle, description: AMORT_PAGE.metaDescription, path: AMORT_PATH }),
};

export default function Page() {
  const crumbs = [
    { href: "/", label: "Inicio" },
    { href: "/herramientas/", label: "Calculadoras" },
    { href: AMORT_PATH, label: AMORT_PAGE.title },
  ];
  const datasets = AMORT_SECTIONS.map((s) => (s.table ? tableDatasetLd(s.table, AMORT_PATH, AMORT_UPDATED) : null)).filter((x) => x !== null);
  return (
    <article>
      <JsonLd data={[breadcrumbLd(crumbs), webApplicationLd({ name: AMORT_PAGE.title, path: AMORT_PATH, description: AMORT_PAGE.metaDescription, updatedAt: AMORT_UPDATED }), faqLd(AMORT_FAQ), ...datasets]} />
      <div className="mx-auto max-w-6xl px-4 pt-6 sm:px-6">
        <Breadcrumbs crumbs={crumbs} />
        <header className="mt-6 max-w-3xl">
          <h1 className="text-[2rem] font-[750] sm:text-5xl">{AMORT_PAGE.h1}</h1>
          <p className="mt-4 text-lg text-tinta-2">{AMORT_PAGE.lead}</p>
          <p className="mt-3 text-sm text-tinta-3">
            Gratis y sin registro · Los datos se calculan en tu navegador · Actualizado el <time dateTime={AMORT_UPDATED}>{formatDate(AMORT_UPDATED)}</time>
          </p>
        </header>
      </div>

      <div className="mx-auto mt-10 max-w-6xl px-4 sm:px-6">
        <Amortizacion />
        <p className="mt-4 text-sm text-tinta-3">
          ¿Ya llevas tus facturas?{" "}
          <SiteLink href="/registro/" className="text-cuadra underline underline-offset-4">
            Crea una cuenta
          </SiteLink>{" "}
          y registra tus bienes: el cuadro entra en tu modelo 130 y en tu renta.
        </p>
        <AdvisorCta servicio={TOOL_SERVICE["calculadora-amortizacion"]} className="mt-8" />
      </div>

      <div className="mx-auto mt-16 grid max-w-6xl gap-12 px-4 sm:px-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="prosa">
          <ContentSections sections={AMORT_SECTIONS} context="calculadora-amortizacion" />
          <section>
            <h2>Preguntas frecuentes</h2>
            {AMORT_FAQ.map((f) => (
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
              Consultadas el <time dateTime={AMORT_CONSULTED}>{formatDate(AMORT_CONSULTED)}</time>.
            </p>
            <ul>
              {AMORT_SOURCES.map((s) => (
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
              {AMORT_LINKS.map((l) => (
                <li key={l.href}>
                  <Link href={l.href} className="text-cuadra underline-offset-4 hover:underline">
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
          <div className="rounded-lg border border-linea bg-blanco p-5 text-sm text-tinta-2">
            <p className="font-semibold text-tinta">Úsala desde tu IA o tu programa</p>
            <p className="mt-2">
              El mismo cálculo está en la API REST y en nuestro servidor MCP como <code>calculate_amortization</code>.{" "}
              <Link className="text-cuadra underline" href="/mcp/">
                Cómo conectarlo
              </Link>
              .
            </p>
          </div>
        </aside>
      </div>
    </article>
  );
}
