import type { Metadata } from "next";
import Link from "next/link";
import { PlanMatrix } from "@/components/pricing/PlanMatrix";
import { PlanPrice } from "@/components/pricing/PlanPrice";
import { SiteLink } from "@/components/layout/SiteLink";
import { buildMatrix, type Limits } from "@/content/plan-matrix";
import { IVA_PERCENT, priceBreakdown, type Plan } from "@/content/pricing";
import { formatEur } from "@/lib/format";
import { assistantConfigured } from "@/server/assistant/config";
import { documentAiConfigured } from "@/server/documents/config";
import { loadPlans } from "@/server/billing/entitlements";
import { SELF_SERVE_PLANS } from "@/server/billing/plans";
import { billingEnabled } from "@/server/billing/stripe";

export const metadata: Metadata = {
  title: "Planes y precios: gestoría online para autónomos sin permanencia",
  description: "Planes desde 0 €: calculadoras gratis, libros y cifras de tus impuestos, y un servicio con asesor bajo encargo. Tabla comparativa con lo que incluye cada plan. Sin permanencia.",
  alternates: { canonical: "/precios/" },
};

export const dynamic = "force-dynamic";

const faq = (digital: Plan): { q: string; a: string }[] => [
  {
    q: "¿Los precios llevan IVA?",
    a: `No: todos los precios que ves son sin IVA. Al contratar se suma el IVA del ${IVA_PERCENT} %. Por ejemplo, Digital son ${formatEur(priceBreakdown(digital.monthly).net)} + ${formatEur(priceBreakdown(digital.monthly).vat)} de IVA = ${formatEur(priceBreakdown(digital.monthly).total)} al mes. Antes de pagar, el resumen del pago te muestra el precio, el IVA y el total.`,
  },
  {
    q: "¿Puedo cancelar cuando quiera?",
    a: "Sí, desde tu cuenta (Plan y suscripción). No hay permanencia: el plan sigue activo hasta el final del periodo que ya has pagado y no se renueva. Puedes reactivarlo antes de que termine.",
  },
  {
    q: "¿Qué diferencia hay entre pagar al mes y al año?",
    a: "El plan anual cuesta menos que doce meses sueltos y se cobra de una vez. Puedes cambiar de plan o de periodo desde tu cuenta, con el ajuste que calcula Stripe.",
  },
  {
    q: "¿Qué es un cliente fundador?",
    a: "Es una condición que podemos asignar nosotros a clientes concretos del lanzamiento para mantenerles el precio de su suscripción. No es una oferta que se contrate ni se pida y no está garantizada con carácter general: si te la asignamos, lo verás en Plan y suscripción, con el precio de tu suscripción en Stripe. Para más detalles, consúltanos.",
  },
  {
    q: "¿Qué significa «Próximamente»?",
    a: "Que la función se está construyendo y todavía no se puede usar. La tabla nunca marca como incluido algo que no existe: cuando esté disponible, se activa en los planes que la lleven sin coste adicional.",
  },
  {
    q: "¿Qué es el plan Con asesor?",
    a: "Un servicio profesional (revisión de tus trimestrales y presentación con tu autorización) que se contrata después de hablar con nosotros, con hoja de encargo. Todavía no está abierto: hoy las herramientas las usas tú y presentas tú.",
  },
  {
    q: "¿Qué pasa si se alcanza un límite?",
    a: "Con el cobro abierto, al llegar al límite de tu plan (por ejemplo, las operaciones manuales del plan gratuito) te lo decimos y puedes cambiar de plan; no se borra nada ni se cobra por exceso.",
  },
];

export default async function Page() {
  const open = billingEnabled();
  const plans = await loadPlans();
  const rows = buildMatrix(Object.fromEntries(plans.map((p) => [p.id, p.limits])) as Limits, { assistantEnabled: assistantConfigured(), documentAiEnabled: documentAiConfigured() });
  return (
    <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
      <h1 className="text-4xl font-[750] sm:text-5xl">Planes y precios</h1>
      <p className="mt-4 max-w-2xl text-lg text-tinta-2">Mensual o anual, sin permanencia y sin extras sorpresa. Cancelas desde tu cuenta cuando quieras. Todos los precios son sin IVA y te mostramos el IVA y el total antes de pagar.</p>
      <p className="mt-3 max-w-2xl text-tinta-2">
        Cada plan separa dos cosas: las <strong className="font-semibold text-tinta">herramientas de autoservicio</strong>, que usas tú, y el <strong className="font-semibold text-tinta">servicio profesional</strong>, que presta una persona y se contrata aparte, bajo encargo, después de hablar con nosotros. El servicio profesional todavía no está abierto.
      </p>
      {!open && (
        <p className="mt-4 max-w-2xl rounded-md border border-hacienda/40 bg-hacienda-claro p-3 text-hacienda-fuerte">
          Aún no aceptamos pagos: abriremos la contratación en el lanzamiento comercial. Mientras tanto, la cuenta gratuita incluye todo lo disponible.
        </p>
      )}

      <ul className="mt-10 grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        {plans.map((p) => (
          <li key={p.id} data-plan={p.id} className={`flex flex-col rounded-md border bg-blanco p-6 ${p.highlighted ? "border-cuadra" : "border-linea"}`}>
            <h2 className="flex flex-wrap items-center justify-between gap-2 text-xl font-semibold">
              {p.name}
              {p.highlighted && <span className="etiqueta-estado">Más completo</span>}
            </h2>
            <p className="mt-1 font-medium text-tinta">{p.tagline}</p>
            <PlanPrice plan={p} />
            <p className="mt-3 text-tinta-2">{p.description}</p>
            <p className="mt-5 text-[0.6875rem] font-semibold uppercase tracking-[0.12em] text-tinta-2">Herramientas de autoservicio</p>
            <ul className="mt-2 space-y-2 text-[0.95rem]">
              {p.features.slice(0, 5).map((f) => (
                <li key={f} className="flex gap-2">
                  <span aria-hidden className="mt-2 size-2 shrink-0 rounded-sm bg-cuadra" />
                  {f}
                </li>
              ))}
              {p.upcoming?.map((f) => (
                <li key={f} className="flex gap-2 text-tinta-3">
                  <span aria-hidden className="mt-2 size-2 shrink-0 rounded-sm border border-tinta-3" />
                  <span>
                    {f} <span className="text-xs font-medium uppercase tracking-wide">· próximamente</span>
                  </span>
                </li>
              ))}
            </ul>
            <div className="mt-5 flex-1 border-t border-linea-suave pt-4">
              <p className="text-[0.6875rem] font-semibold uppercase tracking-[0.12em] text-tinta-2">Servicio profesional</p>
              {p.advisory ? (
                <>
                  <ul className="mt-2 space-y-2 text-[0.95rem] text-tinta-2">
                    {p.advisory.map((f) => (
                      <li key={f} className="flex gap-2">
                        <span aria-hidden className="mt-2 size-2 shrink-0 rounded-sm border border-tinta-3" />
                        {f}
                      </li>
                    ))}
                  </ul>
                  {p.tiers && (
                    <div className="mt-3" data-testid="advisory-tiers">
                      <p className="text-sm font-semibold text-tinta">Tres niveles, tras hablar con nosotros</p>
                      <ul className="mt-1 space-y-1 text-sm text-tinta-2">
                        {p.tiers.map((t) => (
                          <li key={t.id}>
                            <strong className="text-tinta">{t.name}</strong>: {formatEur(t.monthly)} al mes + IVA ({formatEur(priceBreakdown(t.monthly).total)} con IVA)
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  <p className="mt-3 text-sm text-tinta-2">
                    <span className="etiqueta-estado etiqueta-proximamente mb-1.5 block w-fit">Bajo encargo · próximamente</span>
                    {p.advisoryNote}
                  </p>
                </>
              ) : (
                <p className="mt-2 text-sm text-tinta-2">No incluido. Se contrata aparte, bajo encargo.</p>
              )}
            </div>
            {p.monthly === 0 ? (
              <SiteLink href="/registro/" className="btn btn-secundario mt-6">Crear cuenta gratis</SiteLink>
            ) : !SELF_SERVE_PLANS.includes(p.id) ? (
              <Link href="/contacto/" className="btn btn-secundario mt-6">Hablar con nosotros</Link>
            ) : open ? (
              <SiteLink href={`/app/plan/?plan=${p.id}`} className={`btn mt-6 ${p.highlighted ? "btn-primario" : "btn-secundario"}`}>Contratar {p.name}</SiteLink>
            ) : (
              <SiteLink href="/registro/" className="btn btn-secundario mt-6">Empieza gratis</SiteLink>
            )}
          </li>
        ))}
      </ul>

      <section id="comparar" aria-labelledby="h-comparar" className="mt-20 scroll-mt-24">
        <h2 id="h-comparar" className="text-3xl font-[700] tracking-[-0.03em]">Compara todo lo que incluye cada plan</h2>
        <p className="mt-3 max-w-3xl text-tinta-2">Solo marcamos como incluido lo que ya puedes usar. Lo que estamos construyendo aparece como «Próximamente» y no se vende como disponible.</p>
        <div className="mt-6">
          <PlanMatrix rows={rows} plans={plans} />
        </div>
      </section>

      <section id="iva" aria-labelledby="h-iva" className="mt-20 max-w-3xl scroll-mt-24">
        <h2 id="h-iva" className="text-2xl font-[700]">Cómo se factura: IVA y total antes de pagar</h2>
        <p className="mt-2 text-tinta-2">
          Los precios de arriba no incluyen IVA. En el pago verás el precio, el IVA del {IVA_PERCENT} % y el total, y recibirás factura de PRAETORIA TECNOLÓGICA SL con los datos fiscales que indiques. El IVA del {IVA_PERCENT} % es el de la península y Baleares: si resides en Canarias, Ceuta o Melilla no se aplica igual, así que consúltanos antes de contratar.
        </p>
      </section>

      <section id="preguntas" aria-labelledby="h-faq" className="mt-16 max-w-3xl scroll-mt-24">
        <h2 id="h-faq" className="text-2xl font-[700]">Preguntas sobre planes y pagos</h2>
        <div className="mt-4 divide-y divide-linea border-y border-linea">
          {faq(plans.find((p) => p.id === "digital")!).map((f) => (
            <details key={f.q} className="group py-4">
              <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-4 text-lg font-semibold">
                {f.q}
                <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-full bg-linea-suave text-tinta-2 transition-transform group-open:rotate-45">+</span>
              </summary>
              <p className="mt-2 text-tinta-2">{f.a}</p>
            </details>
          ))}
        </div>
      </section>

      <section className="mt-16 max-w-3xl">
        <h2 className="text-2xl font-[700]">Servicios puntuales</h2>
        <p className="mt-2 text-tinta-2">
          ¿Solo necesitas la renta, darte de alta o responder a un requerimiento? Contrata el servicio suelto con presupuesto cerrado antes de empezar, tengas o no suscripción.
        </p>
        <Link href="/servicios/" className="mt-4 inline-block font-semibold text-cuadra underline-offset-4 hover:underline">
          Ver servicios profesionales
        </Link>
      </section>
    </div>
  );
}
