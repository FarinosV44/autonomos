import { AlertsForm, type AlertRow } from "@/components/app/AlertsForm";
import { formatDate } from "@/lib/format";
import { madridIso } from "@/lib/madrid-date";
import { createSessionClient } from "@/lib/supabase/server";
import { loadAccount, relevantDeadlines } from "@/server/account";
import { loadAlerts } from "@/server/alerts";
import { UpgradeNotice } from "@/components/app/UpgradeNotice";
import { FEATURE_NAME, featureAccess } from "@/server/billing/features";

export const metadata = { title: "Avisos de plazos" };

export default async function Page() {
  const supabase = (await createSessionClient())!;
  const { data } = await supabase.auth.getUser();
  const userId = data.user!.id;
  const access = await featureAccess(supabase, userId, "alertas");
  if (!access.allowed) return (<div><h1 className="text-3xl font-[750]">Avisos de plazos</h1><div className="mt-6 max-w-2xl"><UpgradeNotice name={FEATURE_NAME.alertas} plan={access.requiredPlan} /></div></div>);
  const [{ profile }, alerts] = await Promise.all([loadAccount(supabase, userId), loadAlerts(supabase, userId)]);
  const today = madridIso();
  // Un renglón por modelo del calendario de tu perfil, con su próxima fecha.
  const rows: AlertRow[] = [];
  for (const d of profile ? relevantDeadlines(profile, today) : []) {
    if (!/^\d{3}$/.test(d.model) || rows.some((r) => r.model === d.model)) continue;
    rows.push({ model: d.model, title: d.title, next: `${formatDate(d.date)} (${d.period})`, days: alerts.find((a) => a.model === d.model)?.days_before ?? null });
  }
  return (
    <div>
      <h1 className="text-3xl font-[750]">Avisos de plazos</h1>
      <p className="mt-1 max-w-2xl text-tinta-2">
        Elige con cuánta antelación quieres que te lo recordemos. Los avisos aparecen en tu resumen y se incluyen en el calendario que descargas. No enviamos correos ni mensajes.
      </p>
      <div className="mt-6">
        <AlertsForm rows={rows} />
      </div>
      <section className="mt-10 max-w-2xl" aria-labelledby="ics-h">
        <h2 id="ics-h" className="text-xl font-semibold">Llévalos a tu agenda</h2>
        <p className="mt-1 text-tinta-2">
          Descarga tus plazos de los próximos 14 meses con el aviso que has elegido para cada modelo. Funciona con Google Calendar, Apple Calendar y Outlook. El aviso salta a las 9:00 del día elegido y el último día es orientativo (no incluye festivos autonómicos ni locales).
        </p>
        <a href="/api/calendario/avisos.ics" className="btn btn-secundario mt-3" download>
          Descargar calendario con avisos (.ics)
        </a>
      </section>
    </div>
  );
}
