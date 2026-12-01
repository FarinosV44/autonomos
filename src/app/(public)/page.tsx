import { ENGINE_VERSION } from "@cuadra/tax-engine";
import type { Metadata } from "next";
import Image from "next/image";
import { Isotipo } from "@/components/brand/Logo";
import { HeroVisual, type HeroExample } from "@/components/home/HeroVisual";
import { InvoiceSplit } from "@/components/home/InvoiceSplit";
import { SituationExplorer } from "@/components/home/SituationExplorer";
import { JsonLd } from "@/components/seo/JsonLd";
import { SiteLink } from "@/components/layout/SiteLink";
import { Icon } from "@/components/ui/Icon";
import { STATIC_PAGES } from "@/content/catalog";
import { PLANS, PRICING_APPROVED } from "@/content/pricing";
import { SITE } from "@/content/site";
import { TOOLS, toolPath } from "@/content/tools";
import { formatEur, formatEurGrouped } from "@/lib/format";
import { HOME_EXAMPLE, homeExample } from "@/lib/home-example";

const HOME = STATIC_PAGES.inicio;

export const metadata: Metadata = {
  title: { absolute: HOME.title },
  description: HOME.description,
  alternates: { canonical: "/" },
};

// Los próximos plazos de la ficha del hero dependen de la fecha.
export const revalidate = 86400;

const digital = PLANS.find((p) => p.id === "digital")!;
const PRICE_FROM = formatEur(digital.monthly);

const QUESTIONS = [
  { q: "¿Cuánto estoy ganando?", a: "Tu beneficio real del mes y del año, con ingresos y gastos ya clasificados.", href: "/calculadora-autonomos/" },
  { q: "¿Cuánto voy a pagar?", a: "El 303, el 130 y la renta estimados con los datos que ya tienes, no al final del trimestre.", href: "/modelos/modelo-303/" },
  { q: "¿Cuánto debo apartar?", a: "La parte de tu cuenta que es de Hacienda, recalculada con cada factura.", href: "/cuanto-reservar-para-hacienda/" },
  { q: "¿Qué tengo pendiente?", a: "Tus plazos con fecha e importe estimado, y en tu calendario con un clic.", href: "/calendario-fiscal/" },
  { q: "¿Puedo pagar menos legalmente?", a: "Gastos que se te escapan, cambio de tramo, autónomo o sociedad: con números, no con trucos.", href: "/autonomo-o-sociedad-limitada/" },
];

const TRUST: Array<{ title: string; text: string }> = [
  { title: "Fuentes oficiales", text: "Cada regla cita su norma: BOE, Agencia Tributaria y Seguridad Social." },
  { title: "Motor determinista", text: `Mismos datos, mismo resultado. Motor fiscal versionado (${ENGINE_VERSION}).` },
  { title: "Sin cifras inventadas", text: "Ni testimonios ni ahorros medios de marketing. Todo se puede revisar." },
  { title: "Tus datos son tuyos", text: "Almacenamiento privado y cifrado. No entrenamos modelos con tus documentos." },
];

const UPCOMING = [
  { title: "Lectura automática de facturas", text: "Una foto o un reenvío y leemos importes, IVA y retenciones. Te pedimos confirmación cuando algo no cuadre." },
];

// Misma tarjeta en toda la portada: borde fino, esquinas poco redondeadas y sin sombra.
const CARD = "rounded-md border border-linea bg-blanco";

const shortDate = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, d))).replace(/\./g, "");
};

const FAQ = [
  { q: "¿Las calculadoras son realmente gratis?", a: "Sí, y no piden registro. Se ejecutan en tu navegador con el mismo motor fiscal que usa la plataforma." },
  { q: "¿Cuánto cuesta?", a: `Las calculadoras, el calendario fiscal y el registro manual de ingresos y gastos son gratis. Los planes de pago empiezan en ${PRICE_FROM} al mes, sin IVA y sin permanencia${PRICING_APPROVED ? "" : "; los precios están en validación y no se cobra nada hasta el lanzamiento"}.` },
  { q: "¿Presentáis los impuestos por mí?", a: "Hoy no: la plataforma prepara tus cifras y tú presentas en la Agencia Tributaria. La revisión y presentación por un profesional se contratará bajo encargo, tras hablar con nosotros, y todavía no está abierta. Nunca mostramos una declaración como presentada sin el justificante de la Agencia Tributaria." },
  { q: "¿Sirve también para una pyme o una SL?", a: "Para lo básico, sí: comparar autónomo y sociedad limitada, calcular el coste de un trabajador y ordenar los plazos de IVA y retenciones. Todavía no hay calculadora del impuesto de sociedades." },
  { q: "¿De dónde salen los cálculos?", a: "De un motor fiscal determinista y versionado. Cada regla cita su norma (BOE, AEAT, Seguridad Social) y cada resultado enseña su desglose, sus hipótesis y lo que no incluye." },
  { q: "¿Usáis inteligencia artificial?", a: "Sí, en el asistente fiscal de tu cuenta: responde dudas citando fuentes y, cuando hace falta, te pasa con un asesor. Los importes nunca los inventa la IA: los calcula el motor fiscal. La lectura automática de facturas llega en la próxima fase." },
  { q: "¿Qué pasa con mis datos?", a: "Tus documentos se guardan cifrados, en almacenamiento privado y con acceso solo para ti y, cuando contrates un servicio, para el profesional que lo lleve. No los usamos para entrenar modelos." },
];

function Heading({ id, kicker, title, lead, light = false }: { id: string; kicker: string; title: string; lead?: string; light?: boolean }) {
  return (
    <div className="max-w-3xl">
      <p className={`kicker ${light ? "kicker-claro" : ""}`}>{kicker}</p>
      <h2 id={id} className="mt-4 text-3xl font-[700] tracking-[-0.03em] sm:text-[2.5rem] sm:leading-[1.08]">{title}</h2>
      {lead && <p className={`mt-4 text-lg ${light ? "text-white/80" : "text-tinta-2"}`}>{lead}</p>}
    </div>
  );
}

export default function Home() {
  const ex = homeExample();
  const net = formatEurGrouped(ex.netMonthly, true);
  const heroExample: HeroExample = {
    profile: `Autónomo en Valencia: ${formatEurGrouped(HOME_EXAMPLE.annualRevenue, true)} facturados y ${formatEurGrouped(HOME_EXAMPLE.annualExpenses, true)} de gastos al año.`,
    netMonthly: net,
    quarterly130: formatEurGrouped(ex.quarterly130),
    quarterly303: formatEurGrouped(ex.quarterly303),
    engineVersion: ENGINE_VERSION,
    deadlines: ex.deadlines.map((d) => ({ date: shortDate(d.date), period: d.period, models: d.models.join(", ") })),
  };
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
      <section aria-labelledby="hero" className="relative overflow-x-clip">
        <div className="mx-auto grid max-w-6xl items-center gap-12 px-4 pb-24 pt-10 sm:px-6 lg:grid-cols-[1fr_0.9fr] lg:gap-20 lg:pb-32 lg:pt-20">
          <div className="entrada">
            {/* SEO: la keyword principal de la home («asesoría fiscal online para autónomos») va dentro del h1, con el mismo aspecto de antes. */}
            <h1 id="hero">
              <span className="kicker flex leading-[1.55] text-pretty">Asesoría fiscal online para autónomos y pymes</span>
              <span className="sr-only">: </span>
              <span className="mt-5 block text-[2.7rem] font-[760] leading-[1.02] tracking-[-0.045em] sm:text-6xl lg:text-[4.25rem]">Tus impuestos, bajo control.</span>
            </h1>
            <p className="mt-6 max-w-md text-lg text-tinta-2 sm:text-xl">
              Calcula cuánto ganas de verdad, cuánto apartar para Hacienda y qué presentar cada trimestre. Con fuentes oficiales: <strong className="font-semibold text-tinta">calculadoras gratis y planes desde {PRICE_FROM} al mes</strong>.
            </p>
            <div className="mt-9 flex flex-wrap gap-3">
              <SiteLink href="/registro/" className="btn btn-primario btn-lg">
                Empezar gratis
                <Icon name="arrowRight" className="size-5" />
              </SiteLink>
              <SiteLink href="/herramientas/" className="btn btn-secundario btn-lg">
                Ver calculadoras
              </SiteLink>
            </div>
            <p className="mt-5 text-sm text-tinta-2">Sin tarjeta, sin permanencia y con calculadoras sin registro.</p>
          </div>
          <HeroVisual example={heroExample} />
        </div>
      </section>

      {/* Franja de confianza: solo hechos verificables */}
      <section aria-label="Por qué fiarte de los cálculos" className="border-y border-linea bg-blanco">
        <ul className="mx-auto grid max-w-6xl gap-x-10 gap-y-7 px-4 py-12 sm:grid-cols-2 sm:px-6 lg:grid-cols-4">
          {TRUST.map((t) => (
            <li key={t.title}>
              <p className="font-semibold">{t.title}</p>
              <p className="mt-1.5 text-sm text-tinta-2">{t.text}</p>
            </li>
          ))}
        </ul>
      </section>

      {/* ¿Cuál es tu situación? */}
      <section id="situacion" aria-labelledby="h-situacion" className="scroll-mt-24 mx-auto max-w-6xl px-4 py-24 sm:px-6">
        <div className="max-w-3xl">
          <p className="kicker">Para autónomos y pymes</p>
          <h2 id="h-situacion" className="mt-4 text-3xl font-[700] tracking-[-0.03em] sm:text-[2.5rem] sm:leading-[1.08]">¿Cuál es tu situación?</h2>
          <p className="mt-4 text-lg text-tinta-2">Elige la que más se parezca a la tuya y te enseñamos qué te toca, qué modelos suelen aplicar y qué calcular primero.</p>
        </div>
        <div className="mt-10">
          <SituationExplorer />
        </div>
      </section>

      {/* Funciones explicadas */}
      <section aria-labelledby="h-funciones" className="border-y border-linea bg-blanco">
        <div className="mx-auto max-w-6xl px-4 py-24 sm:px-6">
          <Heading id="h-funciones" kicker="Qué hace por ti" title="Cada función, explicada: qué hace, para quién y un ejemplo" lead="Sin jerga y con números reales del motor fiscal. Cada función enlaza a la página donde la puedes usar." />

          {/* 1. Calculadoras */}
          <article className="mt-16 grid items-center gap-10 lg:grid-cols-2 lg:gap-16">
            <div className="relative">
              <Image
                src="/images/escritorio-calculadora.webp"
                alt="Escritorio blanco con una calculadora, una libreta de cuadros con un lápiz verde, gafas y una pequeña planta"
                width={1200}
                height={800}
                sizes="(min-width: 1024px) 560px, 100vw"
                className="relative aspect-[3/2] w-full rounded-md object-cover"
              />
            </div>
            <div>
              <span className="etiqueta-estado">Disponible hoy</span>
              <h3 className="mt-4 text-2xl font-[700] tracking-[-0.02em] sm:text-3xl">Calculadoras con las reglas de 2026</h3>
              <dl className="mt-5 space-y-4">
                <div>
                  <dt className="font-semibold">Qué hace</dt>
                  <dd className="text-tinta-2">Calcula tu neto de autónomo, tu cuota, el IVA, una factura con retención o tu renta con un mismo motor fiscal. Cada resultado enseña su desglose, la norma de la que sale y lo que no incluye.</dd>
                </div>
                <div>
                  <dt className="font-semibold">Para quién</dt>
                  <dd className="text-tinta-2">Autónomos, profesionales y microempresas que quieren saber cuánto ganan antes de decidir.</dd>
                </div>
                <div>
                  <dt className="font-semibold">Ejemplo</dt>
                  <dd className="text-tinta-2">
                    Con 45.000 € facturados al año y 3.000 € de gastos en Valencia, la calculadora estima unos <span className="cifra font-semibold text-cuadra">{net}</span> netos al mes tras la cuota de autónomos y el IRPF.
                  </dd>
                </div>
              </dl>
              <div className="mt-6 flex flex-wrap gap-3">
                <SiteLink href={toolPath("calculadora-autonomos")} className="btn btn-primario">
                  Calcular mi neto
                </SiteLink>
                <SiteLink href="/herramientas/" className="btn btn-secundario">
                  Todas las calculadoras
                </SiteLink>
              </div>
            </div>
          </article>

          {/* 2. Modelos y calendario */}
          <article className="mt-24 grid items-center gap-10 lg:grid-cols-2 lg:gap-16">
            <div className="lg:order-2">
              <span className="etiqueta-estado">Disponible hoy</span>
              <h3 className="mt-4 text-2xl font-[700] tracking-[-0.02em] sm:text-3xl">Modelos de Hacienda y calendario fiscal</h3>
              <dl className="mt-5 space-y-4">
                <div>
                  <dt className="font-semibold">Qué hace</dt>
                  <dd className="text-tinta-2">Simula las cifras del 303, 130, 131, 111, 115 y 390, comprueba el 347, te explica el 036 y te da las fechas de cada plazo, también el 190 y el 180, descargables en tu agenda. Las fechas las calcula el motor, nunca están escritas a mano.</dd>
                </div>
                <div>
                  <dt className="font-semibold">Para quién</dt>
                  <dd className="text-tinta-2">Quien presenta trimestrales y no quiere llegar al último día sin saber cuánto le toca.</dd>
                </div>
                <div>
                  <dt className="font-semibold">Ejemplo</dt>
                  <dd className="text-tinta-2">Un autónomo con IVA y estimación directa presenta cuatro 303 y cuatro 130 al año, y el resumen anual 390 a finales de enero.</dd>
                </div>
              </dl>
              <div className="mt-6 flex flex-wrap gap-3">
                <SiteLink href="/modelos/" className="btn btn-primario">
                  Ver los modelos
                </SiteLink>
                <SiteLink href="/calendario-fiscal/" className="btn btn-secundario">
                  Mi calendario fiscal
                </SiteLink>
              </div>
            </div>
            <ul className="grid gap-3 sm:grid-cols-2 lg:order-1" aria-label="Modelos">
              {[
                { m: "303", t: "IVA", c: "Trimestral", d: "Lo que repercutes menos lo que soportas.", href: toolPath("modelo-303") },
                { m: "130", t: "Pago fraccionado del IRPF", c: "Trimestral", d: "Un adelanto de tu renta en estimación directa.", href: toolPath("modelo-130") },
                { m: "111", t: "Retenciones de trabajadores y profesionales", c: "Trimestral", d: "Lo que retienes en nóminas y a profesionales.", href: toolPath("modelo-111") },
                { m: "115", t: "Retención del alquiler del local", c: "Trimestral", d: "La retención que aplicas al arrendador.", href: toolPath("modelo-115") },
                { m: "131", t: "IRPF en módulos", c: "Trimestral", d: "El pago fraccionado si tributas por módulos.", href: toolPath("modelo-131") },
                { m: "390", t: "Resumen anual del IVA", c: "Anual", d: "Los cuatro trimestres, cuadrados.", href: toolPath("modelo-390") },
                { m: "347", t: "Operaciones con terceros", c: "Anual", d: "Si superas el umbral con algún cliente o proveedor.", href: toolPath("modelo-347") },
                { m: "036", t: "Declaración censal", c: "Guía", d: "El alta, la modificación y la baja en Hacienda.", href: "/modelos/modelo-036/", cta: "Leer la guía" },
              ].map((x) => (
                <li key={x.m}>
                  <SiteLink href={x.href} className={`${CARD} group flex h-full flex-col p-5 transition-colors hover:border-cuadra`}>
                    <span className="flex items-center justify-between">
                      <span className="cifra text-3xl font-[700] tracking-[-0.03em] text-marino">{x.m}</span>
                      <span className="etiqueta-estado">{x.c}</span>
                    </span>
                    <span className="mt-2 font-semibold">{x.t}</span>
                    <span className="mt-1 text-sm text-tinta-2">{x.d}</span>
                    <span className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-cuadra">
                      {x.cta ?? "Simular"} <Icon name="arrowRight" className="size-4 transition-transform group-hover:translate-x-0.5" />
                    </span>
                  </SiteLink>
                </li>
              ))}
            </ul>
          </article>

          {/* 3. Libros registro y gastos deducibles */}
          <article className="mt-24 grid items-start gap-8 border-t border-linea pt-12 lg:grid-cols-[1fr_1.1fr] lg:gap-14">
            <div>
              <span className="etiqueta-estado">Disponible hoy</span>
              <h3 className="mt-4 text-2xl font-[700] tracking-[-0.02em] sm:text-3xl">Libros registro y gastos deducibles</h3>
              <p className="mt-4 text-tinta-2">Anota tus facturas en tu cuenta y descarga el libro registro de ingresos y el de gastos en CSV. Y si dudas de qué puedes deducirte, tienes la guía de gastos deducibles con la norma en cada caso.</p>
              <div className="mt-6 flex flex-wrap gap-3">
                <SiteLink href="/gastos-deducibles-autonomos/" className="btn btn-primario">
                  Leer la guía de gastos deducibles
                </SiteLink>
                <SiteLink href="/registro/" className="btn btn-secundario">
                  Crear mi cuenta
                </SiteLink>
              </div>
            </div>
            <dl className="space-y-4">
              <div>
                <dt className="font-semibold">Qué hace</dt>
                <dd className="text-tinta-2">Reúne las facturas emitidas en el libro registro de ingresos y las recibidas en el de gastos, por periodo, listos para exportar.</dd>
              </div>
              <div>
                <dt className="font-semibold">Para quién</dt>
                <dd className="text-tinta-2">Autónomos en estimación directa que quieren llevar sus libros al día sin hojas de cálculo. La exportación está en el plan Digital ({PRICE_FROM} al mes).</dd>
              </div>
              <div>
                <dt className="font-semibold">Ejemplo</dt>
                <dd className="text-tinta-2">Al cerrar el trimestre eliges el periodo y descargas los dos libros para revisarlos antes de presentar el 303 y el 130.</dd>
              </div>
            </dl>
          </article>

          {/* 4. Tu cuenta: dinero frente a Hacienda, avisos, informes e importador */}
          <article className="mt-24 grid items-start gap-8 border-t border-linea pt-12 lg:grid-cols-[1fr_1.1fr] lg:gap-14">
            <div>
              <span className="etiqueta-estado">Disponible hoy</span>
              <h3 className="mt-4 text-2xl font-[700] tracking-[-0.02em] sm:text-3xl">Tu dinero frente a Hacienda, avisos e informes</h3>
              <p className="mt-4 text-tinta-2">El resumen de tu cuenta separa lo que es de Hacienda (IVA e IRPF) de lo que es tuyo, te dice cuánto toca pagar en cada plazo y explica de dónde sale cada cifra, con la norma. Puedes importar tus facturas desde otro programa, guardar simulaciones, elegir con cuántos días de antelación te avisamos de cada plazo e imprimir el informe del trimestre.</p>
              <div className="mt-6 flex flex-wrap gap-3">
                <SiteLink href="/registro/" className="btn btn-primario">
                  Crear mi cuenta
                </SiteLink>
                <SiteLink href="/alta-baja-cambios-autonomo/" className="btn btn-secundario">
                  Lista de alta, baja y cambios
                </SiteLink>
              </div>
            </div>
            <dl className="space-y-4">
              <div>
                <dt className="font-semibold">Qué hace</dt>
                <dd className="text-tinta-2">Calcula con tus facturas el IVA y el IRPF del trimestre, los próximos plazos con su importe estimado, un aviso si la cuota de autónomos no encaja con tus rendimientos y un desplegable «¿Por qué esta cifra?» con la fórmula y la fuente.</dd>
              </div>
              <div>
                <dt className="font-semibold">Para quién</dt>
                <dd className="text-tinta-2">Autónomos que quieren saber cuánto dinero es realmente suyo. Todo se calcula con tus facturas confirmadas; no leemos tu banco.</dd>
              </div>
              <div>
                <dt className="font-semibold">Ejemplo</dt>
                <dd className="text-tinta-2">Al cerrar el trimestre, el panel te muestra cuánto es IVA, cuánto es el adelanto del 130 y cuánto queda para ti, y te recuerda el 303 con los días de margen que hayas elegido.</dd>
              </div>
            </dl>
          </article>

          {/* Más calculadoras */}
          <div className="mt-20">
            <h3 className="text-xl font-[740]">Las calculadoras más usadas</h3>
            <ul className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {featured.map((t) => (
                <li key={t.slug}>
                  <SiteLink href={toolPath(t.slug)} className="group flex h-full flex-col rounded-md border border-linea bg-papel p-5 transition-colors hover:border-cuadra hover:bg-white">
                    <span className="font-semibold">{t.title}</span>
                    <span className="mt-2 line-clamp-3 text-sm text-tinta-2">{t.lead}</span>
                  </SiteLink>
                </li>
              ))}
            </ul>
          </div>

          {/* Próximamente */}
          <div className="mt-20">
            <h3 className="text-xl font-[740]">Lo que llega después</h3>
            <p className="mt-1 text-tinta-2">Está en desarrollo. Te lo contamos como «próximamente» hasta que funcione de verdad.</p>
            <ul className="mt-5 grid gap-4 md:grid-cols-2">
              {UPCOMING.map((u) => (
                <li key={u.title} className="rounded-md border border-dashed border-linea bg-papel p-5">
                  <span className="etiqueta-estado etiqueta-proximamente">Próximamente</span>
                  <p className="mt-3 font-semibold">{u.title}</p>
                  <p className="mt-1 text-sm text-tinta-2">{u.text}</p>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* Reparto de una factura */}
      <section aria-labelledby="h-reparto" className="mx-auto grid max-w-6xl items-center gap-10 px-4 py-24 sm:px-6 lg:grid-cols-[0.8fr_1.2fr] lg:gap-14">
        <div>
          <p className="kicker">Pruébalo con tus cifras</p>
          <h2 id="h-reparto" className="mt-4 text-3xl font-[700] tracking-[-0.03em] sm:text-[2.5rem] sm:leading-[1.08]">Cuánto de lo que cobras es tuyo y cuánto es de Hacienda</h2>
          <p className="mt-4 text-lg text-tinta-2">Mueve el control con lo que facturas al mes. El reparto entre tu dinero, tus gastos, la cuota de autónomos, el IRPF y el IVA lo calcula el motor fiscal con la normativa de 2026.</p>
        </div>
        <InvoiceSplit />
      </section>

      {/* Cinco preguntas */}
      <section aria-labelledby="h-preguntas" className="border-y border-linea bg-blanco">
        <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
          <h2 id="h-preguntas" className="max-w-2xl text-3xl font-[700] tracking-[-0.03em] sm:text-[2.5rem] sm:leading-[1.08]">Cinco preguntas que deberías poder responder en cinco segundos</h2>
          <ul className="mt-10 grid gap-px overflow-hidden rounded-md border border-linea bg-linea sm:grid-cols-2 lg:grid-cols-5">
            {QUESTIONS.map((x) => (
              <li key={x.q} className="bg-blanco">
                <SiteLink href={x.href} className="block h-full p-5 transition-colors hover:bg-cuadra-claro">
                  <p className="text-lg font-semibold leading-snug">{x.q}</p>
                  <p className="mt-2 text-tinta-2">{x.a}</p>
                </SiteLink>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Pymes */}
      <section aria-labelledby="h-pymes" className="mx-auto grid max-w-6xl items-center gap-10 px-4 py-24 sm:px-6 lg:grid-cols-2 lg:gap-16">
        <div>
          <p className="kicker">Pymes y microempresas</p>
          <h2 id="h-pymes" className="mt-4 text-3xl font-[700] tracking-[-0.03em] sm:text-[2.5rem] sm:leading-[1.08]">Tu equipo y tu sociedad, con las cuentas claras</h2>
          <p className="mt-4 text-lg text-tinta-2">Compara con tus números si compensa seguir como autónomo o pasar a una sociedad limitada, calcula lo que cuesta cada persona que contratas y no pierdas un plazo de IVA ni de retenciones.</p>
          <ul className="mt-6 space-y-2.5">
            {[
              ["Autónomo o sociedad limitada", toolPath("autonomo-o-sociedad-limitada")],
              ["Coste real de contratar a un trabajador", toolPath("coste-trabajador")],
              ["Plazos del 303, el 111 y el 190 en tu calendario", "/calendario-fiscal/"],
              ["Constitución de la sociedad con un abogado (en preparación)", "/servicios/"],
            ].map(([label, href]) => (
              <li key={href}>
                <SiteLink href={href} className="group inline-flex items-center gap-2.5 font-semibold underline-offset-4 hover:text-cuadra hover:underline">
                  <span aria-hidden className="grid size-6 place-items-center rounded-full bg-cuadra-claro text-cuadra">
                    <Icon name="check" className="size-4" />
                  </span>
                  {label}
                </SiteLink>
              </li>
            ))}
          </ul>
        </div>
        <div className="relative">
          <Image
            src="/images/equipo-pyme.webp"
            alt="Dos compañeras de un pequeño equipo sonríen durante una reunión de trabajo con sus portátiles"
            width={1200}
            height={800}
            sizes="(min-width: 1024px) 560px, 100vw"
            className="relative aspect-[3/2] w-full rounded-md object-cover"
          />
        </div>
      </section>

      {/* Cómo funciona: es una secuencia real */}
      <section aria-labelledby="h-como" className="border-y border-linea bg-marino text-white">
        <div className="mx-auto max-w-6xl px-4 py-24 sm:px-6">
          <h2 id="h-como" className="max-w-2xl text-3xl font-[700] tracking-[-0.03em] sm:text-[2.5rem] sm:leading-[1.08]">Del primer cálculo al trimestre cerrado</h2>
          <ol className="mt-12 grid gap-10 md:grid-cols-3">
            {[
              { t: "Calcula", d: "Usa las calculadoras sin registrarte. Si te sirve, crea tu cuenta gratuita y lleva tus cifras con tus facturas reales." },
              { t: "Anota tus facturas", d: "Regístralas en tu cuenta o impórtalas desde otro programa. La lectura automática desde una foto o un reenvío está en preparación." },
              { t: "Revisa y presenta", d: "Cada trimestre tienes las cifras del 303 y del 130 con su desglose. Las presentas tú en la Agencia Tributaria; la revisión profesional se contratará bajo encargo y aún no está abierta." },
            ].map((s, i) => (
              <li key={s.t} className="border-t border-white/25 pt-5">
                <Isotipo size={30} quarter={(i + 1) as 1 | 2 | 3} className="[&_rect]:stroke-[#7fc1ae] [&_rect[fill='var(--color-cuadra)']]:fill-[#7fc1ae]" />
                <p className="mt-4 text-xl font-semibold">{s.t}</p>
                <p className="mt-2 text-white/80">{s.d}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* Integraciones IA (MCP): el diferencial técnico */}
      <section aria-labelledby="h-ia" className="mx-auto max-w-6xl px-4 py-24 sm:px-6">
        <div className="grid gap-12 lg:grid-cols-[1fr_1fr] lg:items-start lg:gap-20">
          <div>
            <p className="kicker">Integraciones IA</p>
            <h2 id="h-ia" className="mt-4 text-3xl font-[700] tracking-[-0.03em] sm:text-[2.5rem] sm:leading-[1.08]">Tu asistente de IA, con nuestro motor fiscal</h2>
            <p className="mt-5 text-lg text-tinta-2">
              Conecta Claude, ChatGPT u otro asistente compatible con MCP y pregúntale en lenguaje natural. En lugar de estimar, llama a nuestras calculadoras y te responde con el desglose, las fuentes y la versión de las reglas.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <SiteLink href="/mcp/" className="btn btn-primario">
                Cómo conectarlo
              </SiteLink>
              <SiteLink href="/developers/" className="btn btn-secundario">
                API para desarrolladores
              </SiteLink>
            </div>
          </div>
          <figure className={`${CARD} p-5 text-[0.95rem] sm:p-6`}>
            <p className="text-tinta-2">
              <span className="font-semibold text-tinta">Tú:</span> Facturo unos 45.000 € al año como programador en Valencia y gasto 3.000 €. ¿Cuánto me queda al mes?
            </p>
            <p className="mt-3 rounded-md bg-papel px-3 py-2 font-mono text-[0.8rem] text-tinta-2">calculate_autonomo_net_income · motor {ENGINE_VERSION} · reglas 2026</p>
            <p className="mt-3 text-tinta-2">
              <span className="font-semibold text-tinta">Asistente:</span> Según la calculadora de Asesoría Fiscal Digital, tu neto rondaría los {net} al mes, después de la cuota de autónomos y el IRPF. Te explico el desglose…
            </p>
          </figure>
        </div>
        <ul className="mt-14 grid gap-x-10 gap-y-8 border-t border-linea pt-10 md:grid-cols-3">
          {[
            { t: "Cifras con fuentes", d: "Cada respuesta trae el desglose, la norma y la versión del motor. El mismo cálculo da el mismo resultado en la web, en la API y en tu IA.", s: "Disponible hoy" },
            { t: "Sin cuenta ni datos personales", d: "Las herramientas públicas no piden registro y no reciben tus datos personales. Solo calculan.", s: "Disponible hoy" },
            { t: "Tu cuenta, solo con tu permiso", d: "Que tu IA consulte tu resumen con permisos que concedes y revocas está en preparación. Ninguna IA presentará declaraciones por ti.", s: "Próximamente" },
          ].map((x) => (
            <li key={x.t}>
              <span className={`etiqueta-estado ${x.s === "Próximamente" ? "etiqueta-proximamente" : ""}`}>{x.s}</span>
              <p className="mt-3 font-semibold">{x.t}</p>
              <p className="mt-1.5 text-tinta-2">{x.d}</p>
            </li>
          ))}
        </ul>
      </section>

      {/* Precios: asequible. Herramientas de autoservicio y servicio profesional, por separado. */}
      <section aria-labelledby="h-precios" className="border-y border-linea bg-blanco">
        <div className="mx-auto max-w-6xl px-4 py-24 sm:px-6">
          <Heading id="h-precios" kicker="Precio asequible" title="Una asesoría seria que cabe en tu mes" lead={`Empiezas gratis y, si te compensa, el plan Digital cuesta ${PRICE_FROM} al mes. Sin permanencia: cancelas cuando quieras desde tu cuenta. Los precios no incluyen IVA.`} />
          <p className="mt-4 max-w-3xl text-tinta-2">
            Las herramientas son de autoservicio: las usas tú. La revisión y presentación por un profesional es un servicio aparte, bajo encargo: se contrata tras hablar con nosotros y todavía no está abierto.
          </p>
          {!PRICING_APPROVED && <p className="mt-3 text-sm text-hacienda-fuerte">Precios en validación: no se realizará ningún cobro hasta el lanzamiento.</p>}
          <ul className="mt-12 grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            {PLANS.map((p) => (
              <li key={p.id} className={`flex flex-col rounded-md border bg-papel p-6 ${p.highlighted ? "border-cuadra bg-white" : "border-linea"}`}>
                <p className="flex items-center justify-between gap-2 text-lg font-semibold">
                  {p.name}
                  {p.highlighted && <span className="etiqueta-estado">Más completo</span>}
                </p>
                <p className="mt-2">
                  {p.fromPrice && <span className="text-sm text-tinta-2">desde </span>}
                  <span className="cifra text-4xl font-[700] tracking-[-0.03em]">{p.monthly === 0 ? "0 €" : formatEur(p.monthly)}</span>
                  <span className="text-tinta-2">/mes</span>
                </p>
                <p className="mt-2 text-sm text-tinta-2">{p.description}</p>
                <p className="mt-6 text-[0.6875rem] font-semibold uppercase tracking-[0.12em] text-tinta-2">Herramientas de autoservicio</p>
                <ul className="mt-2 flex-1 space-y-2 text-sm">
                  {p.features.slice(0, 4).map((f) => (
                    <li key={f} className="flex gap-2">
                      <Icon name="check" className="mt-0.5 size-4 shrink-0 text-cuadra" />
                      {f}
                    </li>
                  ))}
                </ul>
                <div className="mt-6 border-t border-linea-suave pt-4">
                  <p className="text-[0.6875rem] font-semibold uppercase tracking-[0.12em] text-tinta-2">Servicio profesional</p>
                  {p.advisory ? (
                    <>
                      <ul className="mt-2 space-y-2 text-sm">
                        {p.advisory.map((f) => (
                          <li key={f} className="flex gap-2 text-tinta-2">
                            <span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full border border-tinta-3" />
                            {f}
                          </li>
                        ))}
                      </ul>
                      <p className="mt-3 text-sm text-tinta-2">
                        <span className="etiqueta-estado etiqueta-proximamente mb-1.5 block w-fit">Bajo encargo · próximamente</span>
                        {p.advisoryNote}
                      </p>
                    </>
                  ) : (
                    <p className="mt-2 text-sm text-tinta-2">No incluido. Se contrata aparte, bajo encargo.</p>
                  )}
                </div>
              </li>
            ))}
          </ul>
          <SiteLink href="/precios/" className="mt-10 inline-flex items-center gap-2 font-semibold text-cuadra underline-offset-4 hover:underline">
            Comparar planes y servicios puntuales
            <Icon name="arrowRight" className="size-4" />
          </SiteLink>
        </div>
      </section>

      {/* Lo que no hacemos */}
      <section aria-labelledby="h-nunca" className="mx-auto max-w-6xl px-4 py-24 sm:px-6">
        <h2 id="h-nunca" className="text-3xl font-[700] tracking-[-0.03em] sm:text-[2.5rem] sm:leading-[1.08]">Lo que nunca vas a ver aquí</h2>
        <ul className="mt-8 grid gap-6 md:grid-cols-2">
          {[
            ["Cifras inventadas", "Ni testimonios, ni ahorros medios de marketing. Cada importe sale de un cálculo que puedes revisar."],
            ["Declaraciones presentadas sin tu permiso", "Nada se presenta sin tu autorización expresa, y nada se marca como presentado sin justificante oficial."],
            ["Tus datos entrenando modelos", "Tus documentos son tuyos. No los usamos para entrenar inteligencia artificial."],
            ["Trampas para darte de baja", "Cuando abramos los planes de pago, cancelarás desde tu cuenta, sin llamadas ni permanencia, y podrás llevarte tus datos."],
          ].map(([t, d]) => (
            <li key={t} className="border-l-[3px] border-cuadra pl-4">
              <p className="text-lg font-semibold">{t}</p>
              <p className="mt-1 text-tinta-2">{d}</p>
            </li>
          ))}
        </ul>
      </section>

      {/* FAQ */}
      <section aria-labelledby="h-faq" className="border-t border-linea bg-blanco">
        <div className="mx-auto max-w-3xl px-4 py-24 sm:px-6">
          <h2 id="h-faq" className="text-3xl font-[700] tracking-[-0.03em] sm:text-[2.5rem] sm:leading-[1.08]">Preguntas frecuentes</h2>
          <div className="mt-8 divide-y divide-linea border-y border-linea">
            {FAQ.map((f) => (
              <details key={f.q} className="group py-4">
                <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-4 text-lg font-semibold">
                  {f.q}
                  <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-full bg-linea-suave text-tinta-2 transition-transform group-open:rotate-45">+</span>
                </summary>
                <p className="mt-2 text-tinta-2">{f.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* Llamada final */}
      <section aria-labelledby="h-final" className="-mb-24 bg-marino text-white">
        <div className="mx-auto flex max-w-6xl flex-col items-start gap-8 px-4 py-20 sm:px-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-2xl">
            <h2 id="h-final" className="text-3xl font-[700] tracking-[-0.03em] sm:text-[2.5rem] sm:leading-[1.08]">Empieza hoy: tus impuestos, bajo control, desde 0 €</h2>
            <p className="mt-3 text-lg text-white/80">Crea tu cuenta gratis en un minuto o prueba primero las calculadoras, sin registro. Si prefieres hablar con alguien, te atendemos por teléfono, correo o WhatsApp.</p>
          </div>
          <div className="flex flex-wrap gap-3">
            <SiteLink href="/registro/" className="btn btn-claro btn-lg">
              Crear cuenta gratis
            </SiteLink>
            <SiteLink href="/contacto/" className="btn btn-contorno-claro btn-lg">
              Hablar con nosotros
            </SiteLink>
          </div>
        </div>
      </section>
    </>
  );
}
