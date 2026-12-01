import { explainResult } from "@cuadra/tax-engine";
import { ResultDetails } from "@/components/tools/ResultDetails";
import { createSessionClient } from "@/lib/supabase/server";
import { loadAccount, resolveFiscalYear, summarize } from "@/server/account";
import { SiteLink } from "@/components/layout/SiteLink";
import { AccountWarnings } from "@/components/app/AccountWarnings";
import { YearNotice } from "@/components/app/YearNotice";
import { formatDate, formatEur } from "@/lib/format";
import { featureAccess } from "@/server/billing/features";

const STEPS = ["Simulación", "Borrador", "Revisada", "Autorizada", "Presentada", "Justificante recibido"];

export default async function Page() {
  const supabase = (await createSessionClient())!;
  const { data } = await supabase.auth.getUser();
  const { profile, invoices, warnings: loadWarnings } = await loadAccount(supabase, data.user!.id);
  const why = (await featureAccess(supabase, data.user!.id, "explicaciones")).allowed;
  const fy = resolveFiscalYear();
  const year = fy.year;
  const s = summarize(profile!, invoices, year);
  const items = [
    { model: "303", title: "IVA trimestral", calc: s.modelo303, amount: s.modelo303.result.finalResult, due: s.modelo303.result.dueDate },
    ...(s.modelo130 ? [{ model: "130", title: "Pago fraccionado del IRPF", calc: s.modelo130, amount: s.modelo130.result.amountToPay, due: s.modelo130.result.dueDate }] : []),
  ];
  return (
    <div>
      <h1 className="text-3xl font-[750]">Impuestos del {s.quarter}.º trimestre de {year}</h1>
      <YearNotice fy={fy} ignored={s.outOfYearInvoices} />
      <AccountWarnings warnings={[...loadWarnings, ...s.warnings]} />
      <p className="mt-1 max-w-2xl text-tinta-2">
        Son simulaciones calculadas con tus facturas confirmadas. Nada se presenta sin tu autorización expresa y nada aparecerá como presentado sin el justificante de la Agencia Tributaria.
      </p>
      <p className="mt-3 flex flex-wrap gap-x-6 gap-y-1">
        <SiteLink href="/app/renta/" className="text-cuadra underline underline-offset-4">Tu renta de autónomo</SiteLink>
        <SiteLink href="/app/decisiones/" className="text-cuadra underline underline-offset-4">Decisiones fiscales de 2027</SiteLink>
      </p>
      <ol className="mt-6 flex flex-wrap gap-2 text-sm" aria-label="Estados de una declaración">
        {STEPS.map((st, i) => (
          <li key={st} className={`rounded-full border px-3 py-1 ${i === 0 ? "border-cuadra bg-cuadra-claro text-cuadra-oscuro" : "border-linea text-tinta-3"}`}>
            {i + 1}. {st}
          </li>
        ))}
      </ol>
      <div className="mt-8 space-y-6">
        {items.map((it) => (
          <section key={it.model} className="rounded-lg border border-linea bg-blanco">
            <div className="flex flex-wrap items-baseline justify-between gap-3 p-5">
              <div>
                <h2 className="text-xl font-semibold">Modelo {it.model} · {it.title}</h2>
                <p className="text-sm text-tinta-2">Plazo hasta el {formatDate(it.due)}</p>
              </div>
              <p className="cifra text-3xl font-[750] text-hacienda-fuerte">{formatEur(it.amount)}</p>
            </div>
            <ResultDetails result={it.calc} explanations={why ? explainResult(it.calc) : undefined} />
          </section>
        ))}
      </div>
    </div>
  );
}
