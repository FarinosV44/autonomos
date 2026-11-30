import { calculateAutonomoNetIncome, ENGINE_VERSION } from "@cuadra/tax-engine";
import type { Metadata } from "next";
import Link from "next/link";
import { InvoiceSplit } from "@/components/home/InvoiceSplit";
import { SiteLink } from "@/components/layout/SiteLink";
import { Isotipo } from "@/components/brand/Logo";
import { JsonLd } from "@/components/seo/JsonLd";
import { PLANS, PRICING_APPROVED } from "@/content/pricing";
import { SITE } from "@/content/site";
import { TOOLS, toolPath } from "@/content/tools";
import { formatEur } from "@/lib/format";

export const metadata: Metadata = {
  title: { absolute: "Asesoría Fiscal Digital · Impuestos de autónomos, bajo control" },
  alternates: { canonical: "/" },
};

const QUESTIONS = [
  { q: "¿Cuánto estoy ganando?", a: "Tu beneficio real del mes y del año, con ingresos y gastos ya clasificados.", href: "/calculadora-autonomos/" },
  { q: "¿Cuánto voy a pagar?", a: "El 303, el 130 y la renta estimados con los datos que ya tienes, no al final del trimestre.", href: "/modelos/modelo-303/" },
  { q: "¿Cuánto debo apartar?", a: "La parte de tu cuenta que es de Hacienda, recalculada con cada factura.", href: "/cuanto-reservar-para-hacienda/" },
  { q: "¿Qué tengo pendiente?", a: "Tus plazos con fecha e importe, y en tu calendario con un clic. Los avisos automáticos llegan pronto.", href: "/calendario-fiscal/" },
  { q: "¿Puedo pagar menos legalmente?", a: "Gastos que se te escapan, cambio de tramo, autónomo o sociedad: con números, no con trucos.", href: "/autonomo-o-sociedad-limitada/" },
];

const FAQ = [
  { q: "¿Las calculadoras son realmente gratis?", a: "Sí, y no piden registro. Se ejecutan en tu navegador con el mismo motor fiscal que usa la plataforma." },
  { q: "¿Presentáis los impuestos por mí?", a: "En el plan con asesor, un profesional revisa y presenta tus trimestrales cuando tú lo autorizas. Nunca mostramos una declaración como presentada sin el justificante de la Agencia Tributaria." },
  { q: "¿De dónde salen los cálculos?", a: "De un motor fiscal determinista y versionado. Cada regla cita su norma (BOE, AEAT, Seguridad Social) y cada resultado enseña su desglose, sus hipótesis y lo que no incluye." },
  { q: "¿Usáis inteligencia artificial?", a: "La estamos incorporando para leer facturas y responder dudas citando fuentes; llega en la próxima fase. Los importes nunca los inventará una IA: los calcula el motor fiscal." },
  { q: "¿Qué pasa con mis datos?", a: "Tus documentos se guardan cifrados, en almacenamiento privado y con acceso solo para ti y, cuando contrates un servicio, para el profesional que lo lleve. No los usamos para entrenar modelos." },
];

export default function Home() {
  const featured = ["calculadora-autonomos", "cuota-autonomos", "calculadora-iva", "modelo-130", "cuanto-facturar-autonomo", "autonomo-o-sociedad-limitada", "simulador-irpf", "calculadora-sueldo-neto"]
    .map((s) => TOOLS.find((t) => t.slug === s)!)
    .filter(Boolean);

  return (
    <>
      <JsonLd
        data={[
          { "@context": "https://schema.org", "@type": "Organization", name: SITE.brand, url: SITE.url, logo: `${SITE.url}/icons/512`, email: SITE.contact.email, telephone: SITE.contact.phoneIntl, contactPoint: { "@type": "ContactPoint", contactType: "customer service", email: SITE.contact.email, telephone: SITE.contact.phoneIntl, areaServed: "ES", availableLanguage: "es" } },
          { "@context": "https://schema.org", "@type": "WebSite", name: SITE.brand, url: SITE.url, inLanguage: "es-ES" },
          { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: FAQ.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })) },
        ]}
      />

      {/* Hero */}
      <section className="mx-auto grid max-w-6xl items-center gap-10 px-4 pb-16 pt-10 sm:px-6 lg:grid-cols-[1fr_1.05fr] lg:gap-14 lg:pt-20">
        <div>
          <h1 className="text-[2.6rem] font-[780] leading-[1.02] tracking-[-0.04em] sm:text-6xl lg:text-[4.25rem]">Tus impuestos, bajo control.</h1>
          <p className="mt-5 max-w-xl text-lg text-tinta-2 sm:text-xl">
            La asesoría fiscal online que te enseña, con cada factura, qué parte es tuya y qué parte es de Hacienda. Sin sustos en abril, julio, octubre ni enero.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <SiteLink href="/registro/" className="btn btn-primario px-5">
              Empezar gratis
            </SiteLink>
            <Link href="/herramientas/" className="btn btn-secundario px-5">
              Ver calculadoras
            </Link>
          </div>
          <p className="mt-4 text-sm text-tinta-3">Sin tarjeta. Sin permanencia. Las calculadoras no necesitan registro.</p>
        </div>
        <InvoiceSplit />
      </section>

      {/* Cinco preguntas */}
      <section className="border-y border-linea bg-blanco">
        <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
          <h2 className="max-w-2xl text-3xl font-[750] sm:text-4xl">Cinco preguntas que deberías poder responder en cinco segundos</h2>
          <ul className="mt-10 grid gap-px overflow-hidden rounded-lg border border-linea bg-linea sm:grid-cols-2 lg:grid-cols-5">
            {QUESTIONS.map((x) => (
              <li key={x.q} className="bg-blanco">
                <Link href={x.href} className="block h-full p-5 hover:bg-papel">
                  <p className="text-lg font-semibold leading-snug">{x.q}</p>
                  <p className="mt-2 text-tinta-2">{x.a}</p>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Calculadoras */}
      <section className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="max-w-2xl">
            <h2 className="text-3xl font-[750] sm:text-4xl">Calculadoras gratuitas, con la normativa de 2026</h2>
            <p className="mt-3 text-lg text-tinta-2">Cada resultado enseña de dónde sale, qué norma aplica y qué no tiene en cuenta.</p>
          </div>
          <Link href="/herramientas/" className="font-semibold text-cuadra underline-offset-4 hover:underline">
            Todas las calculadoras
          </Link>
        </div>
        <ul className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {featured.map((t) => (
            <li key={t.slug}>
              <Link href={toolPath(t.slug)} className="flex h-full flex-col rounded-lg border border-linea bg-blanco p-5 transition-colors hover:border-cuadra">
                <span className="font-semibold">{t.title}</span>
                <span className="mt-2 line-clamp-3 text-sm text-tinta-2">{t.lead}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {/* Cómo funciona: es una secuencia real */}
      <section className="border-y border-linea bg-tinta text-white">
        <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
          <h2 className="max-w-2xl text-3xl font-[750] sm:text-4xl">Del primer cálculo a tu trimestre presentado</h2>
          <ol className="mt-12 grid gap-10 md:grid-cols-3">
            {[
              { t: "Calcula", d: "Usa las calculadoras sin registrarte. Si te sirve, crea tu cuenta gratuita y lleva tus cifras con tus facturas reales." },
              { t: "Sube tus facturas", d: "Regístralas en tu cuenta en un minuto. Muy pronto bastará con una foto o reenviarlas: leeremos importes, IVA y retenciones y te pediremos confirmación cuando algo no cuadre." },
              { t: "Revisa y presenta", d: "Cada trimestre tienes el borrador del 303 y del 130. Lo presentas tú o lo revisa y presenta un profesional con tu autorización." },
            ].map((s, i) => (
              <li key={s.t} className="border-t border-white/20 pt-5">
                <Isotipo size={30} quarter={(i + 1) as 1 | 2 | 3} className="[&_rect]:stroke-[#7fc1ae] [&_rect[fill='var(--color-cuadra)']]:fill-[#7fc1ae]" />
                <p className="mt-4 text-xl font-semibold">{s.t}</p>
                <p className="mt-2 text-white/75">{s.d}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* IA */}
      <section className="mx-auto grid max-w-6xl gap-10 px-4 py-20 sm:px-6 lg:grid-cols-2 lg:items-center">
        <div>
          <h2 className="text-3xl font-[750] sm:text-4xl">Pregúntale a tu IA. Los números los pone nuestro motor fiscal.</h2>
          <p className="mt-4 text-lg text-tinta-2">
            Conecta nuestro servidor MCP a Claude, ChatGPT o Cursor. Tu asistente explica; nuestras calculadoras ponen los números, con las mismas reglas y el mismo resultado que en esta web.
          </p>
          <Link href="/mcp/" className="btn btn-secundario mt-6">
            Cómo conectarlo
          </Link>
        </div>
        <figure className="rounded-lg border border-linea bg-blanco p-5 text-[0.95rem]">
          <p className="text-tinta-2">
            <span className="font-semibold text-tinta">Tú:</span> Facturo unos 45.000 € al año como programador en Valencia y gasto 3.000 €. ¿Cuánto me queda al mes?
          </p>
          <p className="mt-3 text-tinta-3">Herramienta usada: calculate_autonomo_net_income · motor {ENGINE_VERSION} · reglas 2026</p>
          <p className="mt-3 text-tinta-2">
            <span className="font-semibold text-tinta">Asistente:</span> Según la calculadora de Asesoría Fiscal Digital, tu neto rondaría los {formatEur(calcExample(), true)} al mes, después de la cuota de autónomos y el IRPF. Te explico el desglose…
          </p>
        </figure>
      </section>

      {/* Precios */}
      <section className="border-y border-linea bg-blanco">
        <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
          <h2 className="text-3xl font-[750] sm:text-4xl">Precios claros, sin permanencia</h2>
          <p className="mt-3 max-w-2xl text-lg text-tinta-2">Pagas al mes y cancelas cuando quieras desde tu cuenta. Los precios no incluyen IVA.</p>
          {!PRICING_APPROVED && <p className="mt-2 text-sm text-hacienda-fuerte">Precios en validación: no se realizará ningún cobro hasta el lanzamiento.</p>}
          <ul className="mt-10 grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            {PLANS.map((p) => (
              <li key={p.id} className={`flex flex-col rounded-lg border bg-papel p-6 ${p.highlighted ? "border-cuadra ring-1 ring-cuadra" : "border-linea"}`}>
                <p className="text-lg font-semibold">{p.name}</p>
                <p className="mt-2">
                  {p.fromPrice && <span className="text-sm text-tinta-2">desde </span>}
                  <span className="cifra text-3xl font-[750]">{p.monthly === 0 ? "0 €" : formatEur(p.monthly)}</span>
                  <span className="text-tinta-2">/mes</span>
                </p>
                <p className="mt-2 text-sm text-tinta-2">{p.description}</p>
                <ul className="mt-5 space-y-2 text-sm">
                  {p.features.map((f) => (
                    <li key={f} className="flex gap-2">
                      <span aria-hidden className="mt-1.5 size-2 shrink-0 rounded-sm bg-cuadra" />
                      {f}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
          <SiteLink href="/precios/" className="mt-8 inline-block font-semibold text-cuadra underline-offset-4 hover:underline">
            Comparar planes y servicios puntuales
          </SiteLink>
        </div>
      </section>

      {/* Lo que no hacemos */}
      <section className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
        <h2 className="text-3xl font-[750] sm:text-4xl">Lo que nunca vas a ver aquí</h2>
        <ul className="mt-8 grid gap-6 md:grid-cols-2">
          {[
            ["Cifras inventadas", "Ni testimonios, ni ahorros medios de marketing. Cada importe sale de un cálculo que puedes revisar."],
            ["Declaraciones presentadas sin tu permiso", "Nada se presenta sin tu autorización expresa, y nada se marca como presentado sin justificante oficial."],
            ["Tus datos entrenando modelos", "Tus documentos son tuyos. No los usamos para entrenar inteligencia artificial."],
            ["Trampas para darte de baja", "Cuando abramos los planes de pago, cancelarás desde tu cuenta, sin llamadas ni permanencia, y podrás llevarte tus datos."],
          ].map(([t, d]) => (
            <li key={t} className="border-l-2 border-cuadra pl-4">
              <p className="text-lg font-semibold">{t}</p>
              <p className="mt-1 text-tinta-2">{d}</p>
            </li>
          ))}
        </ul>
      </section>

      {/* FAQ */}
      <section className="border-t border-linea bg-blanco">
        <div className="mx-auto max-w-3xl px-4 py-20 sm:px-6">
          <h2 className="text-3xl font-[750] sm:text-4xl">Preguntas frecuentes</h2>
          <div className="mt-8 divide-y divide-linea border-y border-linea">
            {FAQ.map((f) => (
              <details key={f.q} className="group py-4">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-lg font-semibold">
                  {f.q}
                  <span aria-hidden className="text-tinta-3 transition-transform group-open:rotate-45">+</span>
                </summary>
                <p className="mt-2 text-tinta-2">{f.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}

function calcExample() {
  return calculateAutonomoNetIncome({ annualRevenue: 45000, annualExpenses: 3000, region: "valencia" }).result.netIncomeMonthly;
}
