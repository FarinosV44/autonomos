import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AccountWarnings } from "@/components/app/AccountWarnings";
import { CashForecastView } from "@/components/app/CashForecastView";
import { UpgradeNotice } from "@/components/app/UpgradeNotice";
import { Alert, MOVIMIENTOS_TABS, PageHeader, RouteTabs } from "@/components/app/ui";
import { madridIso } from "@/lib/madrid-date";
import { loadAccount } from "@/server/account";
import { FEATURE_NAME, featureAccess } from "@/server/billing/features";
import { loadLatestBalance } from "@/server/liquidity";
import { requireSessionUser } from "@/server/session";
import { FORECAST_WEEKS, buildCashForecast, forecastInputs } from "@/server/tesoreria";

export const metadata: Metadata = { title: "Predicción de tesorería", robots: { index: false, follow: false } };

export default async function Page() {
  const { supabase, user } = await requireSessionUser("/app/tesoreria/");
  const access = await featureAccess(supabase, user.id, "tesoreria");

  const header = (
    <>
      <PageHeader
        title="Predicción de tesorería"
        description={`Cuánto dinero tendrás en la cuenta las próximas ${FORECAST_WEEKS} semanas: tu último saldo, más lo que te deben tus clientes, menos lo que debes a proveedores, los impuestos en su plazo y la cuota de autónomos.`}
      />
      <RouteTabs label="Ingresos y gastos" items={MOVIMIENTOS_TABS} current="tesoreria" />
    </>
  );
  if (!access.allowed) {
    return (
      <div className="space-y-6">
        {header}
        <UpgradeNotice name={FEATURE_NAME.tesoreria} plan={access.requiredPlan} />
      </div>
    );
  }

  const { profile, invoices, assets, warnings: loadWarnings } = await loadAccount(supabase, user.id);
  if (!profile || profile.onboarding_step !== "done") redirect("/app/bienvenida/");
  const now = new Date();
  const balance = await loadLatestBalance(supabase, user.id, madridIso(now));
  const inputs = forecastInputs(profile, invoices, assets, balance, now);
  const forecast = buildCashForecast(inputs);

  return (
    <div className="space-y-6">
      {header}
      <AccountWarnings warnings={[...loadWarnings, ...inputs.summary.warnings]} />
      {forecast ? (
        <CashForecastView forecast={forecast} notes={inputs.notes} csvHref="/api/informes/tesoreria" />
      ) : (
        <Alert tone="error" testId="forecast-error">No se ha podido calcular la previsión con tus datos. Revisa que tus facturas pendientes tengan fechas e importes correctos o contacta con soporte.</Alert>
      )}
    </div>
  );
}
