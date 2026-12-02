import { Badge, Cell, DataTable, Empty, FilterField, inputClass, KpiGrid, Kpi, Notice, PageHeader, Pager, Row, Section } from "@/components/admin/ui";
import { SiteLink } from "@/components/layout/SiteLink";
import { PLANS } from "@/content/pricing";
import { formatEur } from "@/lib/format";
import { logAdmin } from "@/server/admin/audit";
import { getOverview, listSubscriptions } from "@/server/admin/data";
import { fmtDate, fmtDateTime } from "@/server/admin/format";
import { adminMetadata, requireAdmin } from "@/server/admin/guard";
import { encodeCursor, estimateMrr, listHref, parseCursor, parsePlan, parseStatus, PLAN_LABEL, STATUS_LABEL, SUBSCRIPTION_STATUSES } from "@/server/admin/query";
import { loadBillingHealth } from "@/server/billing/reconcile";
import { billingEnabled } from "@/server/billing/stripe";
import { reconcileAction, retryEventsAction } from "./actions";

export const dynamic = "force-dynamic";
export const generateMetadata = adminMetadata("Suscripciones y cobros");

const PAGE_SIZE = 50;
const STATUS_TONE = { active: "ok", trialing: "info", past_due: "warn", unpaid: "fail", incomplete: "warn", canceled: "muted" } as const;

const num = (v: string | string[] | undefined) => {
  const n = Number(Array.isArray(v) ? v[0] : v);
  return Number.isInteger(n) && n >= 0 && n < 1_000_000 ? n : 0;
};

/** Resultado de la última acción (parámetros numéricos validados: nada del navegador se pinta tal cual). */
function resultText(sp: Record<string, string | string[] | undefined>): { tone: "info" | "warn" | "fail"; text: string } | null {
  switch (Array.isArray(sp.r) ? sp.r[0] : sp.r) {
    case "reprocesados":
      return { tone: num(sp.ko) > 0 ? "warn" : "info", text: `Eventos reprocesados: ${num(sp.n)} (${num(sp.ok)} bien, ${num(sp.ko)} sin resolver).` };
    case "conciliado":
      return { tone: num(sp.d) > num(sp.fix) || num(sp.err) > 0 ? "warn" : "info", text: `Conciliación hecha: ${num(sp.n)} suscripciones comprobadas, ${num(sp.d)} desajustes, ${num(sp.fix)} corregidos, ${num(sp.err)} sin poder comprobar.` };
    case "en-curso":
      return { tone: "warn", text: "Ya hay una conciliación en curso. Espera a que termine." };
    case "sin-stripe":
      return { tone: "fail", text: "Stripe o la base de datos de servidor no están configurados." };
    case "error":
      return { tone: "fail", text: "La conciliación ha fallado. Mira el estado del sistema y vuelve a intentarlo." };
    default:
      return null;
  }
}

const KIND_LABEL: Record<string, string> = { state_mismatch: "Datos distintos", missing_local: "Falta aquí", orphan_local: "No existe en Stripe", erased_customer: "Cuenta borrada con cobro o suscripción viva" };

export default async function AdminSubscriptions({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const admin = await requireAdmin();
  const sp = await searchParams;
  const status = parseStatus(sp.estado);
  const plan = parsePlan(sp.plan);
  const after = parseCursor(sp.after);
  await logAdmin(admin, "subscriptions.list", "/admin/suscripciones/", { meta: { status, plan, paged: after !== null } });

  const [overview, page, health] = await Promise.all([getOverview(admin), listSubscriptions(admin, { status, plan, after, limit: PAGE_SIZE }), loadBillingHealth(admin.db)]);
  const message = resultText(sp);
  const byStatus = SUBSCRIPTION_STATUSES.map((s) => ({ s, n: overview.subscriptions_by_status.filter((x) => x.status === s).reduce((a, x) => a + x.n, 0) }));
  const total = byStatus.reduce((a, x) => a + x.n, 0);
  const mrr = estimateMrr(overview.subscriptions_by_status);
  const live = billingEnabled();
  const filters = { estado: status, plan };

  return (
    <>
      <PageHeader title="Suscripciones y cobros" lead="Suscripciones registradas por el webhook de Stripe. Los cambios de cobro se hacen en el panel de Stripe; aquí se reprocesan sus eventos y se concilia." />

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

      {message && (
        <div className="mb-6">
          <Notice tone={message.tone} title={message.text} />
        </div>
      )}
      {(health.failedEvents > 0 || health.stuckEvents > 0 || health.openDiscrepancies > 0) && (
        <div className="mb-6">
          <Notice tone="fail" title="Stripe y la base de datos no coinciden del todo">
            {health.failedEvents} eventos fallidos, {health.stuckEvents} atascados y {health.openDiscrepancies} desajustes abiertos. Reprocesa y concilia más abajo.
          </Notice>
        </div>
      )}

      <KpiGrid>
        <Kpi label="Suscripciones registradas" value={total} />
        {byStatus
          .filter((x) => x.s === "active" || x.s === "past_due" || x.s === "canceled")
          .map((x) => (
            <Kpi key={x.s} label={STATUS_LABEL[x.s]} value={x.n} />
          ))}
        <Kpi label="MRR estimado" value={formatEur(mrr.mrr)} sub="Activas × precio mensual, sin IVA" />
      </KpiGrid>

      <Section title="Conciliación con Stripe" hint="Stripe es la fuente de verdad del cobro. El webhook lo aplica casi siempre; esto reprocesa lo que falló y compara cada suscripción con Stripe.">
        <div id="conciliacion" className="scroll-mt-6 space-y-4">
          <KpiGrid>
            <Kpi label="Eventos fallidos" value={health.failedEvents} sub="Se reintentan solos con espera creciente" />
            <Kpi label="Eventos atascados" value={health.stuckEvents} sub="Recibidos y sin terminar (más de 15 min)" />
            <Kpi label="Desajustes abiertos" value={health.openDiscrepancies} />
            <Kpi label="Última conciliación" value={health.lastRun ? fmtDateTime(health.lastRun.started_at) : "Nunca"} sub={health.lastRun ? `${health.lastRun.checked} comprobadas · ${health.lastRun.discrepancies} desajustes · ${health.lastRun.repaired} corregidos` : "Programa el cron (docs/PRICING.md)"} />
          </KpiGrid>
          <div className="flex flex-wrap items-center gap-3 rounded-lg border border-linea bg-blanco p-3">
            <form action={reconcileAction} className="flex flex-wrap items-center gap-3">
              <label className="flex min-h-10 items-center gap-2 text-sm">
                <input type="checkbox" name="repair" defaultChecked className="size-5" />
                Corregir lo que difiera (si no, solo informa)
              </label>
              <button type="submit" className="btn btn-primario min-h-10 px-4 py-1.5 text-sm" disabled={!live}>
                Conciliar ahora
              </button>
            </form>
            <form action={retryEventsAction}>
              <button type="submit" className="btn btn-secundario min-h-10 px-4 py-1.5 text-sm" disabled={!live}>
                Reprocesar eventos pendientes
              </button>
            </form>
          </div>

          <h3 className="text-base font-bold">Eventos sin procesar</h3>
          {health.events.length === 0 ? (
            <Empty>No hay eventos pendientes.</Empty>
          ) : (
            <DataTable caption="Eventos de Stripe sin procesar" minWidth="52rem" head={[{ label: "Evento" }, { label: "Tipo" }, { label: "Estado" }, { label: "Intentos" }, { label: "Último error" }, { label: "Actualizado" }, { label: "Acción" }]}>
              {health.events.map((e) => (
                <Row key={e.event_id}>
                  <Cell>
                    <code className="text-xs [overflow-wrap:anywhere]">{e.event_id}</code>
                  </Cell>
                  <Cell>{e.type}</Cell>
                  <Cell>
                    <Badge tone={e.status === "failed" ? "fail" : "warn"}>{e.status === "failed" ? "Fallido" : e.status === "processing" ? "En proceso" : "Recibido"}</Badge>
                  </Cell>
                  <Cell>{e.attempts}</Cell>
                  <Cell>
                    <span className="text-xs [overflow-wrap:anywhere]">{e.last_error ?? "—"}</span>
                  </Cell>
                  <Cell nowrap>{fmtDateTime(e.updated_at)}</Cell>
                  <Cell>
                    <form action={retryEventsAction}>
                      <input type="hidden" name="event_id" value={e.event_id} />
                      <button type="submit" className="btn btn-secundario min-h-10 px-3 py-1.5 text-sm" disabled={!live}>
                        Reprocesar<span className="sr-only"> {e.event_id}</span>
                      </button>
                    </form>
                  </Cell>
                </Row>
              ))}
            </DataTable>
          )}

          <h3 className="pt-2 text-base font-bold">Informe de discrepancias</h3>
          {health.discrepancies.length === 0 ? (
            <Empty>No hay desajustes abiertos entre Stripe y las suscripciones.</Empty>
          ) : (
            <DataTable caption="Desajustes abiertos entre Stripe y la base de datos" minWidth="48rem" head={[{ label: "Tipo" }, { label: "Cliente de Stripe" }, { label: "Suscripción" }, { label: "Qué difiere" }, { label: "Detectado" }]}>
              {health.discrepancies.map((d) => (
                <Row key={d.id}>
                  <Cell>
                    <Badge tone="warn">{KIND_LABEL[d.kind] ?? d.kind}</Badge>
                  </Cell>
                  <Cell>
                    {d.user_id ? (
                      <SiteLink href={`/admin/usuarios/${d.user_id}/`} className="font-medium text-cuadra-oscuro underline-offset-4 hover:underline">
                        <code className="text-xs">{d.stripe_customer_id}</code>
                      </SiteLink>
                    ) : (
                      <code className="text-xs">{d.stripe_customer_id}</code>
                    )}
                  </Cell>
                  <Cell>
                    <code className="text-xs [overflow-wrap:anywhere]">{d.stripe_subscription_id ?? "—"}</code>
                  </Cell>
                  <Cell>
                    <span className="text-xs [overflow-wrap:anywhere]">{JSON.stringify(d.detail)}</span>
                  </Cell>
                  <Cell nowrap>{fmtDateTime(d.detected_at)}</Cell>
                </Row>
              ))}
            </DataTable>
          )}
        </div>
      </Section>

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
