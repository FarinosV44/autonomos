import { Badge, Cell, DataTable, Empty, Kpi, KpiGrid, Notice, PageHeader, Row, Section } from "@/components/admin/ui";
import { SiteLink } from "@/components/layout/SiteLink";
import { formatEur } from "@/lib/format";
import { loadBillingHealth } from "@/server/billing/reconcile";
import { billingEnabled } from "@/server/billing/stripe";
import { logAdmin } from "@/server/admin/audit";
import { getOverview, listUsers } from "@/server/admin/data";
import { fmtDate } from "@/server/admin/format";
import { adminMetadata, requireAdmin } from "@/server/admin/guard";
import { estimateMrr, PLAN_IDS, PLAN_LABEL, STATUS_LABEL } from "@/server/admin/query";

export const dynamic = "force-dynamic";
export const generateMetadata = adminMetadata("Resumen");

const nf = new Intl.NumberFormat("es-ES");

export default async function AdminOverview() {
  // La comprobación va en la página, no solo en el layout (se renderizan en paralelo).
  const admin = await requireAdmin();
  await logAdmin(admin, "overview.view", "/admin/");
  const [o, recent, health] = await Promise.all([getOverview(admin), listUsers(admin, { q: "", plan: null, after: null, limit: 8 }), loadBillingHealth(admin.db)]);

  const mrr = estimateMrr(o.subscriptions_by_status);
  const activeSubs = o.subscriptions_by_status.filter((s) => s.status === "active").reduce((a, s) => a + s.n, 0);
  const paying = billingEnabled();
  const planRows = PLAN_IDS.map((id) => ({ id, n: o.users_by_plan[id] ?? 0 }));
  const maxPlan = Math.max(1, ...planRows.map((p) => p.n));

  return (
    <>
      <PageHeader title="Resumen" lead="Estado de la plataforma: cuentas, planes y actividad. Los datos se leen del servidor en cada visita." />

      {!paying && (
        <div className="mb-6">
          <Notice tone="warn" title="El cobro está desactivado (BILLING_ENABLED)">
            No hay pagos reales: el MRR y las suscripciones activas salen de la tabla <code>subscriptions</code>, que solo escribe el webhook de Stripe. Mientras Stripe no esté en marcha lo esperable es 0.
          </Notice>
        </div>
      )}

      {(health.failedEvents > 0 || health.stuckEvents > 0 || health.openDiscrepancies > 0) && (
        <div className="mb-6" data-testid="billing-alert">
          <Notice tone="fail" title="Stripe y las suscripciones no coinciden del todo">
            {nf.format(health.failedEvents)} eventos fallidos, {nf.format(health.stuckEvents)} atascados y {nf.format(health.openDiscrepancies)} desajustes abiertos.{" "}
            <SiteLink href="/admin/suscripciones/#conciliacion" className="font-medium underline underline-offset-4">
              Revisar y reprocesar
            </SiteLink>
          </Notice>
        </div>
      )}

      <KpiGrid>
        <Kpi label="Usuarios totales" value={nf.format(o.users_total)} />
        <Kpi label="Altas en 7 días" value={nf.format(o.signups_7d)} />
        <Kpi label="Altas en 30 días" value={nf.format(o.signups_30d)} />
        <Kpi label="Facturas registradas" value={nf.format(o.invoices_total)} sub={`${nf.format(o.invoices_confirmed)} confirmadas`} />
        <Kpi label="Suscripciones activas" value={nf.format(activeSubs)} sub="De pago, estado «activa»" />
        <Kpi label="MRR estimado" value={formatEur(mrr.mrr)} sub="Orientativo, sin IVA; cuenta el precio mensual" />
        <Kpi label="Documentos subidos" value={nf.format(o.documents_total)} />
      </KpiGrid>

      <Section title="Usuarios por plan" hint="Plan efectivo: el de pago solo cuenta si la suscripción está activa o en prueba.">
        <DataTable caption="Usuarios por plan" head={[{ label: "Plan" }, { label: "Usuarios", align: "right" }, { label: "Proporción" }]} minWidth="28rem">
          {planRows.map((p) => (
            <Row key={p.id}>
              <Cell>{PLAN_LABEL[p.id]}</Cell>
              <Cell right>{nf.format(p.n)}</Cell>
              <Cell>
                <div aria-hidden="true" className="h-2 w-full max-w-64 rounded-full bg-linea-suave">
                  <div className="h-2 rounded-full bg-cuadra" style={{ width: `${Math.round((p.n / maxPlan) * 100)}%` }} />
                </div>
              </Cell>
            </Row>
          ))}
        </DataTable>
      </Section>

      <Section title="Altas recientes">
        {recent.rows.length === 0 ? (
          <Empty>Todavía no hay usuarios registrados.</Empty>
        ) : (
          <>
            <DataTable caption="Últimas altas" head={[{ label: "Correo" }, { label: "Alta" }, { label: "Plan" }, { label: "Suscripción" }, { label: "Facturas", align: "right" }]}>
              {recent.rows.map((u) => (
                <Row key={u.id}>
                  <Cell>
                    <SiteLink href={`/admin/usuarios/${u.id}/`} className="font-medium text-cuadra-oscuro underline-offset-4 hover:underline [overflow-wrap:anywhere]">
                      {u.email ?? "sin correo"}
                    </SiteLink>
                  </Cell>
                  <Cell nowrap>{fmtDate(u.created_at)}</Cell>
                  <Cell>
                    <Badge tone={u.plan === "free" ? "muted" : "ok"}>{PLAN_LABEL[u.plan] ?? u.plan}</Badge>
                  </Cell>
                  <Cell>{STATUS_LABEL[u.status as keyof typeof STATUS_LABEL] ?? u.status}</Cell>
                  <Cell right>{nf.format(u.invoices)}</Cell>
                </Row>
              ))}
            </DataTable>
            <p className="mt-3 text-sm">
              <SiteLink href="/admin/usuarios/" className="text-cuadra-oscuro underline underline-offset-4">
                Ver todos los usuarios
              </SiteLink>
            </p>
          </>
        )}
      </Section>
    </>
  );
}
