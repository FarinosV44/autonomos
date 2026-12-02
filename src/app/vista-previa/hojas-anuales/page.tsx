import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AnnualNotApplicable, AnnualSheetView, AnnualYearNav } from "@/components/app/AnnualSheetView";
import { YearNotice } from "@/components/app/YearNotice";
import { AccountWarnings } from "@/components/app/AccountWarnings";
import { SITE } from "@/content/site";
import { isAnnualModel, type AnnualModel } from "@/lib/annual-sheet";
import { summarize, type InvoiceRow, type ProfileRow } from "@/server/account";
import { buildAnnualSheet } from "@/server/annual";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Vista previa de las hojas anuales", robots: { index: false, follow: false } };

/**
 * Vista previa de las hojas anuales (390, 347, 190 y 180) SIN sesión, solo para las pruebas end-to-end (accesibilidad y
 * desbordamiento en móvil): el área privada exige sesión de Supabase y el e2e no tiene. Solo existe con UI_PREVIEW=1 (lo fija
 * playwright.config.ts); en cualquier otro entorno responde 404. Fecha fija: 15/01/2027 (el ejercicio 2026 ya ha cerrado y el 2027
 * acaba de empezar). `?modelo=` elige el modelo (390 por defecto) y `?caso=2027` enseña el ejercicio 2027 con sus parámetros provisionales.
 */
const profile: ProfileRow = {
  id: "00000000-0000-4000-8000-000000000001", full_name: "Ana", region: "madrid", entity_type: "autonomo", irpf_regime: "directa",
  has_employees: true, rents_premises: true, intra_eu: false, birth_year: 1985, descendants_ages: [], onboarding_step: "done",
};
let n = 0;
const inv = (date: string, direction: "issued" | "received", baseCents: number, extra: Partial<InvoiceRow> = {}): InvoiceRow => ({
  id: `00000000-0000-4000-8000-${String(1000 + n++).padStart(12, "0")}`, direction, number: null, issue_date: date, counterparty_name: null, concept: null,
  base_cents: baseCents, vat_rate: 21, vat_cents: Math.round(baseCents * 0.21), withholding_cents: 0, total_cents: Math.round(baseCents * 1.21),
  category: null, deductibility: direction === "issued" ? "not_applicable" : "deductible", deductible_share: null, status: "confirmed", ...extra,
});
const ret = (issue: string, paid: string, taxId: string, name: string, base: number, rate: number, kind: "profesional" | "alquiler", category: string) =>
  inv(issue, "received", base, { counterparty_tax_id: taxId, counterparty_name: name, withholding_cents: Math.round(base * (rate / 100)), withholding_rate: rate, withholding_kind: kind, payment_date: paid, category });

function invoices(year: number): InvoiceRow[] {
  const y = String(year);
  return [
    // Ventas trimestrales a clientes con NIF (uno supera el umbral del 347, otro queda cerca y otro no tiene NIF).
    inv(`${y}-02-10`, "issued", 800_000, { counterparty_tax_id: "12345678Z", counterparty_name: "Cliente grande con un nombre bastante largo para comprobar el ajuste en móvil SL" }),
    inv(`${y}-05-10`, "issued", 900_000, { counterparty_tax_id: "12345678Z", counterparty_name: "Cliente grande con un nombre bastante largo para comprobar el ajuste en móvil SL" }),
    inv(`${y}-08-10`, "issued", 225_000, { counterparty_tax_id: "00000000T", counterparty_name: "Cliente cercano al umbral" }),
    inv(`${y}-11-10`, "issued", 500_000, { counterparty_name: "Cliente sin NIF" }),
    inv(`${y}-03-02`, "received", 100_000, { counterparty_tax_id: "00000000T", counterparty_name: "Proveedor de material", category: "material" }),
    // Retenciones: profesionales (111/190) y alquiler (115/180), con la fecha de pago en otro trimestre.
    ret(`${y}-03-20`, `${y}-04-10`, "12345678Z", "Ana Gestora", 100_000, 15, "profesional", "gestoria"),
    ret(`${y}-08-05`, `${y}-08-20`, "12345678Z", "Ana Gestora", 200_000, 15, "profesional", "gestoria"),
    ret(`${y}-10-05`, `${y}-10-06`, "00000000T", "Luis Diseño", 100_000, 7, "profesional", "gestoria"),
    ...["01-05", "04-05", "07-05", "10-05"].map((d) => ret(`${y}-${d}`, `${y}-${d}`, "00000000T", "Casa SL", 80_000, 19, "alquiler", "alquiler")),
  ];
}

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  // Nunca en producción, aunque alguien fije la variable por error.
  if (process.env.UI_PREVIEW !== "1" || SITE.isProduction) notFound();
  const sp = await searchParams;
  const raw = Array.isArray(sp.modelo) ? sp.modelo[0] : sp.modelo;
  const model: AnnualModel = isAnnualModel(raw) ? raw : "390";
  const y2027 = sp.caso === "2027";
  const year = y2027 ? (2027 as const) : (2026 as const);
  const now = new Date(y2027 ? "2027-03-15T12:00:00Z" : "2027-01-15T12:00:00Z");
  const list = invoices(year);
  const summary = summarize(profile, list, year, now);
  const sheet = buildAnnualSheet(model, { profile, invoices: list, year, today: now.toISOString().slice(0, 10), summary });
  return (
    <main id="contenido" className="mx-auto max-w-5xl space-y-6 px-4 py-10">
      <h1 className="text-2xl font-[750]">Hoja anual del modelo {model} (vista previa)</h1>
      <AnnualYearNav model={model} years={[2025, 2026, 2027]} current={year} />
      <YearNotice fy={{ year, currentYear: 2027, unsupported: false, provisional: sheet.provisionalYear }} ignored={0} />
      <AccountWarnings warnings={sheet.warnings} />
      {sheet.notApplicable ? <AnnualNotApplicable text={sheet.notApplicable} /> : <AnnualSheetView sheet={sheet} filing={{ applies: "yes", filed: null }} today={now.toISOString().slice(0, 10)} />}
    </main>
  );
}
