import type { Metadata } from "next";
import Link from "next/link";
import { SITE } from "@/content/site";
import { TOOLS, type ToolDef, toolPath } from "@/content/tools";
import { formatDate } from "@/lib/format";
import { JsonLd } from "@/components/seo/JsonLd";
import { Calculator } from "./Calculator";

export function toolMetadata(tool: ToolDef): Metadata {
  const path = toolPath(tool.slug);
  return {
    title: { absolute: tool.metaTitle },
    description: tool.metaDescription,
    alternates: { canonical: path },
    openGraph: { title: tool.metaTitle, description: tool.metaDescription, url: path },
  };
}

export function ToolPage({ tool, breadcrumb = [] }: { tool: ToolDef; breadcrumb?: Array<{ href: string; label: string }> }) {
  const path = toolPath(tool.slug);
  const crumbs = [{ href: "/", label: "Inicio" }, ...(breadcrumb.length ? breadcrumb : [{ href: "/herramientas/", label: "Calculadoras" }]), { href: path, label: tool.title }];
  const related = tool.related.map((s) => TOOLS.find((t) => t.slug === s)).filter((t): t is ToolDef => Boolean(t));

  return (
    <article>
      <JsonLd
        data={[
          {
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            itemListElement: crumbs.map((c, i) => ({ "@type": "ListItem", position: i + 1, name: c.label, item: `${SITE.url}${c.href}` })),
          },
          {
            "@context": "https://schema.org",
            "@type": "WebApplication",
            name: tool.title,
            url: `${SITE.url}${path}`,
            applicationCategory: "FinanceApplication",
            operatingSystem: "Web",
            inLanguage: "es-ES",
            isAccessibleForFree: true,
            offers: { "@type": "Offer", price: "0", priceCurrency: "EUR" },
            dateModified: tool.updatedAt,
          },
          {
            "@context": "https://schema.org",
            "@type": "FAQPage",
            mainEntity: tool.faq.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
          },
        ]}
      />
      <div className="mx-auto max-w-6xl px-4 pt-6 sm:px-6">
        <nav aria-label="Migas de pan" className="text-sm text-tinta-3">
          <ol className="flex flex-wrap gap-1">
            {crumbs.map((c, i) => (
              <li key={c.href} className="flex items-center gap-1">
                {i > 0 && <span aria-hidden>/</span>}
                {i < crumbs.length - 1 ? (
                  <Link href={c.href} className="hover:text-tinta">
                    {c.label}
                  </Link>
                ) : (
                  <span aria-current="page">{c.label}</span>
                )}
              </li>
            ))}
          </ol>
        </nav>
        <header className="mt-6 max-w-3xl">
          <h1 className="text-[2rem] font-[750] sm:text-5xl">{tool.h1}</h1>
          <p className="mt-4 text-lg text-tinta-2">{tool.lead}</p>
          <p className="mt-3 text-sm text-tinta-3">
            Gratis y sin registro · Los datos se calculan en tu navegador · Actualizado el {formatDate(tool.updatedAt)}
          </p>
        </header>
      </div>

      <div className="mx-auto mt-10 max-w-6xl px-4 sm:px-6">
        <Calculator tool={tool} />
      </div>

      <div className="mx-auto mt-16 grid max-w-6xl gap-12 px-4 sm:px-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="prosa">
          {tool.explanation.map((s) => (
            <section key={s.heading}>
              <h2>{s.heading}</h2>
              {s.body.map((p) => (
                <p key={p}>{p}</p>
              ))}
            </section>
          ))}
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
          <section>
            <h2>Preguntas frecuentes</h2>
            {tool.faq.map((f) => (
              <div key={f.q}>
                <h3>{f.q}</h3>
                <p>{f.a}</p>
              </div>
            ))}
          </section>
        </div>
        <aside className="space-y-6 lg:pt-8">
          <div className="rounded-lg border border-cuadra/30 bg-cuadra-claro p-5">
            <p className="text-lg font-semibold">{tool.cta.title}</p>
            <p className="mt-2 text-tinta-2">{tool.cta.body}</p>
            <Link href={tool.cta.href} className="btn btn-primario mt-4 w-full">
              {tool.cta.label}
            </Link>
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
