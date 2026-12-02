import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BankImporter } from "@/components/app/BankImporter";
import { BankReconciliation } from "@/components/app/BankReconciliation";
import { SITE } from "@/content/site";
import { BANK_LIMITS } from "@/lib/bank";
import { proposeMatches, type MatchInvoice, type MatchMovement } from "@/lib/bank/match";
import { briefOf, buildProposalViews, type MatchedView, type MovementBrief, type StatementView } from "@/lib/bank/view";
import type { StatementPreview } from "@/app/app/conciliacion/actions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Vista previa de la conciliación bancaria", robots: { index: false, follow: false } };

/**
 * Vista previa de la conciliación SIN sesión, solo para las pruebas end-to-end (accesibilidad y desbordamiento en móvil):
 * el área privada exige sesión de Supabase y el e2e no la tiene. Solo existe con UI_PREVIEW=1 (lo fija playwright.config.ts);
 * en cualquier otro entorno responde 404. Datos de ejemplo SINTÉTICOS. `?caso=con-propuestas` (por defecto), `vacio` (sin
 * extractos) o `columnas` (paso de revisión de un CSV con el mapeo de columnas). Los botones no guardan nada: no hay sesión.
 */
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const inv = (n: number, p: Partial<MatchInvoice>): MatchInvoice => ({ id: id(n), direction: "issued", number: null, issueDate: "2026-10-20", dueDate: null, counterpartyName: null, counterpartyTaxId: null, totalCents: 0, ...p });
const INVOICES: MatchInvoice[] = [
  inv(1, { number: "F-2026-0012", dueDate: "2026-11-03", counterpartyName: "Reformas Lopez SL", totalCents: 121_000 }),
  inv(2, { number: "2026/0007", issueDate: "2026-10-25", dueDate: "2026-11-25", counterpartyName: "Estudio Marina", totalCents: 60_500 }),
  inv(3, { direction: "received", number: "G-77", issueDate: "2026-10-30", dueDate: "2026-11-12", counterpartyName: "Proveedor de Software SL", counterpartyTaxId: "B12345674", totalCents: 36_300 }),
  inv(4, { direction: "received", number: "P-1", issueDate: "2026-11-05", counterpartyName: "Papeleria Central", totalCents: 1_595 }),
  inv(5, { number: "A-1", dueDate: "2026-12-01", counterpartyName: "Cliente con un nombre larguísimo que debe ajustarse sin desbordar la tarjeta en móvil Sociedad Limitada", totalCents: 50_000 }),
  inv(6, { number: "B-1", dueDate: "2026-12-02", counterpartyName: "Otro cliente distinto SL", totalCents: 50_000 }),
];
const MOVEMENTS: Array<MatchMovement & { concept: string }> = [
  { id: id(101), valueDate: "2026-11-03", amountCents: 121_000, concept: "TRANSFERENCIA DE REFORMAS LOPEZ SL FACTURA F-2026-0012" },
  { id: id(102), valueDate: "2026-11-07", amountCents: -1_595, concept: "COMPRA TARJ. PAPELERIA CENTRAL" },
  { id: id(103), valueDate: "2026-11-12", amountCents: -36_300, concept: "RECIBO PROVEEDOR DE SOFTWARE SL B12345674 FRA G-77" },
  { id: id(104), valueDate: "2026-11-20", amountCents: 60_500, concept: "TRANSF. ESTUDIO MARINA PAGO FRA 2026/0007" },
  { id: id(105), valueDate: "2026-12-01", amountCents: 50_000, concept: "INGRESO POR TRANSFERENCIA SIN CONCEPTO_MUY_LARGO_SIN_ESPACIOS_PARA_COMPROBAR_QUE_NO_DESBORDA_EN_MOVIL_0123456789" },
  { id: id(106), valueDate: "2026-11-15", amountCents: -29_400, concept: "CUOTA AUTONOMOS" },
];

const PREVIEW: Extract<StatementPreview, { ok: true }> = {
  ok: true,
  source: "csv",
  fileName: "extracto-sintetico.csv",
  accounts: [{ label: null, from: "2026-11-03", to: "2026-11-20", count: 4 }],
  movements: 4,
  incomeCents: 181_500,
  outgoingCents: 37_895,
  rows: [
    { valueDate: "2026-11-03", amountCents: 121_000, concept: "TRANSFERENCIA DE REFORMAS LOPEZ SL FACTURA F-2026-0012" },
    { valueDate: "2026-11-07", amountCents: -1_595, concept: "COMPRA TARJ. PAPELERIA CENTRAL" },
    { valueDate: "2026-11-12", amountCents: -36_300, concept: "RECIBO PROVEEDOR DE SOFTWARE SL B12345674 FRA G-77" },
    { valueDate: "2026-11-20", amountCents: 60_500, concept: "TRANSF. ESTUDIO MARINA PAGO FRA 2026/0007" },
  ],
  warnings: ["Se han ignorado las 2 primeras filas, anteriores a la cabecera."],
  rowErrors: [{ line: 9, message: "«31/02/2026» no es una fecha válida (se espera dd/mm/aaaa)." }],
  rowErrorCount: 1,
  skipped: 0,
  csv: { headers: ["Fecha operación", "Fecha valor", "Concepto", "Observaciones", "Importe", "Saldo"], mapping: { date: 0, valueDate: 1, concept: 2, concept2: 3, amount: 4, debit: null, credit: null, sign: null, currency: null }, split: false },
};

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  // Nunca en producción, aunque alguien fije la variable por error.
  if (process.env.UI_PREVIEW !== "1" || SITE.isProduction) notFound();
  const sp = await searchParams;
  const caso = sp.caso === "vacio" || sp.caso === "columnas" ? sp.caso : "con-propuestas";
  const kb = Math.round(BANK_LIMITS.maxBytes / 1000);

  if (caso === "columnas") {
    return (
      <main id="contenido" className="mx-auto max-w-5xl space-y-6 px-4 py-10">
        <h1 className="text-2xl font-[750]">Conciliación bancaria: revisar un CSV (vista previa)</h1>
        <BankImporter maxKb={kb} maxMovements={BANK_LIMITS.maxMovements} initialPreview={PREVIEW} />
      </main>
    );
  }

  const withProposals = caso === "con-propuestas";
  const movements = withProposals ? MOVEMENTS : [];
  const proposals = proposeMatches(movements, INVOICES);
  const briefs = new Map<string, MovementBrief>(movements.map((m) => [m.id, { id: m.id, valueDate: m.valueDate, amountCents: m.amountCents, concept: m.concept }]));
  const views = buildProposalViews(proposals, briefs, new Map(INVOICES.map((i) => [i.id, i])));
  const proposed = new Set(proposals.map((p) => p.movementId));
  const unmatched = [...briefs.values()].filter((m) => !proposed.has(m.id));
  const matched: MatchedView[] = withProposals
    ? [{ movement: { id: id(201), valueDate: "2026-10-28", amountCents: 30_250, concept: "PAGO FRA 2026/0003" }, invoice: briefOf(inv(7, { number: "2026/0003", counterpartyName: "Cliente al día SA", totalCents: 30_250 })), matchedAt: "2026-11-30T09:00:00Z" }]
    : [];
  const statements: StatementView[] = withProposals
    ? [
        { id: id(301), source: "norma43", label: "···· 6789", fileName: "extracto-noviembre.n43", from: "2026-11-01", to: "2026-11-30", count: 4, createdAt: "2026-11-30T09:00:00Z", locked: false },
        { id: id(302), source: "csv", label: null, fileName: "octubre.csv", from: "2026-10-01", to: "2026-10-31", count: 12, createdAt: "2026-11-02T09:00:00Z", locked: true },
      ]
    : [];

  return (
    <main id="contenido" className="mx-auto max-w-5xl space-y-6 px-4 py-10">
      <h1 className="text-2xl font-[750]">Conciliación bancaria (vista previa)</h1>
      <BankImporter maxKb={kb} maxMovements={BANK_LIMITS.maxMovements} />
      <BankReconciliation proposals={views} unmatched={unmatched} unmatchedTotal={unmatched.length} matched={matched} statements={statements} />
    </main>
  );
}
