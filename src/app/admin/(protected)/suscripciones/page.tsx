import { Badge, Cell, DataTable, Empty, FilterField, inputClass, KpiGrid, Kpi, Notice, PageHeader, Pager, Row, Section } from "@/components/admin/ui";
import { SiteLink } from "@/components/layout/SiteLink";
import { PLANS } from "@/content/pricing";
import { formatEur } from "@/lib/format";
import { logAdmin } from "@/server/admin/audit";
import { getOverview, listSubscriptions } from "@/server/admin/data";
import { fmtDate, fmtDateTime } from "@/server/admin/format";
import { adminMetadata, requireAdmin } from "@/server/admin/guard";
import { encodeCursor, estimateMrr, listHref, parseCursor, parsePlan, parseStatus, PLAN_LABEL, STATUS_LABEL, SUBSCRIPTION_STATUSES } from "@/server/admin/query";
import { billingEnabled } from "@/server/billing/stripe";

export const dynamic = "force-dynamic";
export const generateMetadata = adminMetadata("Suscripciones y cobros");

const PAGE_SIZE = 50;
const STATUS_TONE = { active: "ok", trialing: "info", past_due: "warn", unpaid: "fail", incomplete: "warn", canceled: "muted" } as const;

export default async function AdminSubscriptions({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const admin = await requireAdmin();
  const sp = await searchParams;
  const status = parseStatus(sp.estado);
  const plan = parsePlan(sp.plan);
  const after = parseCursor(sp.after);
  await logAdmin(admin, "subscriptions.list", "/admin/suscripciones/", { meta: { status, plan, paged: after !== null } });

  const [overview, page] = await Promise.all([getOverview(admin), listSubscriptions(admin, { status, plan, after, limit: PAGE_SIZE })]);
  const byStatus = SUBSCRIPTION_STATUSES.map((s) => ({ s, n: overview.subscriptions_by_status.filter((x) => x.status === s).reduce((a, x) => a + x.n, 0) }));
  const total = byStatus.reduce((a, x) => a + x.n, 0);
  const mrr = estimateMrr(overview.subscriptions_by_status);
  const live = billingEnabled();
  const filters = { estado: status, plan };

  return (
    <>
      <PageHeader title="Suscripciones y cobros" lead="Suscripciones registradas por el webhook de Stripe. Solo lectura: los cambios se hacen en el panel de Stripe." />

      <div className="mb-6">
        {live ? (
          <Notice tone="info" title="Cobro activado (BILLING_ENABLED=true)">
            Las filas reflejan lo que Stripe ha notificado al webhook. Verifica los importes reales en el panel de Stripe: aquí el MRR es una estimación.
          </Notice>
        ) : (
          <Notice tone="warn" title="Cobro desactivado: Stripe no está en marcha">
            No se aceptan pagos (BILLING_ENABLED no es «true» o falta la clave de Stripe), así que no debería haber suscripciones de pago. Una cuenta gratuita no genera fila en esta tabla; si aparece alguna, procede de pruebas.
          </Notice>
        )}
      </div>

      <KpiGrid>
        <Kpi label="Suscripciones registradas" value={total} />
        {byStatus
          .filter((x) => x.s === "active" || x.s === "past_due" || x.s === "canceled")
          .map((x) => (
            <Kpi key={x.s} label={STATUS_LABEL[x.s]} value={x.n} />
          ))}
        <Kpi label="MRR estimado" value={formatEur(mrr.mrr)} sub="Activas × precio mensual, sin IVA" />
      </KpiGrid>

      <Section title="Listado">
        <form method="get" action="/admin/suscripciones/" role="search" aria-label="Filtrar suscripciones" className="mb-4 flex flex-wrap items-end gap-3 rounded-lg border border-linea bg-blanco p-3">
          <FilterField id="f-estado" label="Estado">
            <select id="f-estado" name="estado" defaultValue={status ?? ""} className={inputClass}>
              <option value="">Todos</option>
              {SUBSCRIPTION_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABEL[s]}
                </option>
              ))}
            </select>
          </FilterField>
          <FilterField id="f-plan" label="Plan">
            <select id="f-plan" name="plan" defaultValue={plan ?? ""} className={inputClass}>
              <option value="">Todos</option>
              {PLANS.filter((p) => p.monthly > 0).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </FilterField>
          <div className="flex gap-2">
            <button type="submit" className="btn btn-primario min-h-10 px-4 py-1.5 text-sm">
              Filtrar
            </button>
            {(status || plan) && (
              <SiteLink href="/admin/suscripciones/" className="btn btn-secundario min-h-10 px-4 py-1.5 text-sm no-underline">
                Limpiar
              </SiteLink>
            )}
          </div>
        </form>

        {page.rows.length === 0 ? (
          <Empty>{status || plan ? "Ninguna suscripción coincide con el filtro." : "Todavía no hay suscripciones registradas."}</Empty>
        ) : (
          <>
            <DataTable
              caption="Suscripciones"
              minWidth="50rem"
              head={[{ label: "Usuario" }, { label: "Plan" }, { label: "Estado" }, { label: "Fin del periodo" }, { label: "Cancela al final" }, { label: "En Stripe" }, { label: "Actualizada" }]}
            >
              {page.rows.map((s) => (
                <Row key={s.user_id}>
                  <Cell>
                    <SiteLink href={`/admin/usuarios/${s.user_id}/`} className="font-medium text-cuadra-oscuro underline-offset-4 hover:underline [overflow-wrap:anywhere]">
                      {s.email ?? "sin correo"}
                    </SiteLink>
                  </Cell>
                  <Cell>{PLAN_LABEL[s.plan] ?? s.plan}</Cell>
                  <Cell>
                    <Badge tone={STATUS_TONE[s.status as keyof typeof STATUS_TONE] ?? "muted"}>{STATUS_LABEL[s.status as keyof typeof STATUS_LABEL] ?? s.status}</Badge>
                  </Cell>
                  <Cell nowrap>{fmtDate(s.current_period_end)}</Cell>
                  <Cell>{s.cancel_at_period_end ? "Sí" : "No"}</Cell>
                  <Cell>{s.has_stripe ? "Sí" : "No"}</Cell>
                  <Cell nowrap>{fmtDateTime(s.updated_at)}</Cell>
                </Row>
              ))}
            </DataTable>
            <Pager
              shown={page.rows.length}
              isFirst={after === null}
              firstHref={listHref("/admin/suscripciones/", filters)}
              nextHref={page.next ? listHref("/admin/suscripciones/", { ...filters, after: encodeCursor(page.next) }) : null}
            />
          </>
        )}
      </Section>
    </>
  );
}
