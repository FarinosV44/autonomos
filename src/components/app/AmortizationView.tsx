import type { AmortizationMode, AmortizationResult, AssetResult, CalculationResult } from "@cuadra/tax-engine";
import { AMORTIZATION_QUARTER_LABELS } from "@cuadra/tax-engine";
import { deleteAsset } from "@/app/app/informes/amortizaciones/actions";
import type { ExcludedAsset } from "@/lib/fixed-assets";
import { AssetForm, type AssetFormInitial, type AssetFormInvoice } from "@/components/app/AssetForm";
import { Alert, AppIcon, Card, DataTable, Pill, StatCard, StatGrid, formatCents, shortDate, type Column } from "@/components/app/ui";
import { AppLink } from "@/components/app/ui/AppLink";

export interface AmortizationSuggestion {
  id: string;
  label: string;
  href: string;
}

const pct = (n: number) => `${n.toLocaleString("es-ES")} %`;

function RowActions({ id, name, year }: { id: string; name: string; year: number }) {
  return (
    <span className="flex flex-wrap items-center gap-2">
      <AppLink href={`/app/informes/amortizaciones/?year=${year}&editar=${id}#alta`} className="btn btn-secundario min-h-10 px-3" aria-label={`Editar ${name || "el bien"}`}>Editar</AppLink>
      <form action={deleteAsset}>
        <input type="hidden" name="id" value={id} />
        <button className="btn btn-secundario min-h-10 px-3" aria-label={`Borrar ${name || "el bien"}`}>Borrar</button>
      </form>
    </span>
  );
}

/**
 * Cuadro de amortización por bien del ejercicio (#28): cifras del motor `calculateAmortization` tal cual, el calendario de cada
 * bien, la entrada en el 130 y el formulario de alta. Presentacional: no consulta nada (lo usan la página real y la vista previa).
 */
export function AmortizationView({
  year,
  mode,
  calc,
  linkable,
  editing,
  suggestions,
  csvHref,
  formEnabled = true,
  excluded = [],
}: {
  year: number;
  mode: AmortizationMode;
  calc: CalculationResult<AmortizationResult> | null;
  linkable: readonly AssetFormInvoice[];
  editing?: AssetFormInitial;
  suggestions: readonly AmortizationSuggestion[];
  csvHref: string;
  formEnabled?: boolean;
  /** Bienes guardados que no se cuentan (factura anulada, datos fuera de rango, módulos), con su motivo. */
  excluded?: readonly ExcludedAsset[];
}) {
  const r = calc?.result;
  const assets = r?.assets ?? [];
  const cols: Column<AssetResult>[] = [
    {
      key: "bien",
      header: "Bien",
      primary: true,
      rowHeader: true,
      className: "min-w-44",
      cell: (a) => (
        <>
          <span className="font-medium">{a.name || "Sin nombre"}</span>
          <span className="block text-sm text-tinta-3">{a.kindLabel}</span>
        </>
      ),
    },
    { key: "fecha", header: "En funcionamiento", className: "whitespace-nowrap", cell: (a) => shortDate(a.inServiceDate) },
    { key: "coste", header: "Coste", align: "right", cell: (a) => formatCents(a.costCents) },
    {
      key: "metodo",
      header: "Método",
      cell: (a) => (a.method === "free" ? <Pill tone="info">Libertad de amortización</Pill> : <span className="whitespace-nowrap">{pct(a.coefficientPercent)} lineal</span>),
    },
    { key: "uso", header: "Afecto", align: "right", cell: (a) => pct(a.businessUsePercent) },
    { key: "anio", header: `Amortización ${year}`, align: "right", cell: (a) => (a.notStarted ? "Aún no empieza" : formatCents(a.yearGrossCents)) },
    { key: "ded", header: "Deducible", align: "right", className: "font-semibold", cell: (a) => formatCents(a.yearDeductibleCents) },
    { key: "pend", header: "Pendiente", align: "right", cell: (a) => formatCents(a.pendingCents) },
    {
      key: "acc",
      header: "Acciones",
      hideOnCard: false,
      cell: (a) => <RowActions id={a.id} name={a.name} year={year} />,
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-3">
        <a className="btn btn-secundario" href={csvHref} download>
          <AppIcon name="download" className="size-4" />
          Descargar el cuadro en CSV
        </a>
      </div>

      {excluded.length > 0 && (
        <section aria-labelledby="excluidos-h" className="space-y-3" data-testid="excluded-assets">
          <h2 id="excluidos-h" className="text-lg font-[700]">Bienes que no se están contando</h2>
          <p className="max-w-3xl text-tinta-2">Estos bienes están guardados pero no entran en el cuadro ni en el 130 ni en la renta. Corrígelos o bórralos.</p>
          <DataTable
            caption="Bienes guardados que no se cuentan"
            columns={[
              { key: "n", header: "Bien", primary: true, rowHeader: true, className: "min-w-44", cell: (e: ExcludedAsset) => (<><span className="font-medium">{e.name || "Sin nombre"}</span><span className="block text-sm text-tinta-3">{e.kindLabel}</span></>) },
              { key: "f", header: "En funcionamiento", className: "whitespace-nowrap", cell: (e) => shortDate(e.inServiceDate) },
              { key: "c", header: "Coste", align: "right", cell: (e) => formatCents(e.costCents) },
              { key: "m", header: "Por qué no se cuenta", className: "max-w-80", cell: (e) => e.reason },
              { key: "a", header: "Acciones", hideOnCard: false, cell: (e) => <RowActions id={e.id} name={e.name} year={year} /> },
            ]}
            rows={excluded}
            rowKey={(e) => e.id}
            minWidth="min-w-[52rem]"
          />
        </section>
      )}

      {suggestions.length > 0 && (
        <Alert tone="warn" title={suggestions.length === 1 ? "Una factura de equipos aún cuenta como gasto corriente" : `${suggestions.length} facturas de equipos aún cuentan como gasto corriente`}>
          <p>Un equipo de más de 300 € se amortiza en varios años: da de alta el bien y vincula su factura para que no se cuente entera de golpe.</p>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {suggestions.map((s) => (
              <li key={s.id}>
                <AppLink href={s.href} className="underline underline-offset-2">{s.label}</AppLink>
              </li>
            ))}
          </ul>
        </Alert>
      )}

      <StatGrid label={`Amortización de ${year}`}>
        <StatCard label={`Amortización deducible de ${year}`} value={formatCents(r?.totalDeductibleCents ?? 0)} hint="Entra como gasto en el 130 (acumulado) y en la renta" tone="cuadra" />
        <StatCard label="Bienes" value={String(assets.length)} hint={mode === "normal" ? "Tabla del Impuesto sobre Sociedades (estimación normal)" : "Tabla simplificada (estimación directa simplificada)"} />
        <StatCard label="Libertad de amortización usada" value={formatCents(r?.freeUsedCents ?? 0)} hint={`Límite de ${formatCents(r?.freeLimitCents ?? 2_500_000)} al año`} />
        <StatCard label="Sin amortizar a fin de año" value={formatCents(assets.reduce((s, a) => s + a.pendingCents, 0))} hint="Lo que queda por deducir en los próximos años" />
      </StatGrid>

      {r && assets.length > 0 ? (
        <>
          <section aria-labelledby="bienes-h" className="space-y-3">
            <h2 id="bienes-h" className="text-lg font-[700]">Cuadro por bien</h2>
            <DataTable caption={`Amortización por bien en ${year}`} columns={cols} rows={assets} rowKey={(a) => a.id} minWidth="min-w-[58rem]" />
          </section>

          <section aria-labelledby="trimestres-h" className="space-y-3">
            <h2 id="trimestres-h" className="text-lg font-[700]">Cómo entra en el modelo 130</h2>
            <p className="max-w-3xl text-tinta-2">El 130 es acumulado: cada trimestre suma a la casilla 02 (gastos) la amortización deducible desde el 1 de enero hasta su cierre, calculada por días. La factura de compra de un bien vinculado no se cuenta como gasto corriente.</p>
            <DataTable
              caption={`Amortización deducible por trimestre de ${year}`}
              columns={[
                { key: "q", header: "Trimestre", primary: true, rowHeader: true, cell: (q: number) => AMORTIZATION_QUARTER_LABELS[q] },
                { key: "t", header: "Del trimestre", align: "right", cell: (q: number) => formatCents(r.quarterDeductibleCents[q]) },
                { key: "a", header: "Acumulada (casilla 02)", align: "right", className: "font-semibold", cell: (q: number) => formatCents(r.quarterCumulativeDeductibleCents[q]) },
              ]}
              rows={[0, 1, 2, 3]}
              rowKey={(q) => String(q)}
              minWidth="min-w-[24rem]"
            />
          </section>

          <section aria-labelledby="calendario-h" className="space-y-3">
            <h2 id="calendario-h" className="text-lg font-[700]">Calendario de cada bien</h2>
            <div className="space-y-2">
              {assets.map((a) => (
                <details key={a.id} className="rounded-xl border border-linea bg-blanco px-4 py-3" data-testid="asset-schedule">
                  <summary className="cursor-pointer font-medium">
                    {a.name || "Sin nombre"} <span className="font-normal text-tinta-3">· {a.tableGroup}</span>
                  </summary>
                  <div className="mt-3 space-y-2">
                    {a.freeDeniedReason && <p className="text-sm text-tinta-2">No se aplica la libertad de amortización porque {a.freeDeniedReason}.</p>}
                    <p className="text-sm text-tinta-2">
                      Coste {formatCents(a.costCents)}{a.unitCostCents !== a.costCents ? ` (${formatCents(a.unitCostCents)} por unidad)` : ""} · coeficiente {pct(a.coefficientPercent)} (máximo de la tabla {pct(a.maxCoefficientPercent)}, {a.maxYears} años).
                    </p>
                    <DataTable
                      caption={`Calendario de amortización de ${a.name || "el bien"}`}
                      columns={[
                        { key: "y", header: "Año", primary: true, rowHeader: true, cell: (s: AssetResult["schedule"][number]) => String(s.year) },
                        { key: "d", header: "Días", align: "right", cell: (s) => `${s.days}/${s.daysInYear}` },
                        { key: "g", header: "Amortización", align: "right", cell: (s) => formatCents(s.grossCents) },
                        { key: "dd", header: "Deducible", align: "right", cell: (s) => formatCents(s.deductibleCents) },
                        { key: "ac", header: "Acumulado", align: "right", cell: (s) => formatCents(s.accumulatedCents) },
                        { key: "p", header: "Pendiente", align: "right", cell: (s) => formatCents(s.pendingCents) },
                      ]}
                      rows={a.schedule}
                      rowKey={(s) => String(s.year)}
                      minWidth="min-w-[36rem]"
                      rowClassName={(s) => (s.year === year ? "bg-cuadra-claro/60 font-semibold" : "")}
                    />
                  </div>
                </details>
              ))}
            </div>
          </section>
        </>
      ) : excluded.length > 0 ? null : (
        <Card>
          <p className="text-tinta-2">Todavía no has dado de alta ningún bien. Añade un ordenador, mobiliario, una herramienta o un vehículo y verás su amortización de {year}, cómo entra en el 130 y su calendario.</p>
        </Card>
      )}

      {calc && calc.warnings.length > 0 && (
        <div className="space-y-2" data-testid="amortization-warnings">
          {calc.warnings.map((w) => (
            <Alert key={w} tone="warn" live={false}>{w}</Alert>
          ))}
        </div>
      )}

      {formEnabled && (
        <Card title={editing?.id ? "Editar bien" : "Añadir un bien"} description="El cuadro se calcula con el motor fiscal con los datos que indiques: la base es el coste sin el IVA que deduces." id="alta" testId="asset-card">
          <AssetForm invoices={linkable} initial={editing} />
        </Card>
      )}

      {calc && (
        <Card title="Criterios y fuentes" surface="muted" headingLevel={2}>
          <div className="space-y-3 text-sm text-tinta-2">
            <p>
              Motor fiscal {calc.engineVersion} · {calc.regime} · {calc.parameterStatus === "verified" ? "parámetros verificados" : "parámetros pendientes de verificación final"}.
            </p>
            <ul className="list-disc space-y-1 pl-5">
              {calc.assumptions.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
            <p className="font-semibold text-tinta">Lo que no cubre</p>
            <ul className="list-disc space-y-1 pl-5">
              {calc.limitations.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
            <p className="font-semibold text-tinta">Fuentes</p>
            <ul className="list-disc space-y-1 pl-5">
              {calc.sources.map((s) => (
                <li key={s.id}>
                  <a href={s.url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">{s.title}</a>
                  {s.reference ? `: ${s.reference}` : ""}
                </li>
              ))}
            </ul>
          </div>
        </Card>
      )}
    </div>
  );
}
