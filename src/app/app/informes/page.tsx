import type { Metadata } from "next";
import { SUPPORTED_YEARS, ENGINE_VERSION, type FiscalYear } from "@cuadra/tax-engine";
import { AccountWarnings } from "@/components/app/AccountWarnings";
import { PrintButton } from "@/components/app/PrintButton";
import { formatDate, formatEur } from "@/lib/format";
import { madridIso } from "@/lib/madrid-date";
import { buildReport, parseReportQuery, type ReportRow } from "@/lib/report";
import { createSessionClient } from "@/lib/supabase/server";
import { UpgradeNotice } from "@/components/app/UpgradeNotice";
import { loadAccount, resolveFiscalYear, summarize } from "@/server/account";
import { FEATURE_NAME, featureAccess } from "@/server/billing/features";

export const metadata: Metadata = { title: "Informes", robots: { index: false, follow: false } };

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const eur = (cents: number | null) => (cents === null ? "—" : formatEur(cents / 100));

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const fy = resolveFiscalYear();
  const parsed = parseReportQuery(first(sp.year), first(sp.quarter), fy.year, SUPPORTED_YEARS);
  const { year, quarter } = parsed ?? { year: fy.year, quarter: null };

  const supabase = (await createSessionClient())!;
  const { data } = await supabase.auth.getUser();
  const access = await featureAccess(supabase, data.user!.id, "informes");
  if (!access.allowed) return (<div><h1 className="text-3xl font-[750]">Informes</h1><div className="mt-6 max-w-2xl"><UpgradeNotice name={FEATURE_NAME.informes} plan={access.requiredPlan} /></div></div>);
  const { profile, invoices, warnings: loadWarnings } = await loadAccount(supabase, data.user!.id);
  const s = summarize(profile!, invoices, year as FiscalYear);
  const report = buildReport(s);
  const shown: ReportRow = quarter ? report.rows[quarter - 1] : report.total;
  const qs = `year=${year}${quarter ? `&quarter=${quarter}` : ""}`;
  const scope = quarter ? `${quarter}.º trimestre de ${year}` : `ejercicio ${year}`;
  const started = quarter === null || shown.vat303Cents !== null;
  const generated = formatDate(madridIso());

  return (
    <div>
      <div className="no-print">
        <h1 className="text-3xl font-[750]">Informes</h1>
        <p className="mt-1 max-w-3xl text-tinta-2">Resumen trimestral y anual de tu actividad con las cifras de tu libro registro, listo para imprimir, guardar en PDF o abrir en una hoja de cálculo.</p>
        {parsed === null && <p role="alert" className="mt-4 rounded-md border border-aviso bg-aviso-claro p-3 text-aviso">El ejercicio o el trimestre indicados no son válidos; se muestra el ejercicio en curso.</p>}
        <form method="get" className="mt-6 flex flex-wrap items-end gap-4" aria-label="Elegir periodo">
          <div>
            <label htmlFor="year" className="mb-1 block font-medium">Ejercicio</label>
            <select id="year" name="year" className="campo" defaultValue={String(year)}>
              {[...SUPPORTED_YEARS].sort((a, b) => b - a).map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="quarter" className="mb-1 block font-medium">Periodo</label>
            <select id="quarter" name="quarter" className="campo" defaultValue={quarter ? String(quarter) : "all"}>
              <option value="all">Todo el ejercicio</option>
              {[1, 2, 3, 4].map((q) => <option key={q} value={q}>{q}.º trimestre</option>)}
            </select>
          </div>
          <button className="btn btn-primario">Ver informe</button>
        </form>
        <div className="mt-4 flex flex-wrap gap-3">
          <PrintButton />
          <a className="btn btn-secundario" href={`/api/informes/resumen?${qs}`} download>Descargar CSV del resumen</a>
        </div>
        <AccountWarnings warnings={[...loadWarnings, ...s.warnings]} />
      </div>

      <article className="mt-8" aria-labelledby="informe-h">
        <header className="print-block">
          <h2 id="informe-h" className="text-2xl font-[750]">Informe de {scope}</h2>
          <p className="text-tinta-2">
            {profile?.full_name ? `${profile.full_name} · ` : ""}Generado el {generated} · Motor fiscal {ENGINE_VERSION} · Cifras estimadas con tus facturas confirmadas
          </p>
        </header>

        <dl className="print-block mt-6 grid gap-px overflow-hidden rounded-lg border border-linea bg-linea sm:grid-cols-2 lg:grid-cols-4">
          <Card label="Ingresos (base)" value={eur(shown.incomeCents)} />
          <Card label="Gastos deducibles (base)" value={eur(shown.expenseCents)} />
          <Card label="Beneficio" value={eur(shown.profitCents)} strong />
          <Card label="Facturas confirmadas" value={String(shown.invoiceCount)} />
          <Card label="IVA repercutido" value={eur(shown.vatOutCents)} />
          <Card label="IVA soportado deducible" value={eur(shown.vatInCents)} />
          <Card label={quarter ? "Resultado del modelo 303" : "Suma de los 303 del año"} value={started ? eur(shown.vat303Cents) : "Trimestre sin empezar"} hint="Positivo: a ingresar. Negativo: a compensar." />
          <Card label={quarter ? "Pago fraccionado (modelo 130)" : "Suma de los 130 del año"} value={started ? (profile?.irpf_regime === "directa" || !profile?.irpf_regime ? eur(shown.irpf130Cents) : "No presentas 130") : "Trimestre sin empezar"} />
        </dl>

        <h3 className="mt-8 text-lg font-semibold">Por trimestres</h3>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[44rem] border-collapse text-sm">
            <caption className="sr-only">Cifras por trimestre y total del ejercicio {year}</caption>
            <thead>
              <tr className="border-b border-linea text-left text-tinta-2">
                <th scope="col" className="py-2 pr-3 font-medium">Periodo</th>
                {["Ingresos", "Gastos", "Beneficio", "IVA repercutido", "IVA soportado", "Modelo 303", "Retenciones", "Modelo 130"].map((h) => (
                  <th key={h} scope="col" className="px-2 py-2 text-right font-medium">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[...report.rows, report.total].map((r) => (
                <tr key={r.label} className={`border-b border-linea-suave ${r.quarter === null ? "font-semibold" : ""} ${r.quarter === quarter && quarter !== null ? "bg-cuadra-claro" : ""}`}>
                  <th scope="row" className="py-2 pr-3 text-left font-normal">{r.label}{r.quarter === null && <span className="font-semibold"></span>}</th>
                  {[r.incomeCents, r.expenseCents, r.profitCents, r.vatOutCents, r.vatInCents, r.vat303Cents, r.withholdingCents, r.irpf130Cents].map((v, i) => (
                    <td key={i} className="cifra whitespace-nowrap px-2 py-2 text-right">{eur(v)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-4 max-w-3xl text-sm text-tinta-3">
          Informe orientativo calculado con el motor fiscal a partir de tus facturas confirmadas: no es una declaración ni un justificante de presentación. Los gastos cuentan solo en su parte deducible; los trimestres sin empezar no tienen 303 ni 130. Si registras la cuota de autónomos como gasto, ya está en la columna de gastos.
        </p>
      </article>
    </div>
  );
}

function Card({ label, value, hint, strong }: { label: string; value: string; hint?: string; strong?: boolean }) {
  return (
    <div className="bg-blanco p-4">
      <dt className="text-sm text-tinta-2">{label}</dt>
      <dd className={`cifra mt-1 text-xl ${strong ? "font-[750] text-cuadra" : "font-semibold"}`}>{value}</dd>
      {hint && <dd className="text-sm text-tinta-3">{hint}</dd>}
    </div>
  );
}
