import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/app/ui";
import { VerifactuPanel } from "@/components/app/VerifactuPanel";
import { SITE } from "@/content/site";
import { verifactuErrorMessage, type IssueState } from "@/lib/issue-invoice";
import { SAMPLE_ID, sampleView } from "./sample";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Vista previa de factura registrada", robots: { index: false, follow: false } };

/**
 * Vista previa del bloque VERI*FACTU de la ficha de una factura (/app/facturas/[id]/) SIN sesión, solo para las pruebas
 * end-to-end. Solo existe con UI_PREVIEW=1 y nunca en producción. `?estado=pendiente|aceptada|errores|rechazada|anulada`.
 * La anulación no hace nada: devuelve siempre el error traducido de «trimestre presentado» (period_filed), para comprobar que se
 * muestra en la página. El PDF de ejemplo sale de ./pdf/ con datos ficticios.
 */
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (process.env.UI_PREVIEW !== "1" || SITE.isProduction) notFound();
  const sp = await searchParams;
  const estado = Array.isArray(sp.estado) ? sp.estado[0] : sp.estado;

  async function previewVoid(_prev: IssueState, form: FormData): Promise<IssueState> {
    "use server";
    if (process.env.UI_PREVIEW !== "1" || SITE.isProduction) return { ok: false, message: "No disponible." };
    if (form.get("confirmar") !== "si") return { ok: false, message: "Confirma la anulación para continuar." };
    return { ok: false, code: "period_filed", message: verifactuErrorMessage("period_filed") };
  }

  return (
    <main id="contenido" className="mx-auto max-w-5xl space-y-6 px-4 py-8 sm:px-6">
      <PageHeader back={{ href: "/app/facturas/", label: "Volver a ingresos y gastos" }} eyebrow="Ingreso (factura emitida)" title="Cliente de Ejemplo, S.L. · Nº A · 2026-0007" description="03/12/2026 · base 1.000,00 € · total 1.060,00 €" />
      <VerifactuPanel invoiceId={SAMPLE_ID} view={sampleView(estado)} voidAction={previewVoid} pdfHref="/vista-previa/factura-registrada/pdf/" />
    </main>
  );
}
