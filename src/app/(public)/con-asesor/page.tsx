import type { Metadata } from "next";
import { AdvisoryRequestForm } from "@/components/advisory/AdvisoryRequestForm";
import { ProfessionalProviderDetails } from "@/components/content/ProfessionalProvider";
import { SisterText } from "@/components/content/SisterReferral";
import { SiteLink } from "@/components/layout/SiteLink";
import { getPlan, priceBreakdown } from "@/content/pricing";
import { PROFESSIONAL_PROVIDER } from "@/content/provider";
import { AEAT_FILING_NOTE, SOCIAL_SECURITY_NOTE } from "@/content/services";
import { formatEur } from "@/lib/format";

export const metadata: Metadata = {
  title: "Solicitar el servicio Con asesor",
  description: "Solicita el plan Con asesor o un servicio profesional: te respondemos en 24 horas laborables y se contrata con hoja de encargo de Praetoria Abogados.",
  alternates: { canonical: "/con-asesor/" },
  // Página de conversión (formulario): fuera del índice y del catálogo; la búsqueda comercial la cubren /precios/ y /gestoria-autonomos/.
  robots: { index: false },
};

// CSP estricta con nonce (src/lib/security/csp.ts): se pinta por petición.
export const dynamic = "force-dynamic";

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v.slice(0, 60) : "");

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const plan = getPlan("profesional");
  const p = PROFESSIONAL_PROVIDER;
  const steps = [
    { t: "Envías la solicitud", d: "Nos dices qué necesitas. No tiene coste ni te compromete." },
    { t: `Te respondemos en ${p.responseTime}`, d: `Te ofrecemos una primera consulta gratuita de ${p.freeConsultation.minutes} minutos para entender tu caso y confirmamos el nivel o el presupuesto cerrado.` },
    { t: "Hoja de encargo", d: "Te enviamos la hoja de encargo con el alcance, los honorarios y las condiciones. La revisas con calma." },
    { t: "Aceptas y pagas", d: "Con la hoja aceptada te enviamos el enlace de pago y empezamos. Sin permanencia." },
  ];
  return (
    <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
      <nav aria-label="Migas de pan" className="mb-6 text-sm text-tinta-3">
        <ol className="flex flex-wrap gap-1">
          <li className="flex items-center gap-1">
            <a href="/" className="hover:text-tinta">Inicio</a>
          </li>
          <li className="flex items-center gap-1">
            <span aria-hidden>/</span>
            <SiteLink href="/precios/" className="hover:text-tinta">Precios</SiteLink>
          </li>
          <li className="flex items-center gap-1">
            <span aria-hidden>/</span>
            <span aria-current="page">Con asesor</span>
          </li>
        </ol>
      </nav>
      <h1 className="max-w-3xl text-4xl font-[750] sm:text-5xl">Solicita el servicio Con asesor</h1>
      <p className="mt-4 max-w-2xl text-lg text-tinta-2">
        Un abogado revisa y presenta tus impuestos con tu autorización. Las herramientas de la plataforma las sigues usando tú; el servicio profesional lo presta {p.name}, {p.relation}.
      </p>
      <p data-testid="free-consultation" className="mt-4 inline-flex max-w-2xl rounded-md border border-cuadra/30 bg-cuadra-claro px-3 py-2 text-tinta">
        <span>
          <strong className="font-semibold">{p.freeConsultation.short}.</strong> {p.freeConsultation.detail}
        </span>
      </p>

      <div className="mt-10 grid gap-10 lg:grid-cols-[0.9fr_1.1fr] lg:gap-12">
        <div className="space-y-8">
          <section aria-labelledby="h-niveles">
            <h2 id="h-niveles" className="text-2xl font-[700]">Niveles y honorarios</h2>
            <ul className="mt-4 space-y-3">
              {plan.tiers?.map((t) => (
                <li key={t.id} className="rounded-lg border border-linea bg-blanco p-4">
                  <p className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="text-lg font-semibold">{t.name}</span>
                    <span>
                      <span className="cifra font-semibold">{formatEur(t.monthly)}</span> al mes + IVA
                      <span className="block text-right text-xs text-tinta-3">{formatEur(priceBreakdown(t.monthly).total)} con IVA</span>
                    </span>
                  </p>
                  <p className="mt-1 text-sm text-tinta-2">{t.summary}</p>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-sm text-tinta-2">
              Incluye todas las herramientas del plan Pro. Los servicios puntuales (renta, requerimientos, recursos, alta o baja, constitución de una SL) van con presupuesto cerrado antes de empezar.{" "}
              <SiteLink href="/servicios/" className="font-semibold text-cuadra underline underline-offset-4">Ver los servicios</SiteLink>.
            </p>
            <p className="mt-2 text-sm text-tinta-2">
              {AEAT_FILING_NOTE} {SOCIAL_SECURITY_NOTE}
            </p>
          </section>

          <section aria-labelledby="h-pasos">
            <h2 id="h-pasos" className="text-2xl font-[700]">Cómo se contrata</h2>
            <ol className="mt-4 space-y-4">
              {steps.map((s, i) => (
                <li key={s.t} className="flex gap-3">
                  <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-full bg-cuadra-claro font-semibold text-cuadra-oscuro">{i + 1}</span>
                  <div>
                    <p className="font-semibold">{s.t}</p>
                    <p className="text-sm text-tinta-2">{s.d}</p>
                  </div>
                </li>
              ))}
            </ol>
            <p className="mt-4 text-sm text-tinta-2">
              El cobro del servicio profesional no pasa por el pago automático de la web: se hace con el enlace que te enviamos tras aceptar la hoja de encargo.{" "}
              <SiteLink href="/con-asesor/hoja-de-encargo/" className="font-semibold text-cuadra underline underline-offset-4">Lee la hoja de encargo modelo</SiteLink>.
            </p>
          </section>

          <section aria-labelledby="h-prestador" className="rounded-xl border border-linea bg-blanco p-5">
            <h2 id="h-prestador" className="text-xl font-[700]">Quién presta el servicio</h2>
            <p className="mt-2 text-sm text-tinta-2">
              La plataforma y sus herramientas son del titular indicado en el{" "}
              <a href="/legal/aviso-legal/" className="font-semibold text-cuadra underline underline-offset-4">aviso legal</a>. El servicio profesional lo presta:
            </p>
            <div className="mt-4">
              <ProfessionalProviderDetails headingId="h-prestador" compact />
            </div>
          </section>
        </div>

        <section aria-labelledby="h-solicitud" id="solicitud" className="formulario-tarjeta scroll-mt-24 self-start">
          <h2 id="h-solicitud" className="text-2xl font-[750]">Tu solicitud</h2>
          <p className="mt-1 text-tinta-2">Te respondemos en {p.responseTime}.</p>
          <div className="mt-6">
            <AdvisoryRequestForm initialTier={one(sp.nivel)} initialService={one(sp.servicio)} />
          </div>
          {/* Derivación con necesidad real (BUSINESS-SCOPE: formularios de servicio), en una línea y sin datos personales. */}
          <p className="mt-6 text-sm text-tinta-2">
            <SisterText context="con-asesor" text="¿Vendes a otros países de la UE, en Amazon o necesitas OSS o IOSS? Eso lo lleva nuestro despacho hermano European Commerce Compliance." />
          </p>
        </section>
      </div>
    </div>
  );
}
