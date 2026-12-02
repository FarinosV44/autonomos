import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { YearCloseChecklist } from "@/components/app/YearCloseChecklist";
import { SITE } from "@/content/site";
import type { InvoiceRow, ProfileRow } from "@/server/account";
import { buildYearClose } from "@/server/cierre-ano";
import type { IssuedRow } from "@/server/trimestre";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Vista previa del cierre de año", robots: { index: false, follow: false } };

/**
 * Vista previa de la lista «Cierre de año» SIN sesión, solo para las pruebas end-to-end (accesibilidad, desbordamiento en
 * móvil y progreso en el navegador): el área privada exige sesión de Supabase y el e2e no la tiene. Solo existe con
 * UI_PREVIEW=1 (lo fija playwright.config.ts); en cualquier otro entorno responde 404. Datos de ejemplo con fecha fija
 * (02/12/2026). `?caso=completo` (por defecto), `modulos` (perfil en estimación objetiva) o `limpio` (nada pendiente).
 */
const TODAY = "2026-12-02";
let n = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;

const base: ProfileRow = {
  id: "preview", full_name: "Ana", region: "madrid", entity_type: "autonomo", irpf_regime: "directa",
  has_employees: false, rents_premises: false, intra_eu: false, birth_year: 1985, descendants_ages: [], onboarding_step: "done", reta_base_monthly: 960.78,
  vat_regime: "general", estimation_mode: "directa_simplificada",
};

const inv = (direction: "issued" | "received", date: string, baseEur: number, name: string, extra: Partial<InvoiceRow> = {}): InvoiceRow => ({
  id: uuid(), direction, number: null, issue_date: date, counterparty_name: name, concept: null,
  base_cents: baseEur * 100, vat_rate: 21, vat_cents: baseEur * 21, withholding_cents: 0, total_cents: baseEur * 121,
  category: null, deductibility: direction === "issued" ? "not_applicable" : "deductible", deductible_share: null, status: "confirmed", ...extra,
});

function data(caso: string) {
  if (caso === "limpio") {
    const invoices = [inv("issued", "2026-03-10", 6_000, "Cliente al día", { number: "F-1", payment_status: "paid" }), inv("issued", "2026-09-10", 5_000, "Estudio Marina", { number: "F-2", payment_status: "paid" }), inv("received", "2026-05-02", 400, "Papelería Central", { payment_status: "paid" })];
    return { profile: { ...base, reta_base_monthly: 1_000 }, invoices, issued: invoices.filter((i) => i.direction === "issued") };
  }
  const invoices = [
    inv("issued", "2026-02-10", 8_000, "Cliente al día", { number: "F-1", payment_status: "paid" }),
    inv("issued", "2026-05-10", 6_000, "Cliente con un nombre muy largo que debe ajustarse sin desbordar la tarjeta en móvil S.L.", { number: "F-2", payment_status: "paid" }),
    inv("issued", "2026-08-10", 4_000, "Reformas Lopez", { number: "F-4", payment_status: "pending", due_date: "2026-09-10" }),
    inv("issued", "2026-11-20", 1_500, "Estudio Marina", { number: "F-5", status: "draft" }),
    inv("received", "2026-10-02", 900, "Proveedor de software", { payment_status: "pending", due_date: "2026-11-15", deductibility: "pending_review" }),
    inv("received", "2026-11-04", 1_200, "Tienda de informática", { category: "equipos" }),
    inv("received", "2026-11-22", 300, "Papelería Central", { status: "draft" }),
  ];
  return { profile: caso === "modulos" ? { ...base, irpf_regime: "modulos", estimation_mode: "modulos" as const } : base, invoices, issued: invoices.filter((i) => i.direction === "issued") };
}

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  // Nunca en producción, aunque alguien fije la variable por error.
  if (process.env.UI_PREVIEW !== "1" || SITE.isProduction) notFound();
  const sp = await searchParams;
  const caso = sp.caso === "modulos" || sp.caso === "limpio" ? sp.caso : "completo";
  const d = data(caso);
  const issued: IssuedRow[] = d.issued.map((i) => ({ id: i.id, series: i.series ?? null, number: i.number, issue_date: i.issue_date, payment_status: i.payment_status ?? "unknown", status: i.status as IssuedRow["status"], total_cents: i.total_cents, counterparty_name: i.counterparty_name }));
  const close = buildYearClose({ profile: d.profile, invoices: d.invoices, assets: [], issued, issuedTruncated: false, year: 2026, today: TODAY });
  return (
    <main id="contenido" className="mx-auto max-w-5xl space-y-6 px-4 py-10">
      <h1 className="text-2xl font-[750]">Cierre de año (vista previa)</h1>
      <p data-testid="days-left">{close.daysLeft} días</p>
      <YearCloseChecklist items={close.items} year={2026} scope="preview" />
    </main>
  );
}
