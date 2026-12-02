import type { PayablesResult, ReceivablesResult } from "@cuadra/tax-engine";
import { AppLink } from "@/components/app/ui/AppLink";
import type { OpenItem } from "@/lib/open-items";
import { Alert } from "./ui/Alert";
import { Card } from "./ui/Card";
import { formatCents, shortDate } from "./ui/money";
import { Pill } from "./ui/Pill";

const days = (n: number) => `${n} ${n === 1 ? "día" : "días"}`;

function statusPill(i: OpenItem, side: "cobro" | "pago") {
  if (i.overdueDays !== null) return <Pill tone="stop">Vencida hace {days(i.overdueDays)}</Pill>;
  if (side === "pago" && i.dueSoon) return <Pill tone="warn">Vence pronto</Pill>;
  return null;
}

function Side({ title, testId, side, count, totalCents, overdueCount, overdueTotalCents, items, emptyText, listHref, listLabel }: {
  title: string;
  testId: string;
  side: "cobro" | "pago";
  count: number;
  totalCents: number;
  overdueCount: number;
  overdueTotalCents: number;
  items: readonly OpenItem[];
  emptyText: string;
  listHref: string;
  listLabel: string;
}) {
  return (
    <section aria-labelledby={`${testId}-h`} data-testid={testId} className="min-w-0 rounded-xl border border-linea-suave bg-papel/70 p-4">
      <h3 id={`${testId}-h`} className="text-base font-[700]">{title}</h3>
      {count === 0 ? (
        <p className="mt-2 text-tinta-2">{emptyText}</p>
      ) : (
        <>
          <p className="cifra mt-1 text-2xl font-[750]" data-testid={`${testId}-total`}>{formatCents(totalCents)}</p>
          <p className="text-sm text-tinta-3">
            {count} {count === 1 ? "factura" : "facturas"}
            {overdueCount > 0 && <> · <strong className="text-aviso">{overdueCount} {overdueCount === 1 ? "vencida" : "vencidas"} ({formatCents(overdueTotalCents)})</strong></>}
          </p>
          <ul className="mt-3 divide-y divide-linea-suave" data-testid={`${testId}-list`}>
            {items.map((i) => {
              const pill = statusPill(i, side);
              return (
                <li key={i.id} className={`flex flex-wrap items-start justify-between gap-x-3 gap-y-1 py-2.5 ${i.overdueDays !== null ? "border-l-4 border-aviso pl-3" : ""}`} data-overdue={i.overdueDays !== null ? "true" : undefined}>
                  <span className="min-w-0 romper">
                    <AppLink href={`/app/facturas/${i.id}/`} className="font-medium underline-offset-2 hover:underline">
                      {i.name ?? "Sin nombre"}
                      <span className="sr-only">{i.number ? `, factura ${i.number}` : ""}</span>
                    </AppLink>
                    <span className="block text-sm text-tinta-3">
                      {i.number ? `Nº ${i.number} · ` : ""}
                      {i.dueDate ? `Vence el ${shortDate(i.dueDate)}` : `Emitida el ${shortDate(i.issueDate)} · sin vencimiento`}
                    </span>
                  </span>
                  <span className="text-right">
                    <span className="cifra block font-semibold">{formatCents(i.totalCents)}</span>
                    {pill}
                  </span>
                </li>
              );
            })}
          </ul>
          {count > items.length && <p className="mt-1 text-sm text-tinta-3">Y {count - items.length} más.</p>}
          <p className="mt-2 text-sm">
            <AppLink href={listHref} className="font-medium underline underline-offset-2 hover:text-tinta">{listLabel}</AppLink>
          </p>
        </>
      )}
    </section>
  );
}

/**
 * «Pendientes de cobro y de pago»: lo que te deben tus clientes y lo que debes a tus proveedores, con los vencidos
 * resaltados y un aviso. Las sumas y los vencimientos son del motor (`analyzeReceivables`, `analyzePayables`).
 */
export function PendingItemsCard({ receivables, payables, receivableItems, payableItems }: { receivables: ReceivablesResult; payables: PayablesResult; receivableItems: readonly OpenItem[]; payableItems: readonly OpenItem[] }) {
  const overdue = receivables.overdueCount + payables.overdueCount;
  const net = receivables.pendingTotalCents - payables.pendingTotalCents;
  const nothing = receivables.pendingCount === 0 && payables.pendingCount === 0;
  return (
    <Card
      id="pendientes"
      testId="pending-items"
      title="Pendientes de cobro y de pago"
      description="Lo que te deben tus clientes y lo que debes a tus proveedores. Marca una factura como cobrada o pagada cuando se salde."
    >
      {nothing ? (
        <p className="text-tinta-2">No tienes nada pendiente. Si una factura aún no está cobrada o pagada, márcala al registrarla y la verás aquí con su vencimiento.</p>
      ) : (
        <div className="space-y-4">
          {overdue > 0 && (
            <Alert tone="error" title={`${overdue} ${overdue === 1 ? "factura vencida" : "facturas vencidas"}`} testId="pending-overdue">
              {receivables.overdueCount > 0 && <>Te deben {formatCents(receivables.overdueTotalCents)} fuera de plazo ({receivables.overdueCount} {receivables.overdueCount === 1 ? "factura" : "facturas"}): conviene reclamarlo. </>}
              {payables.overdueCount > 0 && <>Tienes {formatCents(payables.overdueTotalCents)} por pagar fuera de plazo ({payables.overdueCount} {payables.overdueCount === 1 ? "factura" : "facturas"}).</>}
            </Alert>
          )}
          {payables.dueSoonCount > 0 && (
            <Alert tone="warn" title={`${payables.dueSoonCount} ${payables.dueSoonCount === 1 ? "pago vence" : "pagos vencen"} en los próximos días`} testId="pending-due-soon">
              Suman {formatCents(payables.dueSoonTotalCents)}.
            </Alert>
          )}
          <div className="grid gap-4 md:grid-cols-2">
            <Side
              title="Te deben"
              testId="receivables-side"
              side="cobro"
              count={receivables.pendingCount}
              totalCents={receivables.pendingTotalCents}
              overdueCount={receivables.overdueCount}
              overdueTotalCents={receivables.overdueTotalCents}
              items={receivableItems}
              emptyText="Ninguna factura emitida pendiente de cobro."
              listHref="/app/facturas/?tipo=ingreso&filtro=pendientes"
              listLabel="Ver las facturas por cobrar"
            />
            <Side
              title="Debes"
              testId="payables-side"
              side="pago"
              count={payables.pendingCount}
              totalCents={payables.pendingTotalCents}
              overdueCount={payables.overdueCount}
              overdueTotalCents={payables.overdueTotalCents}
              items={payableItems}
              emptyText="Ninguna factura de gastos pendiente de pago."
              listHref="/app/facturas/?tipo=gasto&filtro=por-pagar"
              listLabel="Ver las facturas por pagar"
            />
          </div>
          {receivables.pendingCount > 0 && payables.pendingCount > 0 && (
            <p className="text-tinta-2" data-testid="pending-net">
              {net >= 0 ? <>Si hoy se saldara todo, entrarían <strong className="text-tinta">{formatCents(net)}</strong> más de los que salen.</> : <>Si hoy se saldara todo, saldrían <strong className="text-tinta">{formatCents(-net)}</strong> más de los que entran.</>}
            </p>
          )}
        </div>
      )}
    </Card>
  );
}
