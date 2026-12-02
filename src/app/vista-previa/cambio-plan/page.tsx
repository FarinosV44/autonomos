import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PlanChangeSummary } from "@/components/app/plan/PlanChangeSummary";
import { SITE } from "@/content/site";
import type { PlanChangePreview } from "@/server/billing/plan-change";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Vista previa del cambio de plan", robots: { index: false, follow: false } };

/**
 * Vista previa del resumen de cambio de plan SIN sesión ni Stripe, solo para las pruebas end-to-end (accesibilidad, importes con IVA
 * y textos de subida y bajada). Solo existe con UI_PREVIEW=1 en el servidor (lo fija playwright.config.ts); en cualquier otro entorno,
 * 404 y nunca en producción. Los importes son de ejemplo y no se cobra nada: el botón queda desactivado.
 */
const day = (iso: string) => new Date(iso).toISOString();

const upgrade: PlanChangePreview = {
  kind: "upgrade",
  current: { plan: "digital", interval: "monthly" },
  target: { plan: "pro", interval: "monthly", founder: false },
  prorationDate: 1_780_000_000,
  dueNow: { baseCents: 1000, taxCents: 210, totalCents: 1210, taxPercent: 21 },
  lines: [
    { description: "Tiempo sin usar en Digital", amountCents: -300 },
    { description: "Tiempo restante en Pro", amountCents: 1300 },
  ],
  effectiveAt: day("2026-12-02T10:00:00Z"),
  then: { baseCents: 1990, taxCents: 418, totalCents: 2408, taxPercent: 21, at: day("2026-12-20T00:00:00Z"), estimated: true },
  confirmCents: 1210,
  blockers: [],
};

const downgrade: PlanChangePreview = {
  kind: "downgrade",
  current: { plan: "pro", interval: "monthly" },
  target: { plan: "digital", interval: "monthly", founder: true },
  prorationDate: 1_780_000_000,
  dueNow: null,
  lines: [],
  effectiveAt: day("2026-12-20T00:00:00Z"),
  then: { baseCents: 690, taxCents: 145, totalCents: 835, taxPercent: 21, at: day("2026-12-20T00:00:00Z"), estimated: false },
  confirmCents: 835,
  blockers: [{ meter: "storage", label: "Almacenamiento", used: 3000, limit: 2048, unit: "MB" }],
};

export default function Page() {
  if (process.env.UI_PREVIEW !== "1" || SITE.isProduction) notFound();
  return (
    <main id="contenido" className="mx-auto max-w-2xl space-y-6 px-4 py-10">
      <h1 className="text-2xl font-[750]">Cambio de plan (vista previa)</h1>
      <div data-testid="preview-upgrade">
        <PlanChangeSummary preview={upgrade} />
      </div>
      <div data-testid="preview-downgrade">
        <PlanChangeSummary preview={downgrade} />
      </div>
    </main>
  );
}
