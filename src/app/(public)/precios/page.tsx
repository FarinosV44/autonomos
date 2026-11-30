import type { Metadata } from "next";
import Link from "next/link";
import { PLANS, PRICING_APPROVED } from "@/content/pricing";
import { formatEur } from "@/lib/format";

export const metadata: Metadata = {
  title: "Precios: gestoría online para autónomos sin permanencia",
  description: "Planes desde 0 €: calculadoras gratis, gestión de facturas y borradores de impuestos, o asesor que revisa y presenta tus trimestrales. Sin permanencia.",
  alternates: { canonical: "/precios/" },
};

export default function Page() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
      <h1 className="text-4xl font-[750] sm:text-5xl">Precios</h1>
      <p className="mt-4 max-w-2xl text-lg text-tinta-2">Mensual, sin permanencia y sin extras sorpresa. Cancelas desde tu cuenta cuando quieras. Precios sin IVA.</p>
      {!PRICING_APPROVED && (
        <p className="mt-4 max-w-2xl rounded-md border border-hacienda/40 bg-hacienda-claro p-3 text-hacienda-fuerte">
          Precios en validación. No se realizará ningún cobro hasta el lanzamiento comercial.
        </p>
      )}
      <ul className="mt-10 grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        {PLANS.map((p) => (
          <li key={p.id} className={`flex flex-col rounded-lg border bg-blanco p-6 ${p.highlighted ? "border-cuadra ring-1 ring-cuadra" : "border-linea"}`}>
            <h2 className="text-xl font-semibold">{p.name}</h2>
            <p className="mt-2">
              {p.fromPrice && <span className="text-sm text-tinta-2">desde </span>}
              <span className="cifra text-4xl font-[750]">{p.monthly === 0 ? "0 €" : formatEur(p.monthly)}</span>
              <span className="text-tinta-2">/mes</span>
            </p>
            {p.yearly > 0 && <p className="text-sm text-tinta-3">o {formatEur(p.yearly)} al año</p>}
            <p className="mt-3 text-tinta-2">{p.description}</p>
            <ul className="mt-5 flex-1 space-y-2 text-[0.95rem]">
              {p.features.map((f) => (
                <li key={f} className="flex gap-2">
                  <span aria-hidden className="mt-2 size-2 shrink-0 rounded-sm bg-cuadra" />
                  {f}
                </li>
              ))}
            </ul>
            <Link href={`/registro/?plan=${p.id}`} className={`btn mt-6 ${p.highlighted ? "btn-primario" : "btn-secundario"}`}>
              {p.monthly === 0 ? "Crear cuenta gratis" : `Elegir ${p.name}`}
            </Link>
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
