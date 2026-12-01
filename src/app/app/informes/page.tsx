import type { Metadata } from "next";
import { SUPPORTED_YEARS, ENGINE_VERSION, type FiscalYear } from "@cuadra/tax-engine";
import { AccountWarnings } from "@/components/app/AccountWarnings";
import { PrintButton } from "@/components/app/PrintButton";
import { UpgradeNotice } from "@/components/app/UpgradeNotice";
import { Alert, AppIcon, DataTable, FilterBar, LIBROS_TABS, PageHeader, PremiumSelect, RouteTabs, StatCard, StatGrid, formatCents, type Column } from "@/components/app/ui";
import { formatDate } from "@/lib/format";
import { madridIso } from "@/lib/madrid-date";
import { buildReport, parseReportQuery, type ReportRow } from "@/lib/report";
import { createSessionClient } from "@/lib/supabase/server";
import { loadAccount, resolveFiscalYear, summarize } from "@/server/account";
import { FEATURE_NAME, featureAccess } from "@/server/billing/features";

export const metadata: Metadata = { title: "Informes", robots: { index: false, follow: false } };

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const fy = resolveFiscalYear();
  const parsed = parseReportQuery(first(sp.year), first(sp.quarter), fy.year, SUPPORTED_YEARS);
  const { year, quarter } = parsed ?? { year: fy.year, quarter: null };

  const supabase = (await createSessionClient())!;
  const { data } = await supabase.auth.getUser();
  const access = await featureAccess(supabase, data.user!.id, "informes");
  if (!access.allowed) {
    return (
      <div className="space-y-6">
        <PageHeader title="Libros e informes" />
        <RouteTabs label="Libros e informes" items={LIBROS_TABS} current="informes" />
        <UpgradeNotice name={FEATURE_NAME.informes} plan={access.requiredPlan} />
      </div>
    );
  }
  const { profile, invoices, warnings: loadWarnings } = await loadAccount(supabase, data.user!.id);
  const s = summarize(profile!, invoices, year as FiscalYear);
  const report = buildReport(s);
  const shown: ReportRow = quarter ? report.rows[quarter - 1] : report.total;
  const qs = `year=${year}${quarter ? `&quarter=${quarter}` : ""}`;
  const scope = quarter ? `${quarter}.º trimestre de ${year}` : `ejercicio ${year}`;
  const started = quarter === null || shown.vat303Cents !== null;
  const generated = formatDate(madridIso());
  const has130 = profile?.irpf_regime === "directa" || !profile?.irpf_regime;

  const cols: Column<ReportRow>[] = [
    { key: "periodo", header: "Periodo", primary: true, rowHeader: true, className: "whitespace-nowrap font-medium", cell: (r) => r.label },
    ...(
      [
        ["ingresos", "Ingresos", (r: ReportRow) => r.incomeCents],
        ["gastos", "Gastos", (r: ReportRow) => r.expenseCents],
        ["beneficio", "Beneficio", (r: ReportRow) => r.profitCents],
        ["ivaRep", "IVA repercutido", (r: ReportRow) => r.vatOutCents],
        ["ivaSop", "IVA soportado", (r: ReportRow) => r.vatInCents],
        ["m303", "Modelo 303", (r: ReportRow) => r.vat303Cents],
        ["ret", "Retenciones", (r: ReportRow) => r.withholdingCents],
        ["m130", "Modelo 130", (r: ReportRow) => r.irpf130Cents],
      ] as const
    ).map(([key, header, get]) => ({ key, header, align: "right" as const, cell: (r: ReportRow) => formatCents(get(r)) })),
  ];

  return (
    <div className="space-y-6">
      <div className="no-print space-y-6">
        <PageHeader
          title="Libros e informes"
          description="Resumen trimestral y anual de tu actividad con las cifras de tu libro registro, listo para imprimir, guardar en PDF o abrir en una hoja de cálculo."
        />
        <RouteTabs label="Libros e informes" items={LIBROS_TABS} current="informes" />
        {parsed === null && <Alert tone="error">El ejercicio o el trimestre indicados no son válidos; mostramos el ejercicio en curso.</Alert>}
        <FilterBar action="/app/informes/" label="Elegir periodo" submitLabel="Ver informe">
          <PremiumSelect name="year" label="Ejercicio" compact submitOnChange defaultValue={String(year)} className="lg:w-40" options={[...SUPPORTED_YEARS].sort((a, b) => b - a).map((y) => ({ value: String(y), label: String(y) }))} />
          <PremiumSelect
            name="quarter"
            label="Periodo"
            compact
            submitOnChange
            defaultValue={quarter ? String(quarter) : "all"}
            className="lg:w-64"
            options={[{ value: "all", label: "Todo el ejercicio" }, ...[1, 2, 3, 4].map((q) => ({ value: String(q), label: `${q}.º trimestre` }))]}
          />
        </FilterBar>
        <div className="flex flex-wrap gap-3">
          <PrintButton />
          <a className="btn btn-secundario" href={`/api/informes/resumen?${qs}`} download>
            <AppIcon name="download" className="size-4" />
            Descargar CSV del resumen
          </a>
        </div>
        <AccountWarnings warnings={[...loadWarnings, ...s.warnings]} />
      </div>

      <article aria-labelledby="informe-h" className="space-y-6">
        <div className="print-block">
          <h2 id="informe-h" className="text-2xl font-[750]">Informe del {scope}</h2>
          <p className="mt-1 text-tinta-2">
            {profile?.full_name ? `${profile.full_name} · ` : ""}Generado el {generated} · Motor fiscal {ENGINE_VERSION} · Cifras estimadas con tus facturas confirmadas
          </p>
        </div>

        <div className="print-block">
          <StatGrid label={`Cifras del ${scope}`}>
            <StatCard label="Ingresos (base)" value={formatCents(shown.incomeCents)} />
            <StatCard label="Gastos deducibles (base)" value={formatCents(shown.expenseCents)} />
            <StatCard label="Beneficio" value={formatCents(shown.profitCents)} tone="cuadra" />
            <StatCard label="Facturas confirmadas" value={String(shown.invoiceCount)} />
            <StatCard label="IVA repercutido" value={formatCents(shown.vatOutCents)} />
            <StatCard label="IVA soportado deducible" value={formatCents(shown.vatInCents)} />
            <StatCard label={quarter ? "Resultado del modelo 303" : "Suma de los 303 del año"} value={started ? formatCents(shown.vat303Cents) : "Sin empezar"} hint={started ? "Positivo: a ingresar. Negativo: a compensar." : "Este trimestre aún no ha empezado."} tone="hacienda" />
            <StatCard label={quarter ? "Pago fraccionado (modelo 130)" : "Suma de los 130 del año"} value={started ? (has130 ? formatCents(shown.irpf130Cents) : "No presentas 130") : "Sin empezar"} hint={started ? undefined : "Este trimestre aún no ha empezado."} tone="hacienda" />
          </StatGrid>
        </div>

        <section aria-labelledby="trimestres" className="print-block space-y-3">
          <h3 id="trimestres" className="text-lg font-[700]">Por trimestres</h3>
          <DataTable
            caption={`Cifras por trimestre y total del ejercicio ${year}`}
            columns={cols}
            rows={[...report.rows, report.total]}
            rowKey={(r) => r.label}
            minWidth="min-w-[48rem]"
            rowClassName={(r) => `${r.quarter === null ? "font-semibold" : ""} ${r.quarter === quarter && quarter !== null ? "bg-cuadra-claro/60" : ""}`}
          />
        </section>
        <p className="max-w-3xl text-sm text-tinta-3">
          Informe orientativo calculado con el motor fiscal a partir de tus facturas confirmadas: no es una declaración ni un justificante de presentación. Los gastos cuentan solo en su parte deducible; los trimestres sin empezar no tienen 303 ni 130. Si registras la cuota de autónomos como gasto, ya está en la columna de gastos.
        </p>
      </article>
    </div>
  );
}
