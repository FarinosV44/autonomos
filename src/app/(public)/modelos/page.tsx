import type { Metadata } from "next";
import Link from "next/link";
import { Breadcrumbs } from "@/components/content/Sections";
import { JsonLd } from "@/components/seo/JsonLd";
import { breadcrumbLd } from "@/components/seo/structured-data";
import { STATIC_PAGES } from "@/content/catalog";
import { GUIDES, guidePath } from "@/content/guides";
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

/** Fichas del hub: las calculadoras de modelos y las guías de modelos sin cálculo (036), por número de modelo. */
function modelCards() {
  const tools = MODEL_TOOLS().map((t) => ({ model: t.model!, path: toolPath(t.slug), title: t.title, summary: t.lead, next: upcomingDeadlines(t.model!, undefined, 1)[0], deadlineNote: undefined as string | undefined }));
  const guides = GUIDES.filter((g) => g.model).map((g) => ({
    model: g.model!,
    path: guidePath(g.slug),
    title: "Declaración censal de alta, modificación y baja",
    summary: "Declaración censal de alta, modificación y baja de tu actividad en Hacienda. El modelo 037 ya no existe: todo se hace con el 036.",
    next: undefined,
    deadlineNote: "Plazo: antes de empezar la actividad; un mes para modificaciones y bajas.",
  }));
  return [...tools, ...guides].sort((a, b) => Number(a.model) - Number(b.model));
}

export default function Page() {
  const models = modelCards();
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
              itemListElement: models.map((t, i) => ({ "@type": "ListItem", position: i + 1, url: `${SITE.url}${t.path}`, name: `Modelo ${t.model}` })),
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
          const next = t.next;
          return (
            <li key={t.path}>
              <Link href={t.path} className="flex h-full flex-col rounded-lg border border-linea bg-blanco p-5 transition-colors hover:border-cuadra">
                <span className="text-lg font-semibold">Modelo {t.model}</span>
                <span className="mt-1 font-medium text-tinta-2">{t.title}</span>
                <span className="mt-2 text-sm text-tinta-2">{t.summary}</span>
                {next && (
                  <span className="mt-3 text-sm text-tinta-3">
                    Próximo plazo ({next.period}): <time dateTime={next.date}>{formatDate(next.date)}</time>
                  </span>
                )}
                {t.deadlineNote && <span className="mt-3 text-sm text-tinta-3">{t.deadlineNote}</span>}
              </Link>
            </li>
          );
        })}
      </ul>
      <section className="prosa mt-12">
        <h2>Qué modelos presenta un autónomo</h2>
        <p>
          Depende de tu actividad. Todo empieza con el alta censal, el <Link href="/modelos/modelo-036/">modelo 036</Link>. Después, lo habitual en estimación directa es el 303 (IVA) y el 130 (IRPF) cada trimestre, y en enero el 390; si tributas por módulos, en lugar del 130 presentas el <Link href="/modelos/modelo-131/">modelo 131</Link>. Si contratas trabajadores o pagas a profesionales que te facturan con retención, se suman el 111 y su resumen anual, el 190; si alquilas un local, el 115 y el 180; y en febrero, el 347 si superas el umbral con algún cliente o proveedor.
        </p>
        <p>
          Para ver cómo encajan todos estos pagos en el año, lee <Link href="/autonomos/impuestos/">qué impuestos paga un autónomo</Link>; y para saber qué reduce tu rendimiento en estimación directa, los <Link href="/gastos-deducibles-autonomos/">gastos deducibles de un autónomo</Link>. Si un término no te suena, el <Link href="/glosario/">glosario fiscal</Link> lo explica en pocas líneas.
        </p>
        <p>
          En el <Link href="/calendario-fiscal/">calendario fiscal</Link> marcas lo que aplica a tu actividad y ves solo tus plazos, con la opción de añadirlos a tu agenda.
        </p>
      </section>
    </div>
  );
}
