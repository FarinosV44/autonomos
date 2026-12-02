import { explainStep, type CalculationResult, type MoneySplitResult, type RetaRegularizationResult } from "@cuadra/tax-engine";
import { AppLink } from "@/components/app/ui/AppLink";
import { WhyFigure } from "@/components/tools/ResultDetails";
import { formatDate } from "@/lib/format";
import type { UpcomingDeadline } from "@/server/account";
import { Alert } from "./ui/Alert";
import { Card } from "./ui/Card";
import { formatMoney } from "./ui/money";
import { Pill } from "./ui/Pill";

type Split = CalculationResult<MoneySplitResult>;
type Regularization = CalculationResult<RetaRegularizationResult>;

/** Los avisos de estado de los parámetros del ejercicio se enseñan en «Impuestos»; aquí solo los avisos del propio cálculo. */
const ownWarnings = (ws: readonly string[]) => ws.filter((w) => !w.startsWith("Parámetros del ejercicio"));

/** Reparto del dinero: cada parte, con su desplegable «¿Por qué esta cifra?». */
function parts(split: Split) {
  const r = split.result;
  const why = (ruleId: string) => {
    const step = split.breakdown.find((s) => s.ruleId === ruleId);
    return step ? explainStep(split, step) : null;
  };
  return [
    { id: "iva", label: "IVA que es de Hacienda", hint: "Cobrado a tus clientes y pendiente de ingresar en el 303.", value: r.vat, bar: "bg-hacienda", why: why("SPLIT.IVA") },
    { id: "130", label: "IRPF del trimestre (modelo 130)", hint: "El adelanto que ingresas en el próximo 130.", value: r.irpfModelo130, bar: "bg-hacienda-fuerte", why: why("SPLIT.IRPF_130") },
    { id: "renta", label: "IRPF para la renta", hint: "Lo que supera al 130 y se ajusta al presentar la renta.", value: r.irpfAnnual, bar: "bg-aviso", why: why("SPLIT.IRPF_RENTA") },
    ...(r.withholdings > 0
      ? [{ id: "retenciones", label: "Retenciones que has practicado (111 y 115)", hint: "Descontadas de lo que pagaste a profesionales y arrendadores: son de Hacienda.", value: r.withholdings, bar: "bg-ss", why: why("SPLIT.RETENCIONES") }]
      : []),
    ...(r.pendingPayment > 0
      ? [{ id: "proveedores", label: "Facturas de gastos por pagar", hint: "Sigue en tu cuenta, pero se lo debes a tus proveedores.", value: r.pendingPayment, bar: "bg-ss", why: why("SPLIT.PENDIENTE_PAGO") }]
      : []),
    { id: "tuyo", label: "Tuyo", hint: "Lo que queda una vez apartado lo de Hacienda.", value: r.yours, bar: "bg-cuadra", why: why("SPLIT.TUYO") },
  ];
}

function outcomeText(e: NonNullable<UpcomingDeadline["estimate"]>) {
  if (e.outcome === "a_ingresar") return `${formatMoney(e.amount)} a ingresar`;
  if (e.outcome === "a_compensar") return "Sin pago: sale a compensar";
  return "Sin importe a ingresar";
}

/** Panel principal de /app: lo que es de Hacienda y lo que es tuyo, próximos plazos con importe y aviso del RETA. */
export function MoneyVsTaxPanel({
  split,
  upcoming,
  regularization,
  regularizationSkipped = null,
  retaBaseMissing,
  socialSecurityMonthlyFee,
  empty,
  receivables,
}: {
  /** Facturas emitidas pendientes de cobro y vencidas (recuentos). */
  receivables?: { pendingCount: number; overdueCount: number };
  split: Split;
  upcoming: readonly UpcomingDeadline[];
  regularization: Regularization | null;
  /** Motivo por el que no se calcula la regularización aunque haya base elegida. */
  regularizationSkipped?: "tarifa_plana" | null;
  retaBaseMissing: boolean;
  socialSecurityMonthlyFee: number;
  empty: boolean;
}) {
  const r = split.result;
  const items = parts(split);
  const cash = r.cashEstimate;
  // Las barras solo reparten lo positivo; con un saldo negativo se avisa en texto.
  const barTotal = items.reduce((a, p) => a + Math.max(0, p.value), 0);
  const showBar = !empty && cash > 0 && barTotal > 0;
  const alt = items.map((p) => `${p.label}: ${formatMoney(p.value)}`).join("; ");
  return (
    <Card
      id="dinero-hacienda"
      testId="money-vs-tax"
      title="Tu dinero frente a Hacienda"
      description="De lo que has cobrado según tus facturas, esto es lo que no es tuyo aunque esté en tu cuenta. Es una estimación con tus facturas; con el saldo real de tu cuenta, mira «Tu liquidez real»."
    >
      {empty ? (
        <p className="text-tinta-2">Cuando registres tus primeras facturas verás aquí cuánto es de Hacienda y cuánto es tuyo.</p>
      ) : (
        <>
          <p className="text-sm font-medium text-tinta-2">Dinero estimado según tus facturas</p>
          <p className="cifra text-[2rem] font-[750] leading-tight sm:text-4xl">{formatMoney(cash)}</p>
          {showBar && (
            <div className="mt-3 flex h-3.5 w-full overflow-hidden rounded-full bg-linea-suave" role="img" aria-label={`Reparto de ${formatMoney(cash)}. ${alt}.`}>
              {items.map((p) => (p.value > 0 ? <div key={p.id} className={p.bar} style={{ width: `${(p.value / barTotal) * 100}%` }} /> : null))}
            </div>
          )}
          <dl className="mt-5 grid gap-3 sm:grid-cols-2">
            {items.map((p) => (
              <div key={p.id} className="min-w-0 rounded-xl border border-linea-suave bg-papel/70 p-4">
                <dt className="flex items-center gap-2 text-sm font-medium text-tinta-2">
                  <span aria-hidden className={`size-2.5 shrink-0 rounded-sm ${p.bar}`} />
                  {p.label}
                </dt>
                <dd className={`cifra romper mt-1 text-2xl font-[750] ${p.id === "tuyo" ? "text-cuadra" : p.id === "proveedores" ? "text-ss" : "text-hacienda-fuerte"}`}>{formatMoney(p.value)}</dd>
                <dd className="mt-1 text-sm text-tinta-3">{p.hint}</dd>
                {p.why && <dd><WhyFigure grouped explanation={p.why} className="mt-2" /></dd>}
              </div>
            ))}
          </dl>
          <p className="mt-4 text-tinta-2">
            Hacienda se lleva el <strong className="text-tinta">{r.haciendaSharePercent.toLocaleString("es-ES")} %</strong> del dinero estimado ({formatMoney(r.haciendaTotal)}).
            {socialSecurityMonthlyFee > 0 && (
              <> La próxima cuota de autónomos es de {formatMoney(socialSecurityMonthlyFee)}: tras apartarla te quedan <strong className="text-tinta">{formatMoney(r.yoursAfterSocialSecurity)}</strong>.</>
            )}
          </p>
          {r.pendingCollection > 0 && (
            <section aria-labelledby="iva-no-cobrado" data-testid="unpaid-vat" className="mt-4 rounded-xl border border-hacienda/40 bg-hacienda-claro p-4">
              <h3 id="iva-no-cobrado" className="text-base font-[700]">IVA de facturas aún no cobradas</h3>
              <p className="cifra mt-1 text-2xl font-[750] text-hacienda-fuerte">{formatMoney(r.unpaidVat)}</p>
              <p className="mt-1 text-tinta-2">
                Tienes {receivables?.pendingCount ?? ""} {receivables?.pendingCount === 1 ? "factura emitida" : "facturas emitidas"} por cobrar ({formatMoney(r.pendingCollection)} con IVA), y ese dinero no está en el «dinero estimado». Aun así, el IVA de {receivables?.pendingCount === 1 ? "esa factura" : "esas facturas"} ya cuenta como de Hacienda: se ingresa en el 303 del trimestre en que la emitiste, la hayan pagado o no (criterio de devengo, art. 75 de la Ley del IVA). Si el cliente acaba sin pagar, solo podrás recuperarlo cumpliendo los requisitos del art. 80.Cuatro.
                {receivables && receivables.overdueCount > 0 && <> <strong className="text-tinta">{receivables.overdueCount} {receivables.overdueCount === 1 ? "está vencida" : "están vencidas"}.</strong></>}
              </p>
              <p className="mt-2 text-sm">
                <AppLink href="/app/facturas/?filtro=pendientes" className="font-medium underline underline-offset-2 hover:text-tinta">Ver las facturas pendientes de cobro</AppLink>
              </p>
            </section>
          )}
          {ownWarnings(split.warnings).map((w) => (
            <Alert key={w} tone="error" className="mt-3">{w}</Alert>
          ))}
        </>
      )}

      <h3 className="mt-8 text-base font-[700]">Próximos plazos y cuánto toca pagar</h3>
      {upcoming.length === 0 ? (
        <p className="mt-2 text-tinta-2">No hay plazos próximos para tu perfil.</p>
      ) : (
        <ul className="mt-3 divide-y divide-linea-suave overflow-hidden rounded-xl border border-linea" data-testid="upcoming-deadlines">
          {upcoming.slice(0, 5).map((d) => (
            <li key={d.key} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3">
              <span className="min-w-0 romper">
                <span className="font-semibold">{/^\d/.test(d.model) ? `Modelo ${d.model}` : d.model}</span> · {d.title}
                <span className="block text-sm text-tinta-3">{d.period} · {formatDate(d.date)}</span>
              </span>
              <span className="sm:text-right">
                {d.estimate ? (
                  <>
                    <span className="cifra block font-semibold text-hacienda-fuerte">{outcomeText(d.estimate)}</span>
                    {d.estimate.provisional && <Pill tone="warn" className="mt-1">Estimado: faltan facturas del trimestre</Pill>}
                  </>
                ) : (
                  <span className="text-sm text-tinta-3">Sin importe estimado</span>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-2 text-sm text-tinta-3">
        Los importes salen de tus facturas confirmadas. <AppLink href="/app/alertas/" className="underline underline-offset-2 hover:text-tinta">Configura avisos antes de cada plazo</AppLink>.
      </p>

      {regularization && <RetaNotice reg={regularization} />}
      {regularizationSkipped === "tarifa_plana" && (
        <p className="mt-6 rounded-xl border border-linea bg-papel p-4 text-tinta-2" data-testid="reta-flat-rate">
          Estás en tarifa plana: durante esos meses la cuota no se regulariza con tus rendimientos, así que no calculamos ninguna diferencia. Volveremos a avisarte cuando termine.
        </p>
      )}
      {retaBaseMissing && (
        <p className="mt-6 rounded-xl border border-linea bg-papel p-4 text-tinta-2">
          Indica en <AppLink href="/app/ajustes/" className="font-medium underline underline-offset-2">Ajustes</AppLink> la base de cotización que has elegido en el RETA y te avisaremos si tus rendimientos apuntan a una regularización de la cuota.
        </p>
      )}
    </Card>
  );
}

function RetaNotice({ reg }: { reg: Regularization }) {
  const r = reg.result;
  const step = reg.breakdown.find((s) => s.ruleId === "REG.DIFERENCIA_ANUAL");
  const why = step ? explainStep(reg, step) : null;
  const tone = r.outcome === "sin_diferencia" ? "border-linea bg-papel" : "border-hacienda/40 bg-hacienda-claro/70";
  return (
    <div className={`mt-6 rounded-xl border p-4 sm:p-5 ${tone}`} data-testid="reta-notice">
      <p className="font-semibold">Cuota de autónomos y regularización</p>
      {r.outcome === "sin_diferencia" ? (
        <p className="mt-1 text-tinta-2">
          Tu base de {formatMoney(r.chosenMonthlyBase)}/mes está dentro de la horquilla del tramo {r.expectedBracket} ({formatMoney(r.expectedBaseMin)} a {formatMoney(r.expectedBaseMax)}) que corresponde a tus rendimientos proyectados ({formatMoney(r.projectedAnnualNetIncome, true)} al año). No se espera regularización.
        </p>
      ) : (
        <p className="mt-1 text-tinta-2">
          Con lo registrado hasta hoy tus rendimientos proyectados ({formatMoney(r.projectedAnnualNetIncome, true)} al año) caen en el tramo {r.expectedBracket}, con base entre {formatMoney(r.expectedBaseMin)} y {formatMoney(r.expectedBaseMax)}. Cotizas por {formatMoney(r.chosenMonthlyBase)}/mes:{" "}
          {r.outcome === "a_pagar" ? (
            <>si no la cambias, la Seguridad Social te reclamaría unos <strong className="text-tinta">{formatMoney(r.annualDifference)}</strong> al regularizar.</>
          ) : (
            <>cotizas de más y te devolverían unos <strong className="text-tinta">{formatMoney(Math.abs(r.annualDifference))}</strong> al regularizar.</>
          )}{" "}
          {r.shouldReview && "Puedes cambiar la base hasta seis veces al año desde Import@ss."}
        </p>
      )}
      {ownWarnings(reg.warnings).map((w) => (
        <p key={w} className="mt-1 text-sm text-tinta-2">{w}</p>
      ))}
      <p className="mt-1 text-sm text-tinta-3">Estimación con tus facturas, no con los datos de la Agencia Tributaria, que son los que usa la Seguridad Social.</p>
      {why && <WhyFigure grouped explanation={why} className="mt-2" />}
    </div>
  );
}
