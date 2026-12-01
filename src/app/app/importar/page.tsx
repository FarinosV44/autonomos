import type { Metadata } from "next";
import { ImportWizard } from "@/components/app/ImportWizard";
import { UpgradeNotice } from "@/components/app/UpgradeNotice";
import { MOVIMIENTOS_TABS, PageHeader, RouteTabs } from "@/components/app/ui";
import { IMPORT_LIMITS } from "@/lib/import";
import { createSessionClient } from "@/lib/supabase/server";
import { FEATURE_NAME, featureAccess } from "@/server/billing/features";

export const metadata: Metadata = { title: "Importar facturas", robots: { index: false, follow: false } };

export default async function Page() {
  const supabase = (await createSessionClient())!;
  const { data } = await supabase.auth.getUser();
  const access = await featureAccess(supabase, data.user!.id, "importador");
  return (
    <div className="space-y-6">
      <PageHeader
        title="Importar facturas"
        description="Trae tus ingresos y gastos desde otro programa o desde una hoja de cálculo. Antes de guardar nada verás una vista previa fila a fila, con los errores y los duplicados."
      />
      <RouteTabs label="Ingresos y gastos" items={MOVIMIENTOS_TABS} current="importar" />
      {access.allowed ? <ImportWizard maxKb={Math.round(IMPORT_LIMITS.maxBytes / 1000)} maxRows={IMPORT_LIMITS.maxRows} /> : <UpgradeNotice name={FEATURE_NAME.importador} plan={access.requiredPlan} />}
    </div>
  );
}
