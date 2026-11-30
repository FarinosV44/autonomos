import type { Metadata } from "next";
import Link from "next/link";
import { Breadcrumbs } from "@/components/content/Sections";
import { JsonLd } from "@/components/seo/JsonLd";
import { breadcrumbLd } from "@/components/seo/structured-data";
import { STATIC_PAGES } from "@/content/catalog";
import { SITE } from "@/content/site";
import { MODEL_TOOLS, toolPath } from "@/content/tools";
import { upcomingDeadlines } from "@/lib/deadlines";
import { formatDate } from "@/lib/format";

const MODELOS_PAGE = STATIC_PAGES.modelos;

export const metadata: Metadata = {
  title: { absolute: MODELOS_PAGE.title },
  description: MODELOS_PAGE.description,
  alternates: { canonical: MODELOS_PAGE.path, types: { "text/markdown": "/modelos.md" } },
};

// El próximo plazo de cada modelo depende de la fecha.
export const revalidate = 86400;

const crumbs = [
  { href: "/", label: "Inicio" },
  { href: "/modelos/", label: "Modelos" },
];

export default function Page() {
  const models = MODEL_TOOLS();
  return (
    <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
      <JsonLd
        data={[
          breadcrumbLd(crumbs),
          {
            "@context": "https://schema.org",
            "@type": "CollectionPage",
            name: MODELOS_PAGE.title,
            description: MODELOS_PAGE.description,
            url: `${SITE.url}${MODELOS_PAGE.path}`,
            inLanguage: "es-ES",
            mainEntity: {
              "@type": "ItemList",
              itemListElement: models.map((t, i) => ({ "@type": "ListItem", position: i + 1, url: `${SITE.url}${toolPath(t.slug)}`, name: `Modelo ${t.model}` })),
            },
          },
        ]}
      />
      <Breadcrumbs crumbs={crumbs} />
      <h1 className="mt-6 max-w-3xl text-4xl font-[750] sm:text-5xl">Modelos de Hacienda para autónomos</h1>
      <p className="mt-4 max-w-2xl text-lg text-tinta-2">
        Los formularios que presentas a la Agencia Tributaria a lo largo del año: para qué sirve cada uno, cuándo vence y una calculadora para preparar las cifras antes de presentarlo.
      </p>
      <ul className="mt-10 grid gap-4 sm:grid-cols-2">
        {models.map((t) => {
          const next = upcomingDeadlines(t.model!, undefined, 1)[0];
          return (
            <li key={t.slug}>
              <Link href={toolPath(t.slug)} className="flex h-full flex-col rounded-lg border border-linea bg-blanco p-5 transition-colors hover:border-cuadra">
                <span className="text-lg font-semibold">Modelo {t.model}</span>
                <span className="mt-1 font-medium text-tinta-2">{t.title}</span>
                <span className="mt-2 text-sm text-tinta-2">{t.lead}</span>
                {next && (
                  <span className="mt-3 text-sm text-tinta-3">
                    Próximo plazo ({next.period}): <time dateTime={next.date}>{formatDate(next.date)}</time>
                  </span>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
      <section className="prosa mt-12">
        <h2>Qué modelos presenta un autónomo</h2>
        <p>
          Depende de tu actividad. Lo habitual en estimación directa es el 303 (IVA) y el 130 (IRPF) cada trimestre, y en enero el 390. Si contratas trabajadores o pagas a profesionales que te facturan con retención, se suman el 111 y su resumen anual, el 190; si alquilas un local, el 115 y el 180; y en febrero, el 347 si superas el umbral con algún cliente o proveedor.
        </p>
        <p>
          En el <Link href="/calendario-fiscal/">calendario fiscal</Link> marcas lo que aplica a tu actividad y ves solo tus plazos, con la opción de añadirlos a tu agenda.
        </p>
      </section>
    </div>
  );
}
