import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LiquidityCard } from "@/components/app/LiquidityCard";
import { MoneyVsTaxPanel } from "@/components/app/MoneyVsTaxPanel";
import { PendingItemsCard } from "@/components/app/PendingItemsCard";
import { SITE } from "@/content/site";
import { buildLiquidity } from "@/server/liquidity";
import { summarize, type InvoiceRow, type ProfileRow } from "@/server/account";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Vista previa de liquidez y pendientes", robots: { index: false, follow: false } };

/**
 * Vista previa de «Tu liquidez real» y «Pendientes de cobro y de pago» SIN sesión, solo para las pruebas end-to-end
 * (accesibilidad y desbordamiento en móvil): el área privada exige sesión de Supabase y el e2e no la tiene. Solo existe
 * con UI_PREVIEW=1 (lo fija playwright.config.ts); en cualquier otro entorno responde 404. Datos de ejemplo con una fecha
 * fija (30/11/2026). `?caso=holgada` (por defecto), `falta` (saldo que no llega) o `vacio` (sin saldo indicado).
 */
const NOW = new Date("2026-11-30T10:00:00Z");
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
  inv("issued", "2026-02-10", 8_000, "Cliente al día", { payment_status: "paid" }),
  inv("issued", "2026-05-10", 6_000, "Cliente con un nombre muy largo que debe ajustarse sin desbordar la tarjeta en móvil S.L.", { payment_status: "paid" }),
  inv("issued", "2026-08-10", 4_000, "Reformas Lopez", { payment_status: "pending", due_date: "2026-09-10" }),
  inv("issued", "2026-11-10", 5_000, "Estudio Marina", { payment_status: "pending", due_date: "2026-12-20" }),
  inv("received", "2026-10-02", 900, "Proveedor de software", { payment_status: "pending", due_date: "2026-11-15" }),
  inv("received", "2026-11-20", 400, "Papelería Central", { payment_status: "pending", due_date: "2026-12-03" }),
  inv("received", "2026-11-22", 300, "Seguro del local", { payment_status: "paid" }),
];

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  // Nunca en producción, aunque alguien fije la variable por error.
  if (process.env.UI_PREVIEW !== "1" || SITE.isProduction) notFound();
  const sp = await searchParams;
  const caso = sp.caso === "falta" || sp.caso === "vacio" ? sp.caso : "holgada";
  const s = summarize(profile, invoices, 2026, NOW);
  const balance = caso === "vacio" ? null : { balanceCents: caso === "falta" ? 50_000 : 4_500_000, balanceDate: "2026-11-28" };
  const liquidity = buildLiquidity(s, balance);
  return (
    <main id="contenido" className="mx-auto max-w-5xl space-y-6 px-4 py-10">
      <h1 className="text-2xl font-[750]">Liquidez y pendientes (vista previa)</h1>
      <MoneyVsTaxPanel
        split={s.moneySplit}
        upcoming={s.upcoming}
        regularization={s.retaRegularization}
        retaBaseMissing={false}
        socialSecurityMonthlyFee={s.socialSecurityMonthlyFee}
        receivables={s.receivables}
        empty={false}
      />
      <LiquidityCard result={liquidity} today={s.today} balanceCents={balance?.balanceCents} balanceDate={balance?.balanceDate} />
      <PendingItemsCard receivables={s.pending.receivables} payables={s.pending.payables} receivableItems={s.pending.receivableItems} payableItems={s.pending.payableItems} />
    </main>
  );
}
