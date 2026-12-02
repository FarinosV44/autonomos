import type { Metadata } from "next";
import Link from "next/link";
import { Breadcrumbs } from "@/components/content/Sections";
import { JsonLd } from "@/components/seo/JsonLd";
import { breadcrumbLd } from "@/components/seo/structured-data";
import { BLOG, blogPostPath } from "@/content/blog";
import { AUTONOMOS_HUB_GROUPS, STATIC_PAGES } from "@/content/catalog";
import { getGuide, guidePath } from "@/content/guides";
import { SITE } from "@/content/site";
import { getTool, toolPath } from "@/content/tools";

const HUB = STATIC_PAGES.autonomos;

export const metadata: Metadata = {
  title: { absolute: HUB.title },
  description: HUB.description,
  alternates: { canonical: HUB.path, types: { "text/markdown": "/autonomos.md" } },
};

const crumbs = [
  { href: "/", label: "Inicio" },
  { href: HUB.path, label: "Guías para autónomos" },
];

/** Cada ficha sale de su guía o herramienta: título y descripción de su metadata, sin texto duplicado. */
function card(path: string) {
  const guide = getGuide(path.replace(/^\/|\/$/g, ""));
  if (guide) return { path: guidePath(guide.slug), title: guide.title, summary: guide.metaDescription };
  const tool = getTool(path.replace(/^\/(modelos\/)?|\/$/g, ""));
  if (tool) return { path: toolPath(tool.slug), title: tool.title, summary: tool.metaDescription };
  return null;
}

export default function Page() {
  const groups = AUTONOMOS_HUB_GROUPS.map((g) => ({ ...g, items: g.paths.map(card).filter((c): c is NonNullable<typeof c> => c !== null) }));
  const all = groups.flatMap((g) => g.items);
  return (
    <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
      <JsonLd
        data={[
          breadcrumbLd(crumbs),
          {
            "@context": "https://schema.org",
            "@type": "CollectionPage",
            name: HUB.title,
            description: HUB.description,
            url: `${SITE.url}${HUB.path}`,
            inLanguage: "es-ES",
            mainEntity: {
              "@type": "ItemList",
              itemListElement: all.map((c, i) => ({ "@type": "ListItem", position: i + 1, url: `${SITE.url}${c.path}`, name: c.title })),
            },
          },
        ]}
      />
      <Breadcrumbs crumbs={crumbs} />
      <h1 className="mt-6 max-w-3xl text-4xl font-[750] sm:text-5xl">Guías para autónomos</h1>
      <p className="mt-4 max-w-2xl text-lg text-tinta-2">
        Lo que necesitas saber para empezar, cotizar, pagar tus impuestos y crecer como autónomo en España. Cada guía cita la norma oficial y enlaza a la calculadora que hace las cuentas por ti.
      </p>
      {groups.map((g) => (
        <section key={g.title} className="mt-12" aria-labelledby={`g-${g.id}`}>
          <h2 id={`g-${g.id}`} className="text-2xl font-[720]">
            {g.title}
          </h2>
          <ul className="mt-5 grid gap-4 sm:grid-cols-2">
            {g.items.map((c) => (
              <li key={c.path}>
                <Link href={c.path} className="flex h-full flex-col rounded-lg border border-linea bg-blanco p-5 transition-colors hover:border-cuadra">
                  <span className="text-lg font-semibold">{c.title}</span>
                  <span className="mt-2 text-sm text-tinta-2">{c.summary}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <section className="mt-12" aria-labelledby="g-blog">
        <h2 id="g-blog" className="text-2xl font-[720]">
          Del blog: lo que toca ahora
        </h2>
        <ul className="mt-5 grid gap-4 sm:grid-cols-2">
          {BLOG.map((p) => (
            <li key={p.slug}>
              <Link href={blogPostPath(p.slug)} className="flex h-full flex-col rounded-lg border border-linea bg-blanco p-5 transition-colors hover:border-cuadra">
                <span className="text-lg font-semibold">{p.title}</span>
                <span className="mt-2 text-sm text-tinta-2">{p.metaDescription}</span>
              </Link>
            </li>
          ))}
        </ul>
        <p className="mt-4">
          <Link href="/blog/" className="text-cuadra underline-offset-4 hover:underline">
            Todas las entradas del blog
          </Link>
        </p>
      </section>
      <section className="prosa mt-12">
        <h2>Más recursos</h2>
        <p>
          Los plazos de cada modelo están en el <Link href="/calendario-fiscal/">calendario fiscal</Link>, todos los formularios en <Link href="/modelos/">modelos de Hacienda</Link> y las definiciones cortas en el <Link href="/glosario/">glosario fiscal</Link>. Para hacer números, empieza por las <Link href="/herramientas/">calculadoras gratis</Link>.
        </p>
      </section>
    </div>
  );
}
