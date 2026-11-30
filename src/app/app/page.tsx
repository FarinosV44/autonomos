import Link from "next/link";
import { redirect } from "next/navigation";
import { createSessionClient } from "@/lib/supabase/server";
import { explainResult } from "@cuadra/tax-engine";
import { loadAccount, relevantDeadlines, resolveFiscalYear, summarize } from "@/server/account";
import { loadAlerts } from "@/server/alerts";
import { dueAlerts, daysLeftText } from "@/lib/alerts";
import { madridIso } from "@/lib/madrid-date";
import { MoneyVsTaxPanel } from "@/components/app/MoneyVsTaxPanel";
import { UpgradeNotice } from "@/components/app/UpgradeNotice";
import { allFeatureAccess, FEATURE_MIN_PLAN, FEATURE_NAME } from "@/server/billing/features";
import { getPlan } from "@/content/pricing";
import { AccountWarnings } from "@/components/app/AccountWarnings";
import { YearNotice } from "@/components/app/YearNotice";
import { SisterReferral } from "@/components/content/SisterReferral";
import { formatDate, formatEur } from "@/lib/format";
import { ResultDetails } from "@/components/tools/ResultDetails";

export default async function Dashboard() {
  const supabase = (await createSessionClient())!;
  const { data } = await supabase.auth.getUser();
  const [{ profile, invoices, warnings: loadWarnings }, alertRows, can] = await Promise.all([loadAccount(supabase, data.user!.id), loadAlerts(supabase, data.user!.id), allFeatureAccess(supabase, data.user!.id)]);
  // Con el cobro activo, los avisos son de Pro; con los cobros cerrados no se limita nada.
  const alerts = can.alertas ? alertRows : [];
  if (!profile || profile.onboarding_step !== "done") redirect("/app/bienvenida/");

  const fy = resolveFiscalYear();
  const year = fy.year;
  const s = summarize(profile, invoices, year);
  const maxBar = Math.max(1, ...s.months.map((m) => Math.max(m.income, m.expenses)));
  const empty = invoices.length === 0;
  const today = madridIso();
  const due = dueAlerts(relevantDeadlines(profile, today), alerts, today);

  return (
    <div>
      <h1 className="text-3xl font-[750]">Hola{profile.full_name ? `, ${profile.full_name.split(" ")[0]}` : ""}</h1>
      <p className="mt-1 text-tinta-2">
        {s.quarter}.º trimestre de {year}. Cifras estimadas con tus facturas confirmadas.
      </p>
      <YearNotice fy={fy} ignored={s.outOfYearInvoices} />
      <AccountWarnings warnings={[...loadWarnings, ...s.warnings]} />
      {due.length > 0 && (
        <section className="mt-4 rounded-lg border border-hacienda bg-hacienda-claro p-4" aria-labelledby="avisos-h" data-testid="due-alerts">
          <h2 id="avisos-h" className="font-semibold">Avisos de plazos</h2>
          <ul className="mt-2 space-y-1">
            {due.map((a) => (
              <li key={a.deadline.key}>
                <strong>Modelo {a.deadline.model}</strong> · {a.deadline.title} ({a.deadline.period}): {daysLeftText(a.daysLeft)}, el {formatDate(a.deadline.date)}.
              </li>
            ))}
          </ul>
          <p className="mt-2 text-sm text-tinta-2"><Link href="/app/alertas/" className="underline underline-offset-2">Cambiar mis avisos</Link></p>
        </section>
      )}
      {profile.intra_eu && <SisterReferral context="panel" className="mt-6" />}

      {empty && (
        <div className="mt-6 rounded-lg border border-cuadra/30 bg-cuadra-claro p-5">
          <p className="font-semibold">Empieza registrando tu primer ingreso o gasto</p>
          <p className="mt-1 text-tinta-2">Con cada factura, Asesoría Fiscal Digital recalcula tu beneficio, tu IVA y lo que debes reservar.</p>
          <Link href="/app/facturas/" className="btn btn-primario mt-4">Añadir factura</Link>
        </div>
      )}

      {!can.panel && <div className="mt-8"><UpgradeNotice name={FEATURE_NAME.panel} plan={getPlan(FEATURE_MIN_PLAN.panel).name} /></div>}
      {can.panel && <MoneyVsTaxPanel
        split={s.moneySplit}
        upcoming={s.upcoming}
        regularization={s.retaRegularization}
        regularizationSkipped={s.retaRegularizationSkipped}
        retaBaseMissing={profile.entity_type === "autonomo" && profile.reta_base_monthly == null}
        socialSecurityMonthlyFee={s.socialSecurityMonthlyFee}
        empty={empty}
      />}

      <dl className="mt-8 grid gap-px overflow-hidden rounded-lg border border-linea bg-linea sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="¿Cuánto estoy ganando?" value={formatEur(s.profitYtd)} hint={`Beneficio del año: ${formatEur(s.incomeYtd)} de ingresos menos ${formatEur(s.expensesYtd)} de gastos`} tone="text-cuadra" />
        <Stat label="¿Cuánto debo apartar?" value={formatEur(s.reserve.result.totalToReserve)} hint={s.modelo130PaidToDate > 0 ? `IVA pendiente e IRPF aún no adelantado (ya descontados ${formatEur(s.modelo130PaidToDate)} de 130 anteriores)` : "IVA pendiente e IRPF aún no adelantado"} tone="text-hacienda-fuerte" />
        <Stat label="IVA de este trimestre (303)" value={formatEur(s.modelo303.result.finalResult)} hint={`Vence el ${formatDate(s.modelo303.result.dueDate)}`} tone="text-hacienda-fuerte" />
        <Stat label="IRPF de este trimestre (130)" value={s.modelo130 ? formatEur(s.modelo130.result.amountToPay) : "No presentas 130"} hint={s.modelo130 ? `Vence el ${formatDate(s.modelo130.result.dueDate)}` : "Según tu régimen de IRPF"} tone="text-hacienda-fuerte" />
      </dl>

      <div className="mt-8 grid gap-6 lg:grid-cols-[2fr_1fr]">
        <section className="rounded-lg border border-linea bg-blanco p-5" aria-labelledby="evol">
          <h2 id="evol" className="font-semibold">Ingresos y gastos por mes</h2>
          <div className="mt-4 flex h-40 items-end gap-1.5" role="img" aria-label="Gráfico de ingresos y gastos mensuales">
            {s.months.map((m) => (
              <div key={m.month} className="flex flex-1 flex-col items-center gap-1">
                <div className="flex h-32 w-full items-end gap-0.5">
                  <div className="flex-1 rounded-t-sm bg-cuadra" style={{ height: `${(m.income / maxBar) * 100}%` }} title={`Ingresos ${formatEur(m.income)}`} />
                  <div className="flex-1 rounded-t-sm bg-tinta-3/45" style={{ height: `${(m.expenses / maxBar) * 100}%` }} title={`Gastos ${formatEur(m.expenses)}`} />
                </div>
                <span className="text-[0.7rem] text-tinta-3">{"EFMAMJJASOND"[m.month - 1]}</span>
              </div>
            ))}
          </div>
          <p className="mt-3 flex gap-4 text-sm text-tinta-2">
            <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-cuadra" />Ingresos</span>
            <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-tinta-3/45" />Gastos deducibles</span>
          </p>
        </section>

        <section className="rounded-lg border border-linea bg-blanco p-5" aria-labelledby="pend">
          <h2 id="pend" className="font-semibold">¿Qué tengo pendiente?</h2>
          <ul className="mt-3 space-y-3">
            {s.pendingReview > 0 && (
              <li>
                <Link href="/app/facturas/?filtro=revisar" className="text-aviso underline">{s.pendingReview} gasto(s) por revisar</Link>
                <p className="text-sm text-tinta-3">No cuentan como deducibles hasta que los confirmes.</p>
              </li>
            )}
            {s.upcoming.map((d) => (
              <li key={d.key}>
                <p className="font-medium">Modelo {d.model} · {d.period}</p>
                <p className="text-sm text-tinta-2">{formatDate(d.date)} · {d.title}</p>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <section className="mt-8 rounded-lg border border-linea bg-blanco" aria-labelledby="det">
        <h2 id="det" className="p-5 pb-0 font-semibold">De dónde sale la reserva recomendada</h2>
        <ResultDetails result={s.reserve} explanations={can.explicaciones ? explainResult(s.reserve) : undefined} />
      </section>

      <section className="mt-8 rounded-lg border border-linea bg-blanco p-5">
        <h2 className="font-semibold">¿Puedo pagar menos legalmente?</h2>
        <p className="mt-1 text-tinta-2">
          Revisa si te compensa una sociedad con tu beneficio actual o consulta qué gastos puedes deducir.
        </p>
        <div className="mt-3 flex flex-wrap gap-3">
          <Link className="btn btn-secundario" href={`/autonomo-o-sociedad-limitada/`}>Autónomo o SL</Link>
          <Link className="btn btn-secundario" href="/app/facturas/">Revisar gastos</Link>
        </div>
      </section>
    </div>
  );
}

function Stat({ label, value, hint, tone }: { label: string; value: string; hint: string; tone: string }) {
  return (
    <div className="bg-blanco p-5">
      <dt className="text-sm text-tinta-2">{label}</dt>
      <dd className={`cifra mt-1 text-2xl font-[750] ${tone}`}>{value}</dd>
      <dd className="mt-1 text-sm text-tinta-3">{hint}</dd>
    </div>
  );
}
