import type { Metadata } from "next";
import Link from "next/link";
import { GUIDES, guidePath } from "@/content/guides";
import { SERVICES } from "@/content/services";
import { SisterReferral } from "@/components/content/SisterReferral";
import { SiteLink } from "@/components/layout/SiteLink";
import { PROFESSIONAL_PROVIDER } from "@/content/provider";
import { formatEur } from "@/lib/format";

export const metadata: Metadata = {
  title: { absolute: "Servicios fiscales para autónomos con precio cerrado" },
  description: "Alta de autónomo, trimestrales, declaración de la renta, requerimientos de Hacienda, recursos, planificación fiscal y constitución de sociedades.",
  alternates: { canonical: "/servicios/" },
};

export default function Page() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
      <h1 className="text-4xl font-[750] sm:text-5xl">Servicios profesionales</h1>
      <p className="mt-4 max-w-2xl text-lg text-tinta-2">
        Cuando la calculadora no basta, una persona revisa tu caso. Sabes el alcance, los documentos necesarios y el precio antes de empezar.
      </p>
      <p className="mt-4 max-w-2xl rounded-md border border-linea bg-blanco p-3 text-tinta-2">
        Los presta {PROFESSIONAL_PROVIDER.name}, {PROFESSIONAL_PROVIDER.relation}: {PROFESSIONAL_PROVIDER.professional}. Pides presupuesto, te respondemos en {PROFESSIONAL_PROVIDER.responseTime} y trabajamos con hoja de encargo.{" "}
        <SiteLink href="/con-asesor/hoja-de-encargo/" className="font-semibold text-cuadra underline underline-offset-4">Ver la hoja de encargo modelo</SiteLink>.
      </p>
      <ul className="mt-10 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {SERVICES.map((s) => (
          <li key={s.id} className="flex flex-col rounded-lg border border-linea bg-blanco p-6">
            <h2 className="text-lg font-semibold">{s.name}</h2>
            <p className="mt-2 text-tinta-2">{s.summary}</p>
            <p className="mt-4 text-sm font-medium">Incluye</p>
            <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-tinta-2">
              {s.scope.map((x) => <li key={x}>{x}</li>)}
            </ul>
            <p className="mt-4 text-sm font-medium">Necesitarás</p>
            <p className="text-sm text-tinta-2">{s.documents.join(", ")}.</p>
            {GUIDES.filter((g) => g.serviceId === s.id).map((g) => (
              <Link key={g.slug} href={guidePath(g.slug)} className="mt-4 text-sm font-medium text-cuadra underline underline-offset-4">
                Guía: {g.h1.toLowerCase()}
              </Link>
            ))}
            {s.note && <p className="mt-4 text-sm text-tinta-2">{s.note}</p>}
            {s.firmCta && (
              <a href={`${PROFESSIONAL_PROVIDER.web}${s.firmCta.path}`} className="mt-3 text-sm font-medium text-cuadra underline underline-offset-4" data-testid="firm-cta">
                {s.firmCta.label}
              </a>
            )}
            <p className="mt-auto pt-5 font-semibold">{s.price ? `${formatEur(s.price)} + IVA` : "Presupuesto cerrado antes de empezar"}</p>
            {s.active && (
              <SiteLink href={`/con-asesor/?servicio=${s.id}#solicitud`} className="btn btn-secundario mt-4" aria-label={`Solicitar presupuesto: ${s.name}`}>
                Solicitar presupuesto
              </SiteLink>
            )}
          </li>
        ))}
      </ul>
      <SisterReferral context="servicios" className="mt-10 max-w-3xl" />
    </div>
  );
}
