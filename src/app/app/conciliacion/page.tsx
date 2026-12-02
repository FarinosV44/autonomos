import type { Metadata } from "next";
import { BankImporter } from "@/components/app/BankImporter";
import { BankReconciliation } from "@/components/app/BankReconciliation";
import { UpgradeNotice } from "@/components/app/UpgradeNotice";
import { Alert, MOVIMIENTOS_TABS, PageHeader, RouteTabs } from "@/components/app/ui";
import { BANK_LIMITS } from "@/lib/bank";
import { MAX_CANDIDATES_PER_AMOUNT, proposeMatchesDetailed } from "@/lib/bank/match";
import { briefOf, buildProposalViews, type MatchedView, type MovementBrief, type StatementView } from "@/lib/bank/view";
import { FEATURE_NAME, featureAccess } from "@/server/billing/features";
import { loadMatched, loadOpenInvoices, loadPendingMovements, loadStatements, toMatchInvoice } from "@/server/bank/store";
import { requireSessionUser } from "@/server/session";

export const metadata: Metadata = { title: "Conciliación bancaria", robots: { index: false, follow: false } };

/** Avisos tras una acción (lista cerrada: la página nunca muestra texto que llegue en la URL). */
const AVISOS: Record<string, { tone: "success" | "info" | "warn" | "error"; text: (n: string, f: string) => string }> = {
  confirmadas: { tone: "success", text: (n, f) => `${n === "1" ? "1 coincidencia confirmada" : `${n} coincidencias confirmadas`}: las facturas ya constan como cobradas o pagadas, con la fecha valor del movimiento.${f !== "0" ? ` ${f} no se ha podido confirmar (ver el motivo más abajo).` : ""}` },
  no_confirmadas: { tone: "error", text: () => "No se ha confirmado ninguna coincidencia." },
  nada_seleccionado: { tone: "warn", text: () => "No has marcado ninguna coincidencia." },
  demasiadas: { tone: "warn", text: () => "Has marcado demasiadas a la vez (máximo 200). Confirma en tandas." },
  deshecho: { tone: "info", text: () => "Emparejamiento deshecho: la factura vuelve a estar pendiente y el movimiento, sin casar." },
  deshecho_sin_factura: { tone: "info", text: () => "El movimiento queda sin casar. La factura no se ha tocado porque ya no estaba pagada con esa fecha (la habías cambiado)." },
  deshacer_bloqueado: { tone: "error", text: () => "No se puede deshacer: el trimestre en que cae la fecha de pago de esa factura ya está presentado y, en un gasto con retención, esa fecha forma parte del 111 o del 115. Si te equivocaste, habla con tu asesor." },
  extracto_borrado: { tone: "info", text: () => "Extracto borrado." },
  extracto_bloqueado: { tone: "error", text: () => "No se puede borrar: tiene movimientos casados con facturas. Deshaz antes esos emparejamientos." },
  borrar_sin_confirmar: { tone: "warn", text: () => "Marca la casilla de confirmación para borrar el extracto." },
  plan: { tone: "warn", text: () => "La conciliación bancaria no está incluida en tu plan." },
  mfa: { tone: "error", text: () => "Necesitas verificar tu segundo factor para esto." },
  ritmo: { tone: "warn", text: () => "Demasiados intentos seguidos; espera un minuto." },
  error: { tone: "error", text: () => "No se ha podido completar la acción. Inténtalo de nuevo." },
};

/** Motivo del primer fallo de una confirmación (lista cerrada, el código llega de la base de datos vía la acción). */
const MOTIVOS: Record<string, string> = {
  movement_already_matched: "El movimiento ya estaba casado.",
  movement_not_found: "El movimiento ya no existe.",
  invoice_not_found: "La factura ya no existe.",
  invoice_not_pending: "La factura ya no está pendiente (alguien la marcó como cobrada o pagada, o la anuló).",
  invoice_already_matched: "Esa factura ya está casada con otro movimiento.",
  amount_mismatch: "El importe del movimiento ya no coincide con el de la factura.",
  period_filed: "El trimestre de esa factura está presentado y la fecha de pago de un gasto con retención forma parte del 111 o del 115: no se puede cambiar.",
  invoice_not_editable: "La factura está anulada.",
  mfa_required: "Necesitas verificar tu segundo factor.",
  error: "Error inesperado.",
};

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const count = (v: string) => (/^\d{1,4}$/.test(v) ? v : "0");

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { supabase, user } = await requireSessionUser("/app/conciliacion/");
  const sp = await searchParams;
  const aviso = AVISOS[one(sp.aviso)];
  const motivo = MOTIVOS[one(sp.motivo)];
  const access = await featureAccess(supabase, user.id, "conciliacion");

  const header = (
    <>
      <PageHeader
        title="Conciliación bancaria"
        description="Sube el extracto de tu banco (Norma 43 o CSV) y te proponemos qué factura cobra o paga cada movimiento. Tú confirmas y la factura pasa a cobrada o pagada con la fecha valor del banco."
      />
      <RouteTabs label="Ingresos y gastos" items={MOVIMIENTOS_TABS} current="conciliacion" />
    </>
  );
  if (!access.allowed) {
    return (
      <div className="space-y-6">
        {header}
        <UpgradeNotice name={FEATURE_NAME.conciliacion} plan={access.requiredPlan} />
      </div>
    );
  }

  const [pending, openRows, matchedData, statementData] = await Promise.all([
    loadPendingMovements(supabase, user.id),
    loadOpenInvoices(supabase, user.id),
    loadMatched(supabase, user.id),
    loadStatements(supabase, user.id),
  ]);
  const invoices = openRows.map(toMatchInvoice);
  const movements = new Map<string, MovementBrief>(pending.rows.map((m) => [m.id, { id: m.id, valueDate: m.value_date, amountCents: Number(m.amount_cents), concept: m.concept }]));
  const { proposals, skippedTooMany, skippedBudget } = proposeMatchesDetailed(
    pending.rows.map((m) => ({ id: m.id, valueDate: m.value_date, amountCents: Number(m.amount_cents), concept: m.concept, reference: m.reference })),
    invoices,
  );
  const views = buildProposalViews(proposals, movements, new Map(invoices.map((i) => [i.id, i])));
  const proposed = new Set(proposals.map((p) => p.movementId));
  const unmatched = [...movements.values()].filter((m) => !proposed.has(m.id));
  const matched: MatchedView[] = matchedData.rows.map((m) => {
    const inv = m.matched_invoice_id ? matchedData.invoices.get(m.matched_invoice_id) : undefined;
    return { movement: { id: m.id, valueDate: m.value_date, amountCents: Number(m.amount_cents), concept: m.concept }, invoice: inv ? briefOf(toMatchInvoice(inv)) : null, matchedAt: m.matched_at };
  });
  const statements: StatementView[] = statementData.rows.map((s) => ({
    id: s.id,
    source: s.source,
    label: s.account_label,
    fileName: s.file_name,
    from: s.period_from,
    to: s.period_to,
    count: s.movements_count,
    createdAt: s.created_at,
    locked: statementData.lockedIds.has(s.id),
  }));

  return (
    <div className="space-y-6">
      {header}
      {aviso && (
        <Alert tone={aviso.tone} testId="bank-notice">
          {aviso.text(count(one(sp.n)), count(one(sp.fallos)))}
          {one(sp.aviso) === "confirmadas" || one(sp.aviso) === "no_confirmadas" ? (motivo ? ` ${motivo}` : "") : ""}
        </Alert>
      )}
      {skippedTooMany.length > 0 && (
        <Alert tone="warn" testId="bank-too-many">
          {skippedTooMany.length === 1 ? "1 movimiento no se ha emparejado" : `${skippedTooMany.length} movimientos no se han emparejado`}: hay más de {MAX_CANDIDATES_PER_AMOUNT} facturas pendientes con exactamente su importe y adivinar cuál toca no sería fiable. Aparecen más abajo como «sin coincidencia»; marca a mano la factura correspondiente como cobrada o pagada.
        </Alert>
      )}
      {skippedBudget.length > 0 && (
        <Alert tone="warn" testId="bank-budget">
          {skippedBudget.length === 1 ? "1 movimiento no se ha emparejado" : `${skippedBudget.length} movimientos no se han emparejado`} porque hay demasiados a la vez. Confirma las coincidencias propuestas y vuelve a abrir la página para que se calculen las siguientes.
        </Alert>
      )}
      <BankImporter maxKb={Math.round(BANK_LIMITS.maxBytes / 1000)} maxMovements={BANK_LIMITS.maxMovements} />
      <BankReconciliation proposals={views} unmatched={unmatched.slice(0, 100)} unmatchedTotal={Math.max(pending.total - proposals.length, unmatched.length)} matched={matched} statements={statements} />
    </div>
  );
}
