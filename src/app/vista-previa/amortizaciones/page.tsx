import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AmortizationView } from "@/components/app/AmortizationView";
import { SITE } from "@/content/site";
import { amortizationForAccount, type FixedAssetRow } from "@/lib/fixed-assets";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Vista previa de amortizaciones", robots: { index: false, follow: false } };

/**
 * Vista previa del cuadro de amortizaciones SIN sesión, solo para las pruebas end-to-end (accesibilidad y desbordamiento en
 * móvil): el área privada exige sesión de Supabase y el e2e no la tiene. Solo existe con UI_PREVIEW=1 (lo fija
 * playwright.config.ts); en cualquier otro entorno responde 404. Los bienes de ejemplo coinciden con los de las pruebas del
 * motor (portátil de 1.500 € el 15/03/2026: 312,00 € en 2026). `?caso=vacio` muestra la pantalla sin bienes y `?caso=excluidos` los mismos bienes con el perfil en módulos (no se cuentan: se listan con su motivo).
 */
const asset = (o: Partial<FixedAssetRow> & Pick<FixedAssetRow, "id" | "name" | "kind" | "in_service_date" | "base_cents">): FixedAssetRow => ({ invoice_id: null, non_deductible_vat_cents: 0, units: 1, is_new: true, business_use_percent: 100, free_depreciation: true, double_coefficient: false, coefficient_percent: null, ...o });
const ASSETS: FixedAssetRow[] = [
  asset({ id: "00000000-0000-4000-8000-000000000001", name: "Portátil de trabajo con un nombre bastante largo para comprobar el ajuste en móvil", kind: "equipos_informaticos", in_service_date: "2026-03-15", base_cents: 150_000 }),
  asset({ id: "00000000-0000-4000-8000-000000000002", name: "Silla de oficina", kind: "mobiliario", in_service_date: "2026-05-02", base_cents: 24_000 }),
  asset({ id: "00000000-0000-4000-8000-000000000003", name: "Furgoneta de reparto", kind: "vehiculo", in_service_date: "2025-07-01", base_cents: 1_800_000, business_use_percent: 100 }),
];

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  // Nunca en producción, aunque alguien fije la variable por error.
  if (process.env.UI_PREVIEW !== "1" || SITE.isProduction) notFound();
  const sp = await searchParams;
  const empty = sp.caso === "vacio";
  const excluded = sp.caso === "excluidos";
  const amortization = amortizationForAccount(excluded ? { irpf_regime: "modulos" } : { irpf_regime: "directa", estimation_mode: "directa_simplificada" }, [], empty ? [] : ASSETS, 2026);
  return (
    <main id="contenido" className="mx-auto max-w-5xl space-y-6 px-4 py-10">
      <h1 className="text-2xl font-[750]">Amortizaciones (vista previa)</h1>
      <AmortizationView
        year={2026}
        mode="simplificada"
        calc={amortization.calc}
        excluded={amortization.excluded}
        linkable={[{ id: "00000000-0000-4000-8000-0000000000a1", label: "10/02/2026 · Tienda de informática · 1.500,00 €", date: "2026-02-10", baseCents: 150_000, nonDeductibleVatCents: 0, category: "equipos" }]}
        suggestions={empty ? [] : [{ id: "00000000-0000-4000-8000-0000000000a1", label: "10/02/2026 · Tienda de informática · 1.500,00 €", href: "/vista-previa/amortizaciones/#alta" }]}
        csvHref="/api/informes/amortizaciones?year=2026"
      />
    </main>
  );
}
