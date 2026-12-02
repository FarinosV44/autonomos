import { Badge, Cell, DataTable, DefinitionList, Notice, PageHeader, Row, Section } from "@/components/admin/ui";
import { logAdmin } from "@/server/admin/audit";
import { fmtDateTime } from "@/server/admin/format";
import { adminMetadata, requireAdmin } from "@/server/admin/guard";
import { systemInfo } from "@/server/admin/system";
import { SITE } from "@/content/site";
import { createServiceClient } from "@/lib/supabase/server";
import { billingDiagnostics } from "@/server/billing/diagnostics";
import { shownCents } from "@/server/billing/checkout";
import { loadFounderOffers } from "@/server/billing/founder";
import { stripe } from "@/server/billing/stripe";
import { Suspense } from "react";

const CHECK_LABEL = { ok: "Correcto", warn: "Revisar", fail: "Fallo" } as const;

/** Se pinta aparte (Suspense): si Stripe va lento, el resto de la página no espera. Solo lee; nunca muestra claves ni datos de clientes. */
async function BillingChecks() {
  const checks = await billingDiagnostics({ stripe: stripe(), db: createServiceClient(), env: process.env, siteUrl: SITE.url, shownCents, founderOffers: await loadFounderOffers() });
  return (
    <DataTable caption="Comprobaciones de cobros" minWidth="40rem" head={[{ label: "Comprobación" }, { label: "Estado" }, { label: "Detalle" }]}>
      {checks.map((c) => (
        <Row key={c.id}>
          <Cell>{c.label}</Cell>
          <Cell>
            <Badge tone={c.status}>{CHECK_LABEL[c.status]}</Badge>
          </Cell>
          <Cell>{c.detail}</Cell>
        </Row>
      ))}
    </DataTable>
  );
}

export const dynamic = "force-dynamic";
export const generateMetadata = adminMetadata("Estado del sistema");

const STATUS_LABEL: Record<string, string> = { verified: "Verificados", pending_verification: "Pendientes de verificar" };

export default async function AdminSystem() {
  const admin = await requireAdmin();
  await logAdmin(admin, "system.view", "/admin/sistema/");
  const s = systemInfo();

  return (
    <>
      <PageHeader title="Estado del sistema" lead="Versiones del motor fiscal, entorno y configuración. De las variables solo se indica si están definidas, nunca su valor." />

      <Section title="Motor fiscal" hint="Las cifras fiscales las calcula solo packages/tax-engine. Si cambia una regla, sube la versión.">
        <DefinitionList
          items={[
            { label: "Versión del motor (ENGINE_VERSION)", value: <span className="font-mono">{s.engineVersion}</span> },
            { label: "Versión del calendario (CALENDAR_VERSION)", value: <span className="font-mono">{s.calendarVersion}</span> },
            { label: "Ejercicios soportados", value: s.supportedYears.join(", ") },
          ]}
        />
        <div className="mt-4">
          <DataTable caption="Parámetros fiscales por ejercicio" minWidth="32rem" head={[{ label: "Ejercicio" }, { label: "Versión" }, { label: "Estado" }, { label: "Revisión normativa" }]}>
            {s.params.map((p) => (
              <Row key={p.year}>
                <Cell>{p.year}</Cell>
                <Cell mono>{p.version}</Cell>
                <Cell>
                  <Badge tone={p.status === "verified" ? "ok" : "warn"}>{STATUS_LABEL[p.status] ?? p.status}</Badge>
                </Cell>
                <Cell nowrap>{p.updatedAt}</Cell>
              </Row>
            ))}
          </DataTable>
        </div>
      </Section>

      <Section title="Servicios">
        <div className="grid gap-3 sm:grid-cols-2">
          {s.supabaseConfigured ? (
            <Notice tone="info" title="Supabase: configurado">
              Hay URL y clave pública. Si el área privada funciona, la base responde.
            </Notice>
          ) : (
            <Notice tone="fail" title="Supabase: sin configurar" />
          )}
          {s.billingEnabled ? (
            <Notice tone="info" title="Cobro: activado" />
          ) : (
            <Notice tone="warn" title="Cobro: desactivado">
              BILLING_ENABLED no es «true» o falta la clave de Stripe.
            </Notice>
          )}
        </div>
      </Section>

      <Section title="Diagnóstico de cobros" hint="Todo lo necesario para que un pago active el plan: precios, IVA, webhook, migración y eventos recibidos. Se comprueba al abrir esta página.">
        <Suspense fallback={<p className="text-sm text-tinta-2">Comprobando con Stripe y la base de datos…</p>}>
          <BillingChecks />
        </Suspense>
      </Section>

      <Section title="Aplicación">
        <DefinitionList
          items={[
            { label: "Paquete", value: `${s.app.name} ${s.app.version}` },
            { label: "Next.js (versión declarada)", value: s.app.next },
            { label: "Node", value: s.app.node },
            { label: "NODE_ENV", value: s.app.nodeEnv },
            { label: "SITE_ENV", value: s.app.siteEnv },
            { label: "Entorno indexable (producción)", value: s.app.production ? <Badge tone="ok">Sí</Badge> : <Badge tone="muted">No</Badge> },
            { label: "MFA exigido en /admin", value: s.mfaRequired ? <Badge tone="ok">Sí</Badge> : <Badge tone="warn">No (solo desarrollo)</Badge> },
            { label: "Proceso iniciado", value: fmtDateTime(s.app.startedAt) },
          ]}
        />
      </Section>

      <Section title="Variables de entorno" hint="Solo si están definidas. Nunca se muestra el valor.">
        <DataTable caption="Variables de entorno" minWidth="36rem" head={[{ label: "Variable" }, { label: "Para qué sirve" }, { label: "Estado" }]}>
          {s.flags.map((f) => (
            <Row key={f.name}>
              <Cell mono>{f.name}</Cell>
              <Cell>{f.meaning}</Cell>
              <Cell>{f.set ? <Badge tone="ok">Definida</Badge> : <Badge tone="muted">No definida</Badge>}</Cell>
            </Row>
          ))}
        </DataTable>
      </Section>
    </>
  );
}
