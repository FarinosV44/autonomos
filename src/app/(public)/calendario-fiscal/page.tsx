import { CALENDAR_VERSION, SOURCES } from "@cuadra/tax-engine";
import type { Metadata } from "next";
import Link from "next/link";
import { AdvisorCta } from "@/components/advisory/AdvisorCta";
import { Breadcrumbs } from "@/components/content/Sections";
import { JsonLd } from "@/components/seo/JsonLd";
import { breadcrumbLd, datasetLd } from "@/components/seo/structured-data";
import { TaxCalendar } from "@/components/tools/TaxCalendar";
import { TOOL_SERVICE } from "@/content/advisor";
import { SITE } from "@/content/site";
import { MODEL_TOOLS, toolPath } from "@/content/tools";

export const metadata: Metadata = {
  title: { absolute: "Calendario fiscal 2027 para autónomos con todos los plazos" },
  description: "Calendario fiscal del contribuyente 2027 personalizado: fechas del 303, 130, 111, 115, 390, 190, 347 y la renta. Descárgalo para tu agenda.",
  alternates: { canonical: "/calendario-fiscal/", types: { "text/markdown": "/calendario-fiscal.md" } },
};

const crumbs = [
  { href: "/", label: "Inicio" },
  { href: "/calendario-fiscal/", label: "Calendario fiscal" },
];

export default function Page() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
      <JsonLd
        data={[
          breadcrumbLd(crumbs),
          datasetLd({
            name: "Calendario fiscal de autónomos y sociedades en España",
            description:
              "Fechas límite de presentación de los modelos 303, 130, 131, 111, 115, 349, 390, 190, 180, 347, 200, 202 y de la renta, trasladadas al siguiente día hábil si caen en sábado, domingo o festivo nacional.",
            path: "/calendario-fiscal/",
            updatedAt: "2026-11-30",
            keywords: ["calendario fiscal", "autónomos", "plazos AEAT", "modelo 303", "modelo 130"],
            extra: {
              version: CALENDAR_VERSION,
              temporalCoverage: "2025/2027",
              isBasedOn: SOURCES.AEAT_CALENDARIO.url,
              // Los datos se sirven por la API (POST /v1/tools/tax-calendar) y el MCP (get_tax_calendar).
              subjectOf: { "@type": "WebAPI", name: `${SITE.brand} · API fiscal`, documentation: `${SITE.url}/developers/` },
            },
          }),
        ]}
      />
      <Breadcrumbs crumbs={crumbs} />
      <h1 className="mt-6 text-4xl font-[750] sm:text-5xl">Calendario fiscal personalizado</h1>
      <p className="mt-4 max-w-2xl text-lg text-tinta-2">
        Marca lo que aplica a tu actividad y verás solo los plazos que te tocan, con una explicación de cada modelo. Descárgalo y te aparecerán en el móvil.
      </p>
      <div className="mt-10">
        <TaxCalendar />
        <AdvisorCta servicio={TOOL_SERVICE["calendario-fiscal"]} className="mt-8" />
      </div>
      <section className="prosa mt-16" aria-labelledby="calendario-modelos">
        <h2 id="calendario-modelos">Prepara cada modelo con su calculadora</h2>
        <p>
          Los modelos más habituales tienen su guía con las casillas, quién está obligado y una calculadora para preparar las cifras. Ve a la de tu modelo o consulta el <Link href="/modelos/">listado de modelos de Hacienda</Link>.
        </p>
        <ul>
          {MODEL_TOOLS().map((t) => (
            <li key={t.slug}>
              <Link href={toolPath(t.slug)}>{t.title}</Link>
            </li>
          ))}
          <li>
            <Link href="/modelos/modelo-036/">Modelo 036: alta, modificación y baja censal</Link>
          </li>
        </ul>
      </section>
    </div>
  );
}
