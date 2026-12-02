import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PlanChangeSummary } from "@/components/app/plan/PlanChangeSummary";
import { Alert, PageHeader } from "@/components/app/ui";
import { AppLink } from "@/components/app/ui/AppLink";
import { billingDeps } from "@/server/billing/deps";
import { SELF_SERVE_PLANS, type Interval } from "@/server/billing/plans";
import { PlanChangeError, previewPlanChange, type PlanChangePreview } from "@/server/billing/plan-change";
import { billingEnabled } from "@/server/billing/stripe";
import { requireSessionUser } from "@/server/session";
import type { PlanId } from "@/content/pricing";
import { confirmPlanChange } from "../../billing-actions";

export const metadata: Metadata = { title: "Confirmar cambio de plan", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

const PREVIEW_ERRORS: Partial<Record<string, string>> = {
  cancelling: "Tu suscripción está programada para cancelarse: reactívala antes de cambiar de plan.",
  not_subscribed: "No tienes una suscripción activa que cambiar.",
  same: "Ya tienes ese plan y ese periodo de pago.",
  price: "El precio de este plan se está actualizando y no podemos cobrarlo ahora. Inténtalo más tarde o escríbenos.",
  preview: "No hemos podido calcular el importe del cambio, así que no se cambia nada. Inténtalo de nuevo en unos minutos.",
  unavailable: "Este cambio no se puede hacer desde aquí. Escríbenos y lo resolvemos.",
};

const CONFIRM_ERRORS: Record<string, string> = {
  amount_changed: "El importe ha cambiado desde que lo viste. Revisa el nuevo y confirma de nuevo.",
  expired: "El cálculo ha caducado. Revisa el importe actualizado y confirma de nuevo.",
  blocked: "Con lo que tienes guardado no cabes en ese plan. Revisa lo que se indica abajo.",
  payment_failed: "No hemos podido cobrar el importe con tu método de pago, así que tu plan no ha cambiado. Actualiza el método de pago y vuelve a intentarlo.",
};

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const { supabase, user } = await requireSessionUser("/app/plan/cambiar/");
  const plan = first(sp.plan) as PlanId | undefined;
  const interval = first(sp.interval) as Interval | undefined;
  if (!plan || !SELF_SERVE_PLANS.includes(plan) || (interval !== "monthly" && interval !== "yearly") || !billingEnabled()) redirect("/app/plan/");
  const deps = billingDeps();
  if (!deps) redirect("/app/plan/?error=portal");

  let preview: PlanChangePreview | null = null;
  let problem: string | null = null;
  try {
    preview = await previewPlanChange(deps, { supabase, userId: user.id, plan, interval });
  } catch (e) {
    problem = PREVIEW_ERRORS[e instanceof PlanChangeError ? e.code : "preview"] ?? PREVIEW_ERRORS.preview ?? null;
    if (!(e instanceof PlanChangeError)) console.error("[plan-change:page]", e instanceof Error ? e.message : e);
  }
  const confirmError = CONFIRM_ERRORS[first(sp.error) ?? ""];

  return (
    <div className="space-y-6">
      <PageHeader back={{ href: "/app/plan/", label: "Plan y suscripción" }} title="Confirmar cambio de plan" description="Revisa lo que se cobra y cuándo, con el IVA, antes de confirmar." />
      {confirmError && <Alert tone="error">{confirmError}</Alert>}
      {problem && (
        <Alert tone="error" title="No se puede hacer el cambio" testId="plan-change-problem">
          {problem}
        </Alert>
      )}
      {preview && (
        <PlanChangeSummary
          preview={preview}
          action={confirmPlanChange}
          hidden={{ plan, interval, prorationDate: String(preview.prorationDate), expectedCents: String(preview.confirmCents) }}
        />
      )}
      <p>
        <AppLink href="/app/plan/" className="font-medium text-cuadra underline underline-offset-4">
          Volver sin cambiar nada
        </AppLink>
      </p>
    </div>
  );
}
