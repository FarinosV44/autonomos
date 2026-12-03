import { notFound } from "next/navigation";
import { BackLink, Badge, DefinitionList, Notice, PageHeader, Section } from "@/components/admin/ui";
import { SiteLink } from "@/components/layout/SiteLink";
import { CourtesyPanel } from "@/components/admin/CourtesyPanel";
import { logAdmin } from "@/server/admin/audit";
import { getUserDetail } from "@/server/admin/data";
import { fmtDate, fmtDateTime } from "@/server/admin/format";
import { adminMetadata, requireAdmin } from "@/server/admin/guard";
import { adminEmailOf, listUserPurchases, readOverride } from "@/server/admin/courtesy";
import { COURTESY_PLANS, courtesyState, hasExtras, planOrigin } from "@/server/admin/courtesy-form";
import { isUuid, PLAN_LABEL, STATUS_LABEL } from "@/server/admin/query";
import { loadAddonPacks } from "@/server/billing/addons";
import { loadEntitlements, loadPlans } from "@/server/billing/entitlements";
import { giftPackAction, grantCourtesyAction, revokeCourtesyAction } from "./actions";

export const dynamic = "force-dynamic";
export const generateMetadata = adminMetadata("Usuario");

const REGION: Record<string, string> = { madrid: "Madrid", cataluna: "Cataluña", valencia: "Comunitat Valenciana", andalucia: "Andalucía", otra: "Otra" };
const ENTITY: Record<string, string> = { autonomo: "Autónomo", sociedad: "Sociedad", particular: "Particular" };

export default async function AdminUserDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const admin = await requireAdmin();
  const { id } = await params;
  const sp = await searchParams;
  const result = Array.isArray(sp.r) ? sp.r[0] : sp.r;
  if (!isUuid(id)) notFound();
  const user = await getUserDetail(admin, id);
  if (!user) notFound();
  await logAdmin(admin, "user.view", `/admin/usuarios/${id}/`, { targetId: id });

  const sub = user.subscription;
  // Plan efectivo con la MISMA función que usa la app (suscripción + cortesía + planes configurados), con los cobros abiertos: lo que
  // ve aquí el admin es lo que ve el usuario en «Plan y suscripción».
  const now = new Date();
  // Las tablas de excepciones y paquetes llegan con migraciones aún sin aplicar en algunos entornos: si no se leen, la ficha sigue y el panel lo dice.
  const [plans, ent, overrideRead, packs, purchasesRead] = await Promise.all([
    loadPlans(),
    loadEntitlements(admin.db, id, true),
    readOverride(admin, id).then((o) => ({ ok: true as const, o }), () => ({ ok: false as const, o: null })),
    loadAddonPacks(admin.db),
    listUserPurchases(admin, id).catch(() => null),
  ]);
  const override = overrideRead.o;
  const purchases = purchasesRead ?? [];
  const courtesy = courtesyState(override, now);
  const givenBy = courtesy.state === "none" ? null : await adminEmailOf(admin, override?.updated_by ?? null);
  const effective = ent.plan;
  const planName = (pid: string) => plans.find((p) => p.id === pid)?.name ?? pid;
  const origin = planOrigin(ent);
  const originText = origin.kind === "courtesy" ? (origin.until ? `Cortesía hasta el ${fmtDate(origin.until)}` : "Cortesía sin fecha de fin") : origin.kind === "subscription" ? "Suscripción" : "Gratis";
  const paying = ent.subscriptionPlan !== "free" ? { planName: planName(ent.subscriptionPlan) } : null;

  return (
    <>
      <div className="mb-3">
        <BackLink href="/admin/usuarios/">Usuarios</BackLink>
      </div>
      <PageHeader title={user.email ?? "Usuario sin correo"} lead="Ficha de la cuenta. Lo único que se escribe desde aquí es la cortesía y los paquetes regalados. No se muestran el NIF, los importes ni las contrapartes de sus facturas." />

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
        <div className="mb-3">
          <DefinitionList
            items={[
              { label: "Plan efectivo", value: <Badge tone={effective === "free" ? "muted" : "ok"}>{planName(effective)}</Badge> },
              { label: "Origen del plan", value: <span data-testid="plan-origin">{originText}</span> },
            ]}
          />
        </div>
        {!sub ? (
          <Notice title="Sin suscripción de pago">Esta cuenta no tiene suscripción de pago. La fila de suscripción solo existe tras un pago registrado por el webhook de Stripe.</Notice>
        ) : (
          <DefinitionList
            items={[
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

      {!overrideRead.ok ? (
        <Section title="Cortesía">
          <Notice tone="warn" title="No se pudo leer la excepción de este usuario">
            Probablemente falta aplicar la migración de planes (<code>20261201001200_plan_config.sql</code>). Hasta entonces no se puede gestionar la cortesía desde aquí.
          </Notice>
        </Section>
      ) : (
      <CourtesyPanel
        userId={id}
        now={now}
        courtesy={courtesy}
        givenBy={givenBy}
        seen={override?.updated_at ?? ""}
        extras={override && hasExtras(override) ? { founder: override.founder, limits: Object.keys(override.limits).length > 0 } : null}
        plans={COURTESY_PLANS.map((pid) => ({ id: pid, name: planName(pid) }))}
        paying={paying}
        effective={{ planName: planName(effective), originText }}
        packs={packs.map((p) => ({ id: p.id, label: p.label, quantity: p.quantity, active: p.active }))}
        purchases={purchases.map((p) => ({ id: p.id, label: packs.find((k) => k.id === p.pack_id)?.label ?? p.pack_id, quantity: p.quantity, remaining: p.remaining, purchasedAt: p.purchased_at, expiresAt: p.expires_at, status: p.status, courtesy: p.courtesy }))}
        giftRef={crypto.randomUUID()}
        result={result}
        grantAction={grantCourtesyAction}
        revokeAction={revokeCourtesyAction}
        giftAction={giftPackAction}
      />
      )}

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
