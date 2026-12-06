import type { Metadata } from "next";
import Link from "next/link";
import { AdvisorCta } from "@/components/advisory/AdvisorCta";
import { Breadcrumbs, ContentSections, RichText } from "@/components/content/Sections";
import { SisterText } from "@/components/content/SisterReferral";
import { SiteLink } from "@/components/layout/SiteLink";
import { JsonLd } from "@/components/seo/JsonLd";
import { breadcrumbLd, faqLd, tableDatasetLd, webApplicationLd } from "@/components/seo/structured-data";
import { TOOL_SERVICE } from "@/content/advisor";
import { TOOLS, type ToolDef, toolPath } from "@/content/tools";
import { formatDate } from "@/lib/format";
import { socialMetadata } from "@/lib/og-metadata";
import { Calculator } from "./Calculator";
import { ModelDeadlines } from "./ModelDeadlines";

export function toolMetadata(tool: ToolDef): Metadata {
  const path = toolPath(tool.slug);
  return {
    title: { absolute: tool.metaTitle },
    description: tool.metaDescription,
    alternates: { canonical: path, types: { "text/markdown": `${path.replace(/\/$/, "")}.md` } },
    ...socialMetadata({ title: tool.metaTitle, description: tool.metaDescription, path }),
  };
}

/** Migas de una herramienta: las de modelos cuelgan de /modelos/, el resto de /herramientas/. */
export function toolCrumbs(tool: ToolDef) {
  const parent = tool.model ? { href: "/modelos/", label: "Modelos" } : { href: "/herramientas/", label: "Calculadoras" };
  return [{ href: "/", label: "Inicio" }, parent, { href: toolPath(tool.slug), label: tool.title }];
}

export function ToolPage({ tool }: { tool: ToolDef }) {
  const path = toolPath(tool.slug);
  const crumbs = toolCrumbs(tool);
  const related = tool.related.map((s) => TOOLS.find((t) => t.slug === s)).filter((t): t is ToolDef => Boolean(t));
  const datasets = tool.explanation.map((s) => (s.table ? tableDatasetLd(s.table, path, tool.updatedAt) : null)).filter((x) => x !== null);

  return (
    <article>
      <JsonLd
        data={[
          breadcrumbLd(crumbs),
          webApplicationLd({ name: tool.title, path, description: tool.metaDescription, updatedAt: tool.updatedAt }),
          ...(tool.faq.length ? [faqLd(tool.faq)] : []),
          ...datasets,
        ]}
      />
      <div className="mx-auto max-w-6xl px-4 pt-6 sm:px-6">
        <Breadcrumbs crumbs={crumbs} />
        <header className="mt-6 max-w-3xl">
          <h1 className="text-[2rem] font-[750] sm:text-5xl">{tool.h1}</h1>
          <p className="mt-4 text-lg text-tinta-2">{tool.lead}</p>
          <p className="mt-3 text-sm text-tinta-3">
            Gratis y sin registro · Los datos se calculan en tu navegador · Actualizado el <time dateTime={tool.updatedAt}>{formatDate(tool.updatedAt)}</time>
          </p>
        </header>
      </div>

      <div className="mx-auto mt-10 max-w-6xl px-4 sm:px-6">
        <Calculator tool={tool} />
        <AdvisorCta servicio={TOOL_SERVICE[tool.slug]} className="mt-8" />
      </div>

      <div className="mx-auto mt-16 grid max-w-6xl gap-12 px-4 sm:px-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="prosa">
          <ContentSections sections={tool.explanation} context={tool.slug} />
          {tool.model && <ModelDeadlines model={tool.model} />}
          <section>
            <h2>{tool.example.title}</h2>
            <p className="text-sm text-tinta-3">Caso ficticio con fines ilustrativos.</p>
            {tool.example.body.map((p) => (
              <p key={p}>{p}</p>
            ))}
          </section>
          <section>
            <h2>Metodología y normativa</h2>
            <ul>
              {tool.methodology.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
            <p>
              Todos los cálculos los hace un motor fiscal determinista y versionado: la misma entrada produce siempre el mismo resultado, aquí, en nuestra API y en tu asistente de IA. <Link href="/metodologia/">Así calculamos</Link>.
            </p>
          </section>
          {tool.faq.length > 0 && (
            <section>
              <h2>Preguntas frecuentes</h2>
              {tool.faq.map((f) => (
                <div key={f.q}>
                  <h3>{f.q}</h3>
                  <p>{f.sister ? <SisterText text={f.a} context={tool.slug} /> : <RichText text={f.a} />}</p>
                </div>
              ))}
            </section>
          )}
        </div>
        <aside className="space-y-6 lg:pt-8">
          <div className="rounded-lg border border-cuadra/30 bg-cuadra-claro p-5">
            <p className="text-lg font-semibold">{tool.cta.title}</p>
            <p className="mt-2 text-tinta-2">{tool.cta.body}</p>
            <SiteLink href={tool.cta.href} className="btn btn-primario mt-4 w-full">
              {tool.cta.label}
            </SiteLink>
          </div>
          {related.length > 0 && (
            <nav aria-label="Calculadoras relacionadas" className="rounded-lg border border-linea bg-blanco p-5">
              <p className="font-semibold">También te puede servir</p>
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
          <div className="rounded-lg border border-linea bg-blanco p-5 text-sm text-tinta-2">
            <p className="font-semibold text-tinta">Úsala desde tu IA</p>
            <p className="mt-2">
              Esta calculadora está disponible en nuestro servidor MCP para Claude, ChatGPT y otros asistentes, con el mismo resultado. <Link className="text-cuadra underline" href="/mcp/">Cómo conectarlo</Link>.
            </p>
          </div>
        </aside>
      </div>
    </article>
  );
}
