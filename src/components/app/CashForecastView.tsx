import type { CalculationResult, CashForecastResult, ForecastMonth, ForecastWeek, OverdueReceivable } from "@cuadra/tax-engine";
import { BASIS_LABEL, KIND_LABEL, withRunningBalance } from "@/lib/cash-forecast-view";
import { Alert, AppIcon, Card, DataTable, StatCard, StatGrid, formatCents, shortDate, type Column } from "./ui";

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const monthName = (ym: string) => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;
const short = (iso: string) => shortDate(iso).slice(0, 5);
const signed = (c: number) => (c > 0 ? `+${formatCents(c)}` : formatCents(c));
const neg = (c: number) => (c < 0 ? "text-aviso font-semibold" : "");

/**
 * Predicción de tesorería: cifras clave, gráfico de barras del saldo semanal (decorativo: la tabla semanal es su versión
 * accesible), tablas por semana y por mes, cada línea con su origen, cobros atrasados y supuestos. Server component.
 * `csvHref` solo se pasa cuando la descarga está disponible (página con sesión).
 */
export function CashForecastView({ forecast, notes = [], csvHref, balanceHref = "/app/#liquidez" }: { forecast: CalculationResult<CashForecastResult>; notes?: readonly string[]; csvHref?: string; balanceHref?: string }) {
  const r = forecast.result;
  const lines = withRunningBalance(r);
  const overdraft = r.firstNegative ? forecast.warnings[0] : null;
  // Avisos del cálculo y notas de lo que la previsión no ha podido incluir (régimen de IVA, fin de la tarifa plana…).
  const otherWarnings = [...forecast.warnings.filter((w) => w !== overdraft), ...notes];
  const max = Math.max(1, ...r.weeks.map((w) => Math.abs(w.closingCents)), Math.abs(r.lowest.balanceCents));
  const anyNegative = r.weeks.some((w) => w.closingCents < 0);

  const weekCols: Column<ForecastWeek>[] = [
    { key: "semana", header: "Semana", primary: true, rowHeader: true, cell: (w) => `${shortDate(w.start)} – ${shortDate(w.end)}` },
    { key: "entradas", header: "Entradas", align: "right", cell: (w) => formatCents(w.inflowsCents) },
    { key: "salidas", header: "Salidas", align: "right", cell: (w) => formatCents(-w.outflowsCents) },
    { key: "saldo", header: "Saldo al final", align: "right", cell: (w) => <span className={neg(w.closingCents)}>{formatCents(w.closingCents)}</span> },
    { key: "minimo", header: "Punto más bajo", align: "right", cell: (w) => <span className={neg(w.lowestCents)}>{formatCents(w.lowestCents)} <span className="text-tinta-3">({short(w.lowestDate)})</span></span> },
  ];
  const monthCols: Column<ForecastMonth>[] = [
    { key: "mes", header: "Mes", primary: true, rowHeader: true, cell: (m) => `${monthName(m.month)}${m.partial ? " (parcial)" : ""}` },
    { key: "entradas", header: "Entradas", align: "right", cell: (m) => formatCents(m.inflowsCents) },
    { key: "salidas", header: "Salidas", align: "right", cell: (m) => formatCents(-m.outflowsCents) },
    { key: "neto", header: "Diferencia", align: "right", cell: (m) => signed(m.netCents) },
    { key: "saldo", header: "Saldo al final", align: "right", cell: (m) => <span className={neg(m.closingCents)}>{formatCents(m.closingCents)}</span> },
  ];
  type Line = (typeof lines)[number];
  const lineCols: Column<Line>[] = [
    { key: "fecha", header: "Fecha", cell: (m) => shortDate(m.date) },
    { key: "concepto", header: "Concepto", primary: true, rowHeader: true, className: "max-w-[22rem] romper", cell: (m) => <>{m.label}{m.provisional && <span className="ml-1 text-sm text-tinta-3">(provisional)</span>}</> },
    { key: "tipo", header: "Tipo", cell: (m) => KIND_LABEL[m.kind] },
    { key: "porque", header: "Por qué esa fecha", hideOnCard: true, cell: (m) => BASIS_LABEL[m.basis] },
    { key: "importe", header: "Importe", align: "right", cell: (m) => signed(m.amountCents) },
    { key: "saldo", header: "Saldo", align: "right", cell: (m) => <span className={neg(m.balanceCents)}>{formatCents(m.balanceCents)}</span> },
  ];
  const overdueCols: Column<OverdueReceivable>[] = [
    { key: "factura", header: "Factura", primary: true, rowHeader: true, className: "max-w-[22rem] romper", cell: (o) => o.label },
    { key: "debia", header: "Debía cobrarse", cell: (o) => `${shortDate(o.expectedDate)}${o.basis === "plazo_legal" ? " (supuesto: 30 días)" : ""}` },
    { key: "retraso", header: "Retraso", align: "right", cell: (o) => `${o.daysLate} ${o.daysLate === 1 ? "día" : "días"}` },
    { key: "importe", header: "Importe", align: "right", cell: (o) => formatCents(o.amountCents) },
  ];

  return (
    <div className="space-y-6" data-testid="cash-forecast">
      {overdraft ? (
        <Alert tone="error" title="Riesgo de descubierto" testId="forecast-overdraft">{overdraft}</Alert>
      ) : (
        <Alert tone="success" testId="forecast-ok" live={false}>Con lo que sabemos, tu saldo no baja de cero en las próximas {r.weeks.length} semanas.</Alert>
      )}
      {otherWarnings.length > 0 && (
        <Alert tone="warn" title="Ten en cuenta" testId="forecast-warnings" live={false}>
          <ul className="list-disc space-y-1 pl-5">
            {otherWarnings.map((w) => <li key={w}>{w}</li>)}
          </ul>
          {r.opening.assumedZero && <p className="mt-2"><a href={balanceHref} className="font-medium underline underline-offset-2">Indicar el saldo de mi cuenta</a></p>}
        </Alert>
      )}

      <StatGrid label="Cifras clave de la previsión">
        <StatCard label="Saldo de partida" value={formatCents(r.opening.balanceCents)} hint={r.opening.date ? `Indicado por ti el ${shortDate(r.opening.date)}` : "Sin saldo indicado: se parte de 0"} />
        <StatCard label={`Saldo previsto el ${shortDate(r.horizonEnd)}`} value={formatCents(r.totals.closingCents)} tone={r.totals.closingCents < 0 ? "aviso" : "neutral"} hint={`Entran ${formatCents(r.totals.inflowsCents)} y salen ${formatCents(r.totals.outflowsCents)}`} />
        <StatCard label="Punto más bajo" value={formatCents(r.lowest.balanceCents)} tone={r.lowest.balanceCents < 0 ? "aviso" : "cuadra"} hint={`El ${shortDate(r.lowest.date)}`} />
        <StatCard label="Cobros atrasados (no contados)" value={formatCents(r.overdueReceivablesCents)} tone={r.overdueReceivables.length > 0 ? "aviso" : "neutral"} hint={r.overdueReceivables.length === 1 ? "1 factura" : `${r.overdueReceivables.length} facturas`} />
      </StatGrid>

      <Card id="semanas" title="Saldo semana a semana" description={`Del ${shortDate(r.today)} al ${shortDate(r.horizonEnd)}. Saldo al final de cada semana.`} actions={csvHref ? (
        <a href={csvHref} className="btn btn-secundario" download>
          <AppIcon name="download" className="size-4" />
          Descargar en CSV
        </a>
      ) : undefined}>
        <figure className="mt-2" data-testid="forecast-chart">
          <div className="flex h-48 items-stretch gap-1 sm:gap-1.5" aria-hidden>
            {r.weeks.map((w) => {
              const h = (Math.abs(w.closingCents) / max) * 100;
              return (
                <div key={w.index} className="flex min-w-0 flex-1 flex-col">
                  <div className={`flex w-full flex-col justify-end ${anyNegative ? "h-1/2" : "h-full"}`}>
                    {w.closingCents >= 0 && <div className="w-full rounded-t bg-cuadra" style={{ height: `${h}%` }} />}
                  </div>
                  {anyNegative && (
                    <div className="flex h-1/2 w-full flex-col justify-start border-t border-tinta-3/50">
                      {w.closingCents < 0 && <div className="w-full rounded-b bg-aviso" style={{ height: `${h}%` }} />}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <div className="mt-1 flex gap-1 sm:gap-1.5" aria-hidden>
            {r.weeks.map((w) => <span key={w.index} className="min-w-0 flex-1 truncate text-center text-[0.65rem] text-tinta-3">{w.index % 2 === 0 ? short(w.start) : ""}</span>)}
          </div>
          <figcaption className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-tinta-2">
            <span className="inline-flex items-center gap-1.5"><span aria-hidden className="size-2.5 rounded-sm bg-cuadra" />Saldo positivo</span>
            {anyNegative && <span className="inline-flex items-center gap-1.5"><span aria-hidden className="size-2.5 rounded-sm bg-aviso" />Descubierto</span>}
            <span>La tabla de debajo tiene las mismas cifras.</span>
          </figcaption>
        </figure>
        <div className="mt-5">
          <DataTable caption="Saldo previsto por semana" columns={weekCols} rows={r.weeks} rowKey={(w) => String(w.index)} minWidth="min-w-[36rem]" />
        </div>
      </Card>

      <Card id="meses" title="Totales por mes">
        <DataTable caption="Entradas, salidas y saldo por mes" columns={monthCols} rows={r.months} rowKey={(m) => m.month} minWidth="min-w-[32rem]" />
      </Card>

      <Card id="lineas" title="De dónde sale cada cifra" description="Cada cobro, pago, impuesto y cuota que entra en la previsión, con la fecha en que cae y el saldo que deja.">
        <DataTable caption="Líneas de la previsión" columns={lineCols} rows={lines} rowKey={(m) => m.key} empty="No hay cobros, pagos, impuestos ni cuotas previstos en estas semanas." />
        {(r.later.receivablesCount > 0 || r.later.payablesCount > 0) && (
          <p className="mt-3 text-sm text-tinta-2" data-testid="forecast-later">
            Después del {shortDate(r.horizonEnd)}: {r.later.receivablesCount} {r.later.receivablesCount === 1 ? "cobro" : "cobros"} ({formatCents(r.later.receivablesCents)}) y {r.later.payablesCount} {r.later.payablesCount === 1 ? "pago" : "pagos"} ({formatCents(r.later.payablesCents)}) que no entran en la previsión.
          </p>
        )}
      </Card>

      {r.overdueReceivables.length > 0 && (
        <Card id="atrasados" title="Cobros atrasados" description="Ya deberían haber llegado y no se cuentan en la previsión. Si te los pagan, márcalos como cobrados; si el cliente te ha dado una fecha nueva, cambia el vencimiento de la factura.">
          <DataTable caption="Cobros atrasados que no se cuentan" columns={overdueCols} rows={r.overdueReceivables} rowKey={(o) => o.id} minWidth="min-w-[32rem]" />
        </Card>
      )}

      <Card id="supuestos" title="Supuestos de la previsión" surface="tint">
        <ul className="list-disc space-y-1.5 pl-5 text-tinta-2" data-testid="forecast-assumptions">
          {forecast.assumptions.map((a) => <li key={a}>{a}</li>)}
        </ul>
        <h3 className="mt-5 font-semibold">Lo que no incluye</h3>
        <ul className="mt-2 list-disc space-y-1.5 pl-5 text-tinta-2">
          {forecast.limitations.map((a) => <li key={a}>{a}</li>)}
        </ul>
        <p className="mt-4 text-sm text-tinta-2">
          Calculado con el motor fiscal {forecast.engineVersion}. Fuentes:{" "}
          {forecast.sources.map((s, k) => (
            <span key={s.id}>{k > 0 && " · "}<a href={s.url} className="underline underline-offset-2" rel="noopener noreferrer" target="_blank">{s.title.split(",")[0]}</a></span>
          ))}
          . Es una estimación, no un compromiso de tu banco ni de Hacienda.
        </p>
      </Card>
    </div>
  );
}
