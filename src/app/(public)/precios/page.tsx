import type { Metadata } from "next";
import Link from "next/link";
import { SiteLink } from "@/components/layout/SiteLink";
import { PLANS } from "@/content/pricing";
import { billingEnabled } from "@/server/billing/stripe";
import { SELF_SERVE_PLANS } from "@/server/billing/plans";
import { formatEur } from "@/lib/format";

export const metadata: Metadata = {
  title: "Precios: gestoría online para autónomos sin permanencia",
  description: "Planes desde 0 €: calculadoras gratis, facturas y cifras de tus impuestos. La revisión por un asesor se contrata aparte, bajo encargo. Sin permanencia.",
  alternates: { canonical: "/precios/" },
};

export const dynamic = "force-dynamic";

export default function Page() {
  const open = billingEnabled();
  return (
    <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
      <h1 className="text-4xl font-[750] sm:text-5xl">Precios</h1>
      <p className="mt-4 max-w-2xl text-lg text-tinta-2">Mensual, sin permanencia y sin extras sorpresa. Cancelas desde tu cuenta cuando quieras. Precios sin IVA.</p>
      <p className="mt-3 max-w-2xl text-tinta-2">
        Cada plan separa dos cosas: las <strong className="font-semibold text-tinta">herramientas de autoservicio</strong>, que usas tú, y el <strong className="font-semibold text-tinta">servicio profesional</strong>, que presta una persona y se contrata aparte, bajo encargo, después de hablar con nosotros. El servicio profesional todavía no está abierto.
      </p>
      {!open && (
        <p className="mt-4 max-w-2xl rounded-md border border-hacienda/40 bg-hacienda-claro p-3 text-hacienda-fuerte">
          Aún no aceptamos pagos: abriremos la contratación en el lanzamiento comercial. Mientras tanto, la cuenta gratuita incluye todo lo disponible.
        </p>
      )}
      <ul className="mt-10 grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        {PLANS.map((p) => (
          <li key={p.id} className={`flex flex-col rounded-md border bg-blanco p-6 ${p.highlighted ? "border-cuadra" : "border-linea"}`}>
            <h2 className="text-xl font-semibold">{p.name}</h2>
            <p className="mt-2">
              {p.fromPrice && <span className="text-sm text-tinta-2">desde </span>}
              <span className="cifra text-4xl font-[750]">{p.monthly === 0 ? "0 €" : formatEur(p.monthly)}</span>
              <span className="text-tinta-2">/mes</span>
            </p>
            {p.yearly > 0 && <p className="text-sm text-tinta-3">o {formatEur(p.yearly)} al año</p>}
            <p className="mt-3 text-tinta-2">{p.description}</p>
            <p className="mt-5 text-[0.6875rem] font-semibold uppercase tracking-[0.12em] text-tinta-2">Herramientas de autoservicio</p>
            <ul className="mt-2 space-y-2 text-[0.95rem]">
              {p.features.map((f) => (
                <li key={f} className="flex gap-2">
                  <span aria-hidden className="mt-2 size-2 shrink-0 rounded-sm bg-cuadra" />
                  {f}
                </li>
              ))}
              {p.upcoming?.map((f) => (
                <li key={f} className="flex gap-2 text-tinta-3">
                  <span aria-hidden className="mt-2 size-2 shrink-0 rounded-sm border border-tinta-3" />
                  <span>{f} <span className="text-xs font-medium uppercase tracking-wide">· próximamente</span></span>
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
              <SiteLink href={`/app/suscripcion/?plan=${p.id}`} className={`btn mt-6 ${p.highlighted ? "btn-primario" : "btn-secundario"}`}>Contratar {p.name}</SiteLink>
            ) : (
              <SiteLink href="/registro/" className="btn btn-secundario mt-6">Empieza gratis</SiteLink>
            )}
          </li>
        ))}
      </ul>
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
