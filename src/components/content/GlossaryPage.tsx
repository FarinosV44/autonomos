import type { Metadata } from "next";
import Link from "next/link";
import { Breadcrumbs, ContentSections } from "@/components/content/Sections";
import { JsonLd } from "@/components/seo/JsonLd";
import { breadcrumbLd, definedTermLd, definedTermSetLd } from "@/components/seo/structured-data";
import { STATIC_PAGES } from "@/content/catalog";
import { GLOSSARY_CONSULTED, GLOSSARY_NAME, GLOSSARY_PATH, GLOSSARY_UPDATED, type GlossaryEntry, glossaryEntryPath, sortedGlossary } from "@/content/glossary";
import { formatDate } from "@/lib/format";
import { socialMetadata } from "@/lib/og-metadata";

const INDEX_CRUMBS = [
  { href: `/`, label: `Inicio` },
  { href: GLOSSARY_PATH, label: `Glosario` },
];

const termCrumbs = (e: GlossaryEntry) => [...INDEX_CRUMBS, { href: glossaryEntryPath(e.slug), label: e.term }];

export const glossaryIndexMetadata = (): Metadata => ({
  title: { absolute: STATIC_PAGES.glosario.title },
  description: STATIC_PAGES.glosario.description,
  alternates: { canonical: GLOSSARY_PATH, types: { [`text/markdown`]: `/glosario.md` } },
  ...socialMetadata({ title: STATIC_PAGES.glosario.title, description: STATIC_PAGES.glosario.description, path: GLOSSARY_PATH }),
});

export const glossaryTermMetadata = (e: GlossaryEntry): Metadata => ({
  title: { absolute: e.metaTitle },
  description: e.metaDescription,
  alternates: { canonical: glossaryEntryPath(e.slug), types: { [`text/markdown`]: `/glosario/${e.slug}.md` } },
  ...socialMetadata({ type: `article`, title: e.metaTitle, description: e.metaDescription, path: glossaryEntryPath(e.slug) }),
});

/** Índice del glosario: una tarjeta por término con su definición en una frase. */
export const GlossaryIndex = () => (
  <div className="mx-auto max-w-6xl px-4 pb-12 pt-6 sm:px-6">
    <JsonLd
      data={[
        breadcrumbLd(INDEX_CRUMBS),
        definedTermSetLd({
          name: GLOSSARY_NAME,
          path: GLOSSARY_PATH,
          description: STATIC_PAGES.glosario.description,
          updatedAt: GLOSSARY_UPDATED,
          terms: sortedGlossary().map((e) => ({ name: e.term, description: e.definition, path: glossaryEntryPath(e.slug) })),
        }),
      ]}
    />
    <Breadcrumbs crumbs={INDEX_CRUMBS} />
    <header className="mt-6 max-w-3xl">
      <h1 className="text-[2rem] font-[750] sm:text-5xl">Glosario fiscal para autónomos</h1>
      <p className="mt-4 text-lg text-tinta-2">
        Las palabras que más aparecen en tus impuestos, explicadas en una frase y con el artículo de la ley que las sustenta. Cada término enlaza a la guía donde se aplica.
      </p>
      <p className="mt-3 text-sm text-tinta-3">
        Actualizado el <time dateTime={GLOSSARY_UPDATED}>{formatDate(GLOSSARY_UPDATED)}</time> · Información general, pendiente de revisión profesional
      </p>
    </header>
    <ul className="mt-10 grid gap-4 md:grid-cols-2" data-testid="glossary-list">
      {sortedGlossary().map((e) => (
        <li key={e.slug} className="rounded-lg border border-linea bg-blanco p-5">
          <h2 className="text-lg font-semibold">
            <Link href={glossaryEntryPath(e.slug)} className="text-cuadra underline-offset-4 hover:underline">
              {e.term}
            </Link>
          </h2>
          <p className="mt-2 text-tinta-2">{e.definition}</p>
        </li>
      ))}
    </ul>
    <nav aria-label="Guías relacionadas" className="mt-12 max-w-3xl">
      <p className="font-semibold">Para ver estos términos en contexto</p>
      <ul className="mt-3 list-disc space-y-2 pl-5">
        <li>
          <Link href="/autonomos/impuestos/" className="text-cuadra underline-offset-4 hover:underline">
            Qué impuestos paga un autónomo
          </Link>
        </li>
        <li>
          <Link href="/gastos-deducibles-autonomos/" className="text-cuadra underline-offset-4 hover:underline">
            Gastos deducibles de autónomos
          </Link>
        </li>
        <li>
          <Link href="/modelos/" className="text-cuadra underline-offset-4 hover:underline">
            Modelos de Hacienda para autónomos
          </Link>
        </li>
      </ul>
    </nav>
  </div>
);

/** Entrada del glosario: la definición abre la página; el pilar y las fuentes cierran. */
export const GlossaryTermPage = ({ entry }: { entry: GlossaryEntry }) => (
  <article className="mx-auto max-w-6xl px-4 pb-12 pt-6 sm:px-6">
    <JsonLd
      data={[
        breadcrumbLd(termCrumbs(entry)),
        definedTermLd({ name: entry.term, description: entry.definition, path: glossaryEntryPath(entry.slug), updatedAt: entry.updatedAt, set: { name: GLOSSARY_NAME, path: GLOSSARY_PATH } }),
      ]}
    />
    <Breadcrumbs crumbs={termCrumbs(entry)} />
    <header className="mt-6 max-w-3xl">
      <h1 className="text-[2rem] font-[750] sm:text-5xl">{entry.term}</h1>
      <p className="mt-4 text-lg text-tinta-2" data-testid="glossary-definition">
        {entry.definition}
      </p>
      <p className="mt-3 text-sm text-tinta-3">
        Actualizado el <time dateTime={entry.updatedAt}>{formatDate(entry.updatedAt)}</time> · Información general, pendiente de revisión profesional
      </p>
    </header>
    <div className="mt-10 grid gap-12 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <div className="prosa">
        <ContentSections sections={entry.sections} context={`glosario-${entry.slug}`} />
        <section>
          <h2>Fuentes oficiales</h2>
          <p>
            Consultadas el <time dateTime={entry.consultedAt ?? GLOSSARY_CONSULTED}>{formatDate(entry.consultedAt ?? GLOSSARY_CONSULTED)}</time>.
          </p>
          <ul>
            {entry.sources.map((s) => (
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
        <nav aria-label="Para profundizar" className="rounded-lg border border-linea bg-blanco p-5" data-testid="glossary-pillar">
          <p className="font-semibold">Para profundizar</p>
          <p className="mt-2 text-sm text-tinta-2">
            Este término se explica en contexto en la guía{` `}
            <Link href={entry.pillar.href} className="text-cuadra underline underline-offset-4">
              {entry.pillar.label}
            </Link>
            .
          </p>
          <ul className="mt-3 space-y-2">
            {entry.related.map((r) => (
              <li key={r.href}>
                <Link href={r.href} className="text-cuadra underline-offset-4 hover:underline">
                  {r.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <Link href={GLOSSARY_PATH} className="inline-block font-medium text-cuadra underline underline-offset-4">
          Ver todo el glosario fiscal
        </Link>
      </aside>
    </div>
  </article>
);
