import type { Metadata } from "next";
import { AccountWarnings } from "@/components/app/AccountWarnings";
import { UpgradeNotice } from "@/components/app/UpgradeNotice";
import { SiteLink } from "@/components/layout/SiteLink";
import { Decisiones2027 } from "@/components/tools/Decisiones2027";
import { loadAccount, summarize } from "@/server/account";
import { FEATURE_NAME, featureAccess } from "@/server/billing/features";
import { decisionsInitialValues, hasLedgerData } from "@/server/prefill";
import { requireSessionUser } from "@/server/session";

export const metadata: Metadata = { title: "Decisiones 2027", robots: { index: false, follow: false } };

export default async function Page() {
  const { supabase, user } = await requireSessionUser("/app/decisiones/");
  const access = await featureAccess(supabase, user.id, "decisiones");
  if (!access.allowed) {
    return (
      <div>
        <h1 className="text-3xl font-[750]">Decisiones 2027</h1>
        <div className="mt-6 max-w-2xl">
          <UpgradeNotice name={FEATURE_NAME.decisiones} plan={access.requiredPlan} />
        </div>
      </div>
    );
  }
  const why = (await featureAccess(supabase, user.id, "explicaciones")).allowed;
  const { profile, invoices, warnings: loadWarnings, assets } = await loadAccount(supabase, user.id);
  // El ejercicio de referencia de las decisiones de 2027 es 2026.
  const s = summarize(profile!, invoices, 2026, undefined, assets);
  return (
    <div>
      <h1 className="text-3xl font-[750]">Decisiones fiscales de 2027</h1>
      <AccountWarnings warnings={[...loadWarnings, ...s.warnings, ...(hasLedgerData(s) ? [] : ["No tienes facturas confirmadas de 2026: el formulario muestra valores de ejemplo, no tus cifras. Cámbialos por los tuyos antes de decidir."])]} />
      <p className="mt-1 max-w-3xl text-tinta-2">
        {hasLedgerData(s) ? "El formulario viene rellenado con tus facturas confirmadas de 2026 y tu perfil" : "Tu perfil rellena parte del formulario, pero sin facturas confirmadas de 2026 las cifras son de ejemplo"}: revisa cada dato antes de decidir. Qué dice el Real Decreto-ley 43/2026 y qué falta por confirmar, en la{" "}
        <SiteLink href="/decisiones-autonomo-2027/" className="text-cuadra underline underline-offset-4">
          guía pública
        </SiteLink>
        .
      </p>
      <div className="mt-8">
        <Decisiones2027 initial={decisionsInitialValues(profile!, s)} explanations={why} cta={{ href: "/contacto/", label: "Hablar con un asesor" }} />
      </div>
    </div>
  );
}
