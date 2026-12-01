import { notFound } from "next/navigation";
import { BackLink, Badge, DefinitionList, Notice, PageHeader, Section } from "@/components/admin/ui";
import { SiteLink } from "@/components/layout/SiteLink";
import { PLANS } from "@/content/pricing";
import { logAdmin } from "@/server/admin/audit";
import { getUserDetail } from "@/server/admin/data";
import { fmtDate, fmtDateTime } from "@/server/admin/format";
import { adminMetadata, requireAdmin } from "@/server/admin/guard";
import { isUuid, PLAN_LABEL, STATUS_LABEL } from "@/server/admin/query";

export const dynamic = "force-dynamic";
export const generateMetadata = adminMetadata("Usuario");

const REGION: Record<string, string> = { madrid: "Madrid", cataluna: "Cataluña", valencia: "Comunitat Valenciana", andalucia: "Andalucía", otra: "Otra" };
const ENTITY: Record<string, string> = { autonomo: "Autónomo", sociedad: "Sociedad", particular: "Particular" };

export default async function AdminUserDetail({ params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin();
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const user = await getUserDetail(admin, id);
  if (!user) notFound();
  await logAdmin(admin, "user.view", `/admin/usuarios/${id}/`, { targetId: id });

  const sub = user.subscription;
  const effective = sub && (sub.status === "active" || sub.status === "trialing") ? sub.plan : "free";
  const planDef = PLANS.find((p) => p.id === effective);

  return (
    <>
      <div className="mb-3">
        <BackLink href="/admin/usuarios/">Usuarios</BackLink>
      </div>
      <PageHeader title={user.email ?? "Usuario sin correo"} lead="Ficha de solo lectura. No se muestran el NIF, los importes ni las contrapartes de sus facturas." />

      <Section title="Cuenta">
        <DefinitionList
          items={[
            { label: "Identificador", value: <span className="font-mono text-xs">{user.id}</span> },
            { label: "Correo", value: user.email ?? "—" },
            { label: "Correo confirmado", value: user.email_confirmed_at ? <Badge tone="ok">Sí, {fmtDate(user.email_confirmed_at)}</Badge> : <Badge tone="warn">Pendiente</Badge> },
            { label: "Nombre", value: user.full_name ?? "—" },
            { label: "Alta", value: fmtDateTime(user.created_at) },
            { label: "Último acceso", value: fmtDateTime(user.last_sign_in_at) },
            { label: "Tipo de contribuyente", value: ENTITY[user.entity_type] ?? user.entity_type },
            { label: "Comunidad", value: user.region ? (REGION[user.region] ?? user.region) : "—" },
            { label: "Paso de incorporación", value: user.onboarding_step },
          ]}
        />
      </Section>

      <Section title="Plan y suscripción">
        {!sub ? (
          <Notice title="Sin suscripción de pago">Esta cuenta usa el plan gratuito. La fila de suscripción solo existe tras un pago registrado por el webhook de Stripe.</Notice>
        ) : (
          <DefinitionList
            items={[
              { label: "Plan efectivo", value: <Badge tone={effective === "free" ? "muted" : "ok"}>{planDef?.name ?? effective}</Badge> },
              { label: "Plan contratado", value: PLAN_LABEL[sub.plan] ?? sub.plan },
              { label: "Estado", value: STATUS_LABEL[sub.status as keyof typeof STATUS_LABEL] ?? sub.status },
              { label: "Fin del periodo", value: fmtDate(sub.current_period_end) },
              { label: "Cancela al terminar el periodo", value: sub.cancel_at_period_end ? "Sí" : "No" },
              { label: "Cliente en Stripe", value: sub.stripe_customer_id ? <span className="font-mono text-xs">{sub.stripe_customer_id}</span> : "—" },
              { label: "Última actualización", value: fmtDateTime(sub.updated_at) },
            ]}
          />
        )}
        {user.email && (
          <p className="mt-3 text-sm">
            <SiteLink href={`/admin/planes/?usuario=${encodeURIComponent(user.email)}#excepciones`} className="font-medium text-cuadra-oscuro underline-offset-4 hover:underline">
              Gestionar excepción de plan o condición de fundador
            </SiteLink>
          </p>
        )}
      </Section>

      <Section title="Actividad">
        <DefinitionList
          items={[
            { label: "Facturas registradas", value: user.invoices_total },
            { label: "Confirmadas", value: user.invoices_confirmed },
            { label: "Borradores", value: user.invoices_draft },
            { label: "Documentos subidos", value: user.documents_total },
            { label: "Claves de API activas", value: user.api_keys_active },
            { label: "Conexiones de IA activas", value: user.ai_connections_active },
          ]}
        />
      </Section>

      <Section title="Consentimientos">
        <DefinitionList
          items={[
            { label: "Política de privacidad aceptada", value: user.privacy_accepted_at ? `${fmtDateTime(user.privacy_accepted_at)} (versión ${user.privacy_policy_version ?? "sin dato"})` : "No consta" },
            { label: "Comunicaciones comerciales", value: user.marketing_consent_at ? <Badge tone="ok">Aceptadas, {fmtDate(user.marketing_consent_at)}</Badge> : <Badge tone="muted">No</Badge> },
          ]}
        />
      </Section>
    </>
  );
}
