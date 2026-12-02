import { Alert, Card } from "@/components/app/ui";
import { getPlan } from "@/content/pricing";
import { formatDate, formatEur } from "@/lib/format";
import type { Money, PlanChangePreview } from "@/server/billing/plan-change";

/**
 * Resumen de un cambio de plan ANTES de confirmarlo: qué se cobra hoy (base, IVA y total), qué pasará en la próxima renovación y, en una
 * bajada, que no se cobra nada ahora y cuándo entra el plan nuevo. Solo servidor y sin JavaScript de cliente. Los importes vienen del
 * servidor (Stripe), nunca del navegador. Sin `action` (vista previa de pruebas) el botón queda desactivado.
 */
const eur = (cents: number) => formatEur(cents / 100);
const day = (iso: string) => formatDate(iso.slice(0, 10));
const every = (i: "monthly" | "yearly") => (i === "monthly" ? "cada mes" : "cada año");
const vat = (m: Money) => `IVA${m.taxPercent !== null ? ` (${new Intl.NumberFormat("es-ES").format(m.taxPercent)} %)` : ""}`;

function MoneyRows({ m, totalLabel, testId }: { m: Money; totalLabel: string; testId: string }) {
  return (
    <dl className="cifra grid grid-cols-[1fr_auto] gap-x-4 gap-y-0.5" data-testid={testId}>
      <dt className="text-tinta-2">Base</dt>
      <dd className="text-right">{eur(m.baseCents)}</dd>
      <dt className="text-tinta-2">{vat(m)}</dt>
      <dd className="text-right">{eur(m.taxCents)}</dd>
      <dt className="font-bold">{totalLabel}</dt>
      <dd className="text-right font-bold" data-testid={`${testId}-total`}>
        {eur(m.totalCents)}
      </dd>
    </dl>
  );
}

export function PlanChangeSummary({ preview, action, hidden }: { preview: PlanChangePreview; action?: (form: FormData) => Promise<void>; hidden?: Record<string, string> }) {
  const from = getPlan(preview.current.plan);
  const to = getPlan(preview.target.plan);
  const blocked = preview.blockers.length > 0;
  const upgrade = preview.kind === "upgrade";
  const credit = upgrade && preview.dueNow !== null && preview.dueNow.totalCents <= 0;
  return (
    <Card title={`${from.name} (${preview.current.interval === "monthly" ? "mensual" : "anual"}) → ${to.name} (${preview.target.interval === "monthly" ? "mensual" : "anual"})`} testId="plan-change-summary">
      <p className="text-tinta-2" data-testid="plan-change-kind">
        {upgrade ? "El cambio es inmediato: se cobra hoy la diferencia, calculada por Stripe según los días que te quedan." : `No se cobra nada hoy. Sigues con ${from.name} hasta el ${day(preview.effectiveAt)} y desde entonces pasas a ${to.name}.`}
      </p>
      {preview.target.founder && <p className="mt-2 text-sm font-medium text-cuadra-oscuro">Se aplica tu precio de cliente fundador.</p>}

      {upgrade && preview.dueNow && (
        <div className="mt-4">
          <p className="font-semibold">{credit ? "Hoy no se cobra nada" : "Se cobra hoy"}</p>
          <MoneyRows m={preview.dueNow} totalLabel={credit ? "Saldo a tu favor" : "Total a pagar hoy"} testId="plan-change-due" />
          {preview.lines.length > 0 && (
            <details className="mt-3 text-sm">
              <summary className="cursor-pointer font-medium">Detalle del prorrateo</summary>
              <ul className="cifra mt-2 space-y-1">
                {preview.lines.map((l, i) => (
                  <li key={i} className="flex justify-between gap-4">
                    <span className="min-w-0 romper text-tinta-2">{l.description}</span>
                    <span>{eur(l.amountCents)}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}

      <div className="mt-4 border-t border-linea-suave pt-4">
        <p className="font-semibold">
          {upgrade ? (
            <>
              Después, {every(preview.target.interval)}
              <span className="font-normal"> · primera renovación el {day(preview.then.at)}</span>
            </>
          ) : (
            <>
              Desde el {day(preview.effectiveAt)}, {every(preview.target.interval)} con {to.name}
            </>
          )}
        </p>
        {preview.then.estimated && <p className="mt-1 text-sm font-medium text-hacienda-fuerte">Estimado con el precio del plan: Stripe confirma el importe final al cobrar.</p>}
        <MoneyRows m={preview.then} totalLabel="Total" testId="plan-change-then" />
      </div>

      {blocked && (
        <Alert tone="error" title={`Con lo que tienes guardado no cabes en ${to.name}`} className="mt-4" testId="plan-change-blocked">
          <ul className="list-disc pl-5">
            {preview.blockers.map((b) => (
              <li key={b.meter}>
                {b.label}: usas {new Intl.NumberFormat("es-ES").format(b.used)} {b.unit} y {to.name} incluye {new Intl.NumberFormat("es-ES").format(b.limit)}.
              </li>
            ))}
          </ul>
          <p className="mt-1">Libera espacio o elimina elementos y vuelve a intentarlo, o quédate en tu plan actual.</p>
        </Alert>
      )}

      <form action={action} className="mt-5 flex flex-wrap items-center gap-3">
        {Object.entries(hidden ?? {}).map(([k, v]) => (
          <input key={k} type="hidden" name={k} value={v} />
        ))}
        <button className="btn btn-primario" disabled={blocked || !action} data-testid="plan-change-confirm">
          {upgrade ? `Confirmar y pagar ${preview.dueNow && !credit ? eur(preview.dueNow.totalCents) : ""}`.trim() : `Programar el cambio a ${to.name}`}
        </button>
      </form>
      <p className="mt-2 text-xs text-tinta-3">{upgrade ? "Si el pago falla, tu plan no cambia. " : "Puedes retirar el cambio programado antes de esa fecha. "}El total incluye el IVA.</p>
    </Card>
  );
}
