import type { Metadata } from "next";
import { explainResult } from "@cuadra/tax-engine";
import { ResultDetails } from "@/components/tools/ResultDetails";
import { createSessionClient } from "@/lib/supabase/server";
import { loadAccount, resolveFiscalYear, summarize } from "@/server/account";
import { SiteLink } from "@/components/layout/SiteLink";
import { AccountWarnings } from "@/components/app/AccountWarnings";
import { YearNotice } from "@/components/app/YearNotice";
import { Alert, AppIcon, PageHeader, Pill, formatMoney } from "@/components/app/ui";
import { AppLink } from "@/components/app/ui/AppLink";
import { formatDate } from "@/lib/format";
import { featureAccess } from "@/server/billing/features";

export const metadata: Metadata = { title: "Impuestos", robots: { index: false, follow: false } };

export default async function Page() {
  const supabase = (await createSessionClient())!;
  const { data } = await supabase.auth.getUser();
  const { profile, invoices, warnings: loadWarnings, assets } = await loadAccount(supabase, data.user!.id);
  const why = (await featureAccess(supabase, data.user!.id, "explicaciones")).allowed;
  const fy = resolveFiscalYear();
  const year = fy.year;
  const s = summarize(profile!, invoices, year, undefined, assets);
  const items = [
    { model: "303", title: "IVA trimestral", calc: s.modelo303, amount: s.modelo303.result.finalResult, due: s.modelo303.result.dueDate },
    ...(s.modelo130 ? [{ model: "130", title: "Pago fraccionado del IRPF", calc: s.modelo130, amount: s.modelo130.result.amountToPay, due: s.modelo130.result.dueDate }] : []),
  ];
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={`${s.quarter}.º trimestre de ${year}`}
        title="Impuestos del trimestre"
        description="Lo que te saldría en cada modelo con las facturas que has confirmado, y de dónde sale cada cifra."
      />
      <YearNotice fy={fy} ignored={s.outOfYearInvoices} />
      <AccountWarnings warnings={[...loadWarnings, ...s.warnings]} />
      <Alert tone="info" title="Son simulaciones, no presentaciones">
        Nada se presenta ante la Agencia Tributaria desde aquí. Usa estas cifras para saber cuánto apartar y para preparar el modelo con tu gestor o en la sede electrónica.
      </Alert>
      <Alert tone="info" title="Hoja de presentación casilla a casilla">
        Cada modelo tiene su hoja con las casillas del formulario, el botón de copiar y las facturas de las que sale cada cifra. Las retenciones de los modelos{" "}
        <AppLink href="/app/impuestos/111/" className="font-medium underline underline-offset-2">111 (profesionales)</AppLink> y{" "}
        <AppLink href="/app/impuestos/115/" className="font-medium underline underline-offset-2">115 (alquiler de local)</AppLink> salen de los gastos que registras con retención.
      </Alert>
      <nav aria-label="Más sobre tus impuestos" className="flex flex-wrap gap-2">
        <SiteLink href="/app/renta/" className="rounded-full border border-linea bg-blanco px-4 py-2 text-sm font-medium text-cuadra hover:border-cuadra">Tu renta de autónomo</SiteLink>
        <SiteLink href="/app/decisiones/" className="rounded-full border border-linea bg-blanco px-4 py-2 text-sm font-medium text-cuadra hover:border-cuadra">Decisiones fiscales de 2027</SiteLink>
      </nav>
      <div className="space-y-6">
        {items.map((it) => (
          <section key={it.model} aria-labelledby={`m${it.model}`} className="overflow-hidden rounded-2xl border border-linea bg-blanco shadow-[0_1px_2px_rgba(20,35,31,0.05)]">
            <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 p-5 sm:p-6">
              <div className="min-w-0">
                <h2 id={`m${it.model}`} className="text-xl font-[700]">Modelo {it.model} · {it.title}</h2>
                <p className="mt-1 flex flex-wrap items-center gap-2 text-tinta-2">
                  Plazo hasta el {formatDate(it.due)}
                  <Pill tone="warn">Estimación</Pill>
                </p>
              </div>
              <div className="sm:text-right">
                <p className="text-sm font-medium text-tinta-2">{it.amount < 0 ? "A compensar" : "A ingresar"}</p>
                <p className="cifra text-3xl font-[750] text-hacienda-fuerte">{formatMoney(Math.abs(it.amount))}</p>
                <AppLink href={`/app/impuestos/${it.model}/`} className="btn btn-secundario mt-3" data-testid={`hoja-${it.model}`}>
                  Hoja de presentación
                  <AppIcon name="arrowRight" className="size-4" />
                  <span className="sr-only"> del modelo {it.model}</span>
                </AppLink>
              </div>
            </div>
            <div className="border-t border-linea-suave">
              <ResultDetails grouped result={it.calc} explanations={why ? explainResult(it.calc) : undefined} />
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
