import type { Metadata } from "next";
import { AccountWarnings } from "@/components/app/AccountWarnings";
import { RentaForm } from "@/components/app/RentaForm";
import { UpgradeNotice } from "@/components/app/UpgradeNotice";
import { YearNotice } from "@/components/app/YearNotice";
import { SiteLink } from "@/components/layout/SiteLink";
import { loadAccount, resolveFiscalYear, summarize } from "@/server/account";
import { FEATURE_NAME, featureAccess } from "@/server/billing/features";
import { hasLedgerData, rentaInitialValues } from "@/server/prefill";
import { requireSessionUser } from "@/server/session";

export const metadata: Metadata = { title: "Tu renta de autónomo", robots: { index: false, follow: false } };

export default async function Page() {
  const { supabase, user } = await requireSessionUser("/app/renta/");
  const access = await featureAccess(supabase, user.id, "renta");
  if (!access.allowed) {
    return (
      <div>
        <h1 className="text-3xl font-[750]">Tu renta de autónomo</h1>
        <div className="mt-6 max-w-2xl">
          <UpgradeNotice name={FEATURE_NAME.renta} plan={access.requiredPlan} />
        </div>
      </div>
    );
  }
  const why = (await featureAccess(supabase, user.id, "explicaciones")).allowed;
  const { profile, invoices, warnings: loadWarnings, assets } = await loadAccount(supabase, user.id);
  const fy = resolveFiscalYear();
  const s = summarize(profile!, invoices, fy.year, undefined, assets);
  // En estimación objetiva (módulos) el rendimiento no sale de ingresos menos gastos: esta estimación no sirve.
  if (profile!.irpf_regime === "modulos") {
    return (
      <div>
        <h1 className="text-3xl font-[750]">Tu renta de autónomo</h1>
        <p role="status" className="mt-4 max-w-3xl rounded-md border border-aviso bg-aviso-claro p-4 text-aviso" data-testid="renta-modulos">
          Tu perfil está en estimación objetiva (módulos). Esta estimación calcula el rendimiento como ingresos menos gastos, así que no es válida para ti: en módulos el rendimiento sale de los módulos de tu actividad. Si tu perfil no es correcto, cámbialo en{" "}
          <SiteLink href="/app/ajustes/" className="underline underline-offset-4">
            Ajustes
          </SiteLink>
          ; si no, <SiteLink href="/contacto/" className="underline underline-offset-4">habla con un asesor</SiteLink>.
        </p>
      </div>
    );
  }
  return (
    <div>
      <h1 className="text-3xl font-[750]">Tu renta de autónomo</h1>
      <YearNotice fy={fy} ignored={s.outOfYearInvoices} />
      <AccountWarnings warnings={[...loadWarnings, ...s.warnings, ...(hasLedgerData(s) ? [] : [`No tienes facturas confirmadas de ${fy.year}: los importes están a cero. Escribe tus cifras a mano o confirma tus facturas.`])]} />
      <p className="mt-1 max-w-3xl text-tinta-2">
        Estimación de tu declaración de la renta de {fy.year} (modelo 100) con las facturas confirmadas de tu libro: rendimiento neto de la actividad, menos retenciones y pagos fraccionados del 130, más lo que quieras añadir. Es una estimación, no tu declaración, y no incluye deducciones autonómicas. Cómo funciona, en la{" "}
        <SiteLink href="/renta-autonomo/" className="text-cuadra underline underline-offset-4">
          guía de la renta del autónomo
        </SiteLink>
        .
      </p>
      <div className="mt-8">
        <RentaForm initial={rentaInitialValues(profile!, s)} fiscalYear={fy.year} region={profile!.region ?? "otra"} explanations={why} />
      </div>
    </div>
  );
}
