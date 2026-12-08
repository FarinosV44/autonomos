import type { Metadata } from "next";
import Link from "next/link";
import { STATIC_PAGES } from "@/content/catalog";
import { TOOLS, isNewTool, toolPath } from "@/content/tools";

/** La etiqueta «Nuevo» depende de la fecha (isNewTool): se regenera a diario para que caduque sin volver a desplegar. */
export const revalidate = 86400;

export const metadata: Metadata = {
  title: { absolute: STATIC_PAGES.herramientas.title },
  description: STATIC_PAGES.herramientas.description,
  alternates: { canonical: "/herramientas/" },
};

const GROUPS = [
  { id: "autonomos", title: "Para autónomos" },
  { id: "personal", title: "Fiscalidad personal" },
  { id: "empresa", title: "Empresa y sociedades" },
] as const;

export default function Page() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
      <h1 className="text-4xl font-[750] sm:text-5xl">Calculadoras fiscales</h1>
      <p className="mt-4 max-w-2xl text-lg text-tinta-2">
        Gratis, sin registro y con la normativa vigente. Cada una enseña el desglose, las fuentes oficiales y lo que no tiene en cuenta.
      </p>
      {GROUPS.map((g) => {
        // Las nuevas (addedAt reciente) primero, con la etiqueta «Nuevo»; el resto en el orden del catálogo.
        const tools = TOOLS.filter((t) => t.category === g.id).sort((a, b) => Number(isNewTool(b)) - Number(isNewTool(a)));
        return (
          <section key={g.id} className="mt-12">
            <h2 className="text-2xl font-[700]">{g.title}</h2>
            <ul className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {tools.map((t) => (
                <li key={t.slug}>
                  <Link href={toolPath(t.slug)} className="flex h-full flex-col rounded-lg border border-linea bg-blanco p-5 transition-colors hover:border-cuadra">
                    <span className="flex flex-wrap items-center gap-2 font-semibold">
                      {t.title}
                      {isNewTool(t) && <span className="etiqueta-estado" data-testid="tool-new-badge">Nuevo</span>}
                    </span>
                    <span className="mt-2 text-sm text-tinta-2">{t.lead}</span>
                  </Link>
                </li>
              ))}
              {g.id === "autonomos" && (
                <li>
                  <Link href="/modelos/" className="flex h-full flex-col rounded-lg border border-linea bg-blanco p-5 transition-colors hover:border-cuadra">
                    <span className="font-semibold">Modelos de Hacienda</span>
                    <span className="mt-2 text-sm text-tinta-2">Qué es cada modelo (111, 115, 130, 303, 347, 390), cuándo vence y cómo prepararlo.</span>
                  </Link>
                </li>
              )}
              {g.id === "autonomos" && (
                <li>
                  <Link href="/decisiones-autonomo-2027/" className="flex h-full flex-col rounded-lg border border-linea bg-blanco p-5 transition-colors hover:border-cuadra">
                    <span className="font-semibold">Decisiones fiscales de 2027</span>
                    <span className="mt-2 text-sm text-tinta-2">IVA anual, pago fraccionado al 19 %, módulos o SL según el RDL 43/2026, con tus cifras y sus plazos.</span>
                  </Link>
                </li>
              )}
              {g.id === "autonomos" && (
                <li>
                  <Link href="/calculadora-amortizacion/" className="flex h-full flex-col rounded-lg border border-linea bg-blanco p-5 transition-colors hover:border-cuadra">
                    <span className="font-semibold">Amortización de un bien</span>
                    <span className="mt-2 text-sm text-tinta-2">Compras un ordenador, un mueble o un coche: cuánto deduces este año y los siguientes, año a año.</span>
                  </Link>
                </li>
              )}
              {g.id === "autonomos" && (
                <li>
                  <Link href="/renta-autonomo/" className="flex h-full flex-col rounded-lg border border-linea bg-blanco p-5 transition-colors hover:border-cuadra">
                    <span className="font-semibold">La renta del autónomo</span>
                    <span className="mt-2 text-sm text-tinta-2">Cómo se calcula tu declaración: rendimiento neto, retenciones y pagos del 130.</span>
                  </Link>
                </li>
              )}
              {g.id === "autonomos" && (
                <li>
                  <Link href="/calendario-fiscal/" className="flex h-full flex-col rounded-lg border border-linea bg-blanco p-5 transition-colors hover:border-cuadra">
                    <span className="font-semibold">Calendario fiscal</span>
                    <span className="mt-2 text-sm text-tinta-2">Tus plazos del año según lo que presentas, para añadir a tu agenda.</span>
                  </Link>
                </li>
              )}
            </ul>
          </section>
        );
      })}
      <section className="mt-16 rounded-lg border border-linea bg-blanco p-6">
        <h2 className="text-xl font-semibold">Próximas calculadoras</h2>
        <p className="mt-2 text-tinta-2">
          Estamos preparando amortizaciones, pluriactividad, indemnización por despido, dividendos y franquicia de IVA. Solo las publicamos cuando el cálculo está verificado.
        </p>
      </section>
    </div>
  );
}
