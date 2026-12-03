import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CourtesyPanel, type CourtesyPanelProps } from "@/components/admin/CourtesyPanel";
import { SITE } from "@/content/site";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Vista previa del panel de cortesía", robots: { index: false, follow: false } };

/**
 * Vista previa del panel «Cortesía» de la ficha de usuario del backoffice SIN sesión de admin, solo para las pruebas end-to-end
 * (accesibilidad y desbordes). Solo existe con UI_PREVIEW=1 en el servidor (lo fija playwright.config.ts); en cualquier otro entorno, 404 y
 * nunca en producción. Datos de ejemplo con fecha fija; las acciones no hacen nada (no escriben ni tocan Stripe).
 */
async function noop(): Promise<void> {
  "use server";
}

const NOW = new Date("2026-12-03T10:00:00Z");
const plans: CourtesyPanelProps["plans"] = [
  { id: "digital", name: "Digital" },
  { id: "pro", name: "Pro" },
  { id: "profesional", name: "Con asesor" },
];
const packs = [{ id: "scans_25", label: "25 lecturas de documentos con IA", quantity: 25, active: false }];
const common = { now: NOW, plans, packs, giftRef: "33333333-3333-4333-8333-333333333333", grantAction: noop, revokeAction: noop, giftAction: noop } as const;

const active: CourtesyPanelProps = {
  ...common,
  userId: "11111111-1111-4111-8111-111111111111",
  courtesy: { state: "active", plan: "pro", expiresAt: "2027-02-10T22:59:59.000Z", reason: "Cliente piloto del despacho, acordado por teléfono con un motivo bastante largo para comprobar el ajuste de línea en pantallas estrechas" },
  givenBy: "admin@asesoriafiscaldigital.es",
  seen: "2026-12-01T09:00:00.000Z",
  extras: { founder: true, limits: true },
  paying: { planName: "Digital" },
  effective: { planName: "Pro", originText: "Cortesía hasta el 10/02/2027" },
  purchases: [
    { id: "p1", label: "25 lecturas de documentos con IA", quantity: 25, remaining: 25, purchasedAt: "2026-12-01T09:00:00Z", expiresAt: "2027-12-01T09:00:00Z", status: "active", courtesy: true },
    { id: "p2", label: "25 lecturas de documentos con IA", quantity: 25, remaining: 3, purchasedAt: "2026-10-01T09:00:00Z", expiresAt: null, status: "active", courtesy: false },
  ],
};

const none: CourtesyPanelProps = {
  ...common,
  userId: "22222222-2222-4222-8222-222222222222",
  courtesy: { state: "none" },
  givenBy: null,
  seen: "",
  extras: null,
  paying: null,
  effective: { planName: "Gratis", originText: "Gratis" },
  purchases: [],
};

const expired: CourtesyPanelProps = {
  ...none,
  userId: "44444444-4444-4444-8444-444444444444",
  courtesy: { state: "expired", plan: "digital", expiresAt: "2026-11-10T22:59:59.000Z", reason: "Prueba de un mes" },
  givenBy: "admin@asesoriafiscaldigital.es",
  seen: "2026-10-10T09:00:00.000Z",
};

/** Un estado por carga (`?estado=activa|ninguna|caducada`): el panel usa identificadores fijos, como en la ficha. */
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (process.env.UI_PREVIEW !== "1" || SITE.isProduction) notFound();
  const sp = await searchParams;
  const estado = Array.isArray(sp.estado) ? sp.estado[0] : sp.estado;
  const props = estado === "ninguna" ? { ...none, result: "motivo" } : estado === "caducada" ? expired : { ...active, result: "ampliada" };
  return (
    <main id="contenido" className="mx-auto max-w-3xl px-4 py-10">
      <h1 className="text-2xl font-[750]">Cortesía de plan (vista previa)</h1>
      <CourtesyPanel {...props} />
    </main>
  );
}
