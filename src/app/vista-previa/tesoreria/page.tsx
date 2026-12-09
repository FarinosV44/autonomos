import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CashForecastView } from "@/components/app/CashForecastView";
import { SITE } from "@/content/site";
import type { InvoiceRow, ProfileRow } from "@/server/account";
import { buildCashForecast, forecastInputs } from "@/server/tesoreria";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Vista previa de la predicción de tesorería", robots: { index: false, follow: false } };

/**
 * Vista previa de la predicción de tesorería SIN sesión, solo para las pruebas end-to-end (accesibilidad, desbordamiento en
 * móvil y textos): el área privada exige sesión de Supabase y el e2e no la tiene. Solo existe con UI_PREVIEW=1 (lo fija
 * playwright.config.ts); en cualquier otro entorno responde 404. Datos SINTÉTICOS con una fecha fija (09/12/2026).
 * `?caso=descubierto` (por defecto: el saldo baja de cero), `holgada` o `sin-saldo` (sin saldo indicado: se parte de 0).
 */
const NOW = new Date("2026-12-09T10:00:00Z");
const profile: ProfileRow = {
  id: "preview", full_name: "Ana", region: "madrid", entity_type: "autonomo", irpf_regime: "directa",
  has_employees: false, rents_premises: false, intra_eu: false, birth_year: 1985, descendants_ages: [], onboarding_step: "done", reta_base_monthly: 960.78,
};
let n = 0;
const inv = (direction: "issued" | "received", date: string, base: number, name: string, extra: Partial<InvoiceRow> = {}): InvoiceRow => ({
  id: `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`, direction, number: `${direction === "issued" ? "F" : "G"}-${n}`, issue_date: date, counterparty_name: name, concept: null,
  base_cents: base * 100, vat_rate: 21, vat_cents: base * 21, withholding_cents: 0, total_cents: base * 121,
  category: null, deductibility: direction === "issued" ? "not_applicable" : "deductible", deductible_share: null, status: "confirmed", ...extra,
});
const invoices: InvoiceRow[] = [
  inv("issued", "2026-10-05", 6_000, "Cliente al día", { payment_status: "paid" }),
  inv("issued", "2026-11-10", 5_000, "Estudio Marina", { payment_status: "pending", due_date: "2026-12-20" }),
  inv("issued", "2026-10-01", 2_000, "Reformas Lopez", { payment_status: "pending", due_date: "2026-11-01" }),
  inv("issued", "2026-12-01", 3_000, "Cliente con un nombre muy largo que debe ajustarse sin desbordar la tabla en móvil Sociedad Limitada", { payment_status: "pending", due_date: "2027-04-15" }),
  inv("received", "2026-11-20", 400, "Papelería Central", { payment_status: "pending", due_date: "2026-12-03" }),
  inv("received", "2026-12-01", 1_000, "Asesoría Ruiz", { payment_status: "pending", withholding_kind: "profesional", withholding_cents: 15_000, total_cents: 106_000 }),
  inv("received", "2026-11-22", 300, "Seguro del local", { payment_status: "paid" }),
];

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  // Nunca en producción, aunque alguien fije la variable por error.
  if (process.env.UI_PREVIEW !== "1" || SITE.isProduction) notFound();
  const sp = await searchParams;
  const caso = sp.caso === "holgada" || sp.caso === "sin-saldo" ? sp.caso : "descubierto";
  const balance = caso === "sin-saldo" ? null : { balanceCents: caso === "holgada" ? 2_500_000 : 50_000, balanceDate: "2026-12-07" };
  const forecast = buildCashForecast(forecastInputs(profile, invoices, [], balance, NOW));
  if (!forecast) throw new Error("La vista previa debe calcularse");
  return (
    <main id="contenido" className="mx-auto max-w-5xl space-y-6 px-4 py-10">
      <h1 className="text-2xl font-[750]">Predicción de tesorería (vista previa)</h1>
      <CashForecastView forecast={forecast} balanceHref="#" />
    </main>
  );
}
