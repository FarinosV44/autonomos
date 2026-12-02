import { redirect } from "next/navigation";
import { createSessionClient } from "@/lib/supabase/server";
import { explainResult } from "@cuadra/tax-engine";
import { loadAccount, relevantDeadlines, resolveFiscalYear, summarize } from "@/server/account";
import { loadAlerts } from "@/server/alerts";
import { dueAlerts, daysLeftText } from "@/lib/alerts";
import { madridIso } from "@/lib/madrid-date";
import { MoneyVsTaxPanel } from "@/components/app/MoneyVsTaxPanel";
import { LiquidityCard } from "@/components/app/LiquidityCard";
import { PendingItemsCard } from "@/components/app/PendingItemsCard";
import { buildLiquidity, loadLatestBalance } from "@/server/liquidity";
import { closingYear } from "@/server/cierre-ano";
import { isSupportedYear } from "@/server/trimestre";
import { CloseQuarterBlock, closeQuarterItems } from "@/components/app/CloseQuarterBlock";
import { UpgradeNotice } from "@/components/app/UpgradeNotice";
import { allFeatureAccess, FEATURE_MIN_PLAN, FEATURE_NAME } from "@/server/billing/features";
import { getPlan } from "@/content/pricing";
import { AccountWarnings } from "@/components/app/AccountWarnings";
import { YearNotice } from "@/components/app/YearNotice";
import { SisterReferral } from "@/components/content/SisterReferral";
import { AppLink } from "@/components/app/ui/AppLink";
import { formatDate } from "@/lib/format";
import { ResultDetails } from "@/components/tools/ResultDetails";
import { Alert, AppIcon, Card, formatMoney, PageHeader } from "@/components/app/ui";

const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

export default async function Dashboard() {
  const supabase = (await createSessionClient())!;
  const { data } = await supabase.auth.getUser();
  const [{ profile, invoices, warnings: loadWarnings, assets }, alertRows, can] = await Promise.all([loadAccount(supabase, data.user!.id), loadAlerts(supabase, data.user!.id), allFeatureAccess(supabase, data.user!.id)]);
  // Con el cobro activo, los avisos son de Pro; con los cobros cerrados no se limita nada.
  const alerts = can.alertas ? alertRows : [];
  if (!profile || profile.onboarding_step !== "done") redirect("/app/bienvenida/");

  const fy = resolveFiscalYear();
  const year = fy.year;
  const s = summarize(profile, invoices, year, undefined, assets);
  const maxBar = Math.max(1, ...s.months.map((m) => Math.max(m.income, m.expenses)));
  const empty = invoices.length === 0;
  const today = madridIso();
  const balance = can.panel ? await loadLatestBalance(supabase, data.user!.id, today) : null;
  const liquidity = buildLiquidity(s, balance);
  const due = dueAlerts(relevantDeadlines(profile, today), alerts, today);
  const currentMonth = fy.currentYear === year ? Number(today.slice(5, 7)) : 0;
  const pending = closeQuarterItems({
    hasAnyInvoices: !empty,
    quarterInvoiceCount: s.quarterly[s.quarter - 1].invoiceCount,
    pendingReview: s.pendingReview,
    alertsAvailable: can.alertas,
    alertsConfigured: alertRows.length > 0,
  });
  const yearClose = closingYear(today);
  const firstName = profile.full_name?.trim().split(/\s+/)[0];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={`${s.quarter}.º trimestre de ${year}`}
        title={firstName ? `Hola, ${firstName}` : "Hola"}
        description="Así van tus cuentas con las facturas que has confirmado. Todas las cifras son estimaciones."
        actions={
          <>
          <AppLink href="/app/documentos/escanear/" className="btn btn-primario" data-testid="scan-cta">
            <AppIcon name="camera" className="size-5" />
            Escanear factura o ticket
          </AppLink>
          <AppLink href="/app/facturas/?nueva=1#nueva-factura" className="btn btn-secundario">
            <AppIcon name="plus" className="size-5" />
            Añadir factura
          </AppLink>
          </>
        }
      />
      <YearNotice fy={fy} ignored={s.outOfYearInvoices} />
      <AccountWarnings warnings={[...loadWarnings, ...s.warnings]} />
      {due.length > 0 && (
        <Alert tone="warn" title="Plazos que se acercan" testId="due-alerts">
          <ul className="space-y-1">
            {due.map((a) => (
              <li key={a.deadline.key}>
                <strong className="text-tinta">Modelo {a.deadline.model}</strong> · {a.deadline.title} ({a.deadline.period}): {daysLeftText(a.daysLeft)}, el {formatDate(a.deadline.date)}.
              </li>
            ))}
          </ul>
          <p className="mt-2 text-sm">
            <AppLink href="/app/alertas/" className="font-medium underline underline-offset-2">Cambiar mis avisos</AppLink>
          </p>
        </Alert>
      )}
      {profile.intra_eu && <SisterReferral context="panel" />}

      <CloseQuarterBlock quarter={s.quarter} year={year} items={pending} />

      {yearClose.show && isSupportedYear(yearClose.year) && (
        <Card id="cierre-ano" testId="year-close-banner" surface="tint" title={`Cierre de ${yearClose.year}`} description={yearClose.daysLeft === null ? `El año ${yearClose.year} ya ha terminado: completa lo que falte en tus libros antes de las declaraciones de enero.` : yearClose.daysLeft === 0 ? "Hoy es el último día del año." : `Quedan ${yearClose.daysLeft} ${yearClose.daysLeft === 1 ? "día" : "días"} para el 31 de diciembre.`}>
          <p className="max-w-3xl text-tinta-2">Una lista con tus datos: gastos por revisar, borradores, cobros y pagos pendientes, compras que parecen bienes, saltos de numeración, tu cuota de autónomos y los plazos de enero.</p>
          <AppLink href="/app/cierre-de-ano/" className="btn btn-primario mt-4">
            Abrir mi cierre de año
            <AppIcon name="arrowRight" className="size-4" />
          </AppLink>
        </Card>
      )}

      {!can.panel && <UpgradeNotice name={FEATURE_NAME.panel} plan={getPlan(FEATURE_MIN_PLAN.panel).name} />}
      {can.panel && (
        <MoneyVsTaxPanel
          split={s.moneySplit}
          upcoming={s.upcoming}
          regularization={s.retaRegularization}
          regularizationSkipped={s.retaRegularizationSkipped}
          retaBaseMissing={profile.entity_type === "autonomo" && profile.reta_base_monthly == null}
          socialSecurityMonthlyFee={s.socialSecurityMonthlyFee}
          receivables={s.receivables}
          empty={empty}
        />
      )}
      {can.panel && !empty && <LiquidityCard result={liquidity} today={today} balanceCents={balance?.balanceCents} balanceDate={balance?.balanceDate} />}
      {can.panel && !empty && (
        <PendingItemsCard receivables={s.pending.receivables} payables={s.pending.payables} receivableItems={s.pending.receivableItems} payableItems={s.pending.payableItems} />
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Card id="evolucion" title="Ingresos y gastos por mes" description={`Ejercicio ${year}, solo facturas confirmadas.`}>
          <dl className="grid grid-cols-3 gap-3 border-b border-linea-suave pb-4">
            <Figure label="Ingresos" value={formatMoney(s.incomeYtd)} />
            <Figure label="Gastos deducibles" value={formatMoney(s.expensesYtd)} />
            <Figure label="Beneficio" value={formatMoney(s.profitYtd)} strong />
          </dl>
          <figure className="mt-5">
            <div className="flex h-44 items-end gap-1 sm:gap-2" aria-hidden>
              {s.months.map((m) => (
                <div key={m.month} className="flex min-w-0 flex-1 flex-col items-center gap-1.5">
                  <div className="flex h-36 w-full items-end gap-0.5">
                    <div className="flex-1 rounded-t bg-cuadra" style={{ height: `${(m.income / maxBar) * 100}%` }} />
                    <div className="flex-1 rounded-t bg-tinta-3/45" style={{ height: `${(m.expenses / maxBar) * 100}%` }} />
                  </div>
                  <span className={`text-[0.7rem] ${m.month === currentMonth ? "font-bold text-tinta" : "text-tinta-3"}`}>{MONTHS[m.month - 1]}</span>
                </div>
              ))}
            </div>
            <figcaption className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-tinta-2">
              <span className="inline-flex items-center gap-1.5"><span aria-hidden className="size-2.5 rounded-sm bg-cuadra" />Ingresos</span>
              <span className="inline-flex items-center gap-1.5"><span aria-hidden className="size-2.5 rounded-sm bg-tinta-3/45" />Gastos deducibles</span>
            </figcaption>
            <table className="sr-only">
              <caption>Ingresos y gastos deducibles por mes de {year}</caption>
              <thead>
                <tr><th scope="col">Mes</th><th scope="col">Ingresos</th><th scope="col">Gastos deducibles</th></tr>
              </thead>
              <tbody>
                {s.months.map((m) => (
                  <tr key={m.month}><th scope="row">{MONTHS[m.month - 1]}</th><td>{formatMoney(m.income)}</td><td>{formatMoney(m.expenses)}</td></tr>
                ))}
              </tbody>
            </table>
          </figure>
        </Card>

        <Card surface="tint" title="¿Podrías pagar menos?" description="Compara cuánto te quedaría como sociedad o repasa qué gastos son deducibles." className="self-start">
          <div className="flex flex-col gap-3">
            <AppLink className="btn btn-primario" href="/autonomo-o-sociedad-limitada/">Autónomo o sociedad</AppLink>
            <AppLink className="btn btn-secundario" href="/app/facturas/?tipo=gasto">Revisar mis gastos</AppLink>
          </div>
        </Card>
      </div>

      <Card id="reserva" title="De dónde sale la reserva recomendada" description="Cada paso del cálculo, con su norma y sus fuentes." padded={false}>
        <ResultDetails grouped result={s.reserve} explanations={can.explicaciones ? explainResult(s.reserve) : undefined} />
      </Card>
    </div>
  );
}

function Figure({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-sm text-tinta-2">{label}</dt>
      <dd className={`cifra romper mt-0.5 text-lg font-[750] sm:text-xl ${strong ? "text-cuadra" : ""}`}>{value}</dd>
    </div>
  );
}
