import Link from "next/link";
import { explainStep, type CalculationResult, type MoneySplitResult, type RetaRegularizationResult } from "@cuadra/tax-engine";
import { WhyFigure } from "@/components/tools/ResultDetails";
import { formatDate, formatEur } from "@/lib/format";
import type { UpcomingDeadline } from "@/server/account";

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
    { id: "tuyo", label: "Tuyo", hint: "Lo que queda una vez apartado lo de Hacienda.", value: r.yours, bar: "bg-cuadra", why: why("SPLIT.TUYO") },
  ];
}

function outcomeText(e: NonNullable<UpcomingDeadline["estimate"]>) {
  if (e.outcome === "a_ingresar") return `${formatEur(e.amount)} a ingresar`;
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
}: {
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
  const alt = items.map((p) => `${p.label}: ${formatEur(p.value)}`).join("; ");
  return (
    <section className="mt-8 rounded-lg border border-linea bg-blanco p-5 sm:p-6" aria-labelledby="dinero-hacienda" data-testid="money-vs-tax">
      <h2 id="dinero-hacienda" className="text-xl font-[750]">Tu dinero frente a Hacienda</h2>
      <p className="mt-1 max-w-3xl text-tinta-2">
        De lo que has cobrado según tus facturas, esto es lo que no es tuyo aunque esté en tu cuenta. Es una estimación: no conocemos tu saldo bancario.
      </p>

      {empty ? (
        <p className="mt-4 text-tinta-2">Cuando registres tus primeras facturas verás aquí cuánto es de Hacienda y cuánto es tuyo.</p>
      ) : (
        <>
          <p className="mt-4 text-sm text-tinta-2">Dinero estimado según tus facturas</p>
          <p className="cifra text-3xl font-[750]">{formatEur(cash)}</p>
          {showBar && (
            <div className="mt-3 flex h-4 w-full overflow-hidden rounded-full bg-linea-suave" role="img" aria-label={`Reparto de ${formatEur(cash)}. ${alt}.`}>
              {items.map((p) => (p.value > 0 ? <div key={p.id} className={p.bar} style={{ width: `${(p.value / barTotal) * 100}%` }} /> : null))}
            </div>
          )}
          <dl className="mt-4 grid gap-px overflow-hidden rounded-lg border border-linea bg-linea sm:grid-cols-2">
            {items.map((p) => (
              <div key={p.id} className="bg-blanco p-4">
                <dt className="flex items-center gap-2 text-sm text-tinta-2">
                  <span aria-hidden className={`size-2.5 shrink-0 rounded-sm ${p.bar}`} />
                  {p.label}
                </dt>
                <dd className={`cifra mt-1 text-2xl font-[750] ${p.id === "tuyo" ? "text-cuadra" : "text-hacienda-fuerte"}`}>{formatEur(p.value)}</dd>
                <dd className="mt-1 text-sm text-tinta-3">{p.hint}</dd>
                {p.why && <WhyFigure explanation={p.why} className="mt-2" />}
              </div>
            ))}
          </dl>
          <p className="mt-3 text-tinta-2">
            Hacienda se lleva el <strong>{r.haciendaSharePercent.toLocaleString("es-ES")} %</strong> del dinero estimado ({formatEur(r.haciendaTotal)}).
            {socialSecurityMonthlyFee > 0 && (
              <> La próxima cuota de autónomos es de {formatEur(socialSecurityMonthlyFee)}: tras apartarla te quedan <strong>{formatEur(r.yoursAfterSocialSecurity)}</strong>.</>
            )}
          </p>
          {ownWarnings(split.warnings).map((w) => (
            <p key={w} role="status" className="mt-3 rounded-md border border-aviso bg-aviso-claro p-3 text-aviso">{w}</p>
          ))}
        </>
      )}

      <h3 className="mt-8 font-semibold">Próximos plazos y cuánto toca pagar</h3>
      {upcoming.length === 0 ? (
        <p className="mt-2 text-tinta-2">No hay plazos próximos para tu perfil.</p>
      ) : (
        <ul className="mt-3 divide-y divide-linea-suave rounded-lg border border-linea" data-testid="upcoming-deadlines">
          {upcoming.slice(0, 5).map((d) => (
            <li key={d.key} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 p-3 sm:px-4">
              <span>
                <span className="font-medium">{/^\d/.test(d.model) ? `Modelo ${d.model}` : d.model}</span> · {d.title}
                <span className="block text-sm text-tinta-3">{d.period} · {formatDate(d.date)}</span>
              </span>
              <span className="text-right">
                {d.estimate ? (
                  <>
                    <span className="cifra font-semibold text-hacienda-fuerte">{outcomeText(d.estimate)}</span>
                    {d.estimate.provisional && <span className="block text-sm text-tinta-3">Estimado: faltan facturas del trimestre</span>}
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
        Los importes salen de tus facturas confirmadas. <Link href="/app/alertas/" className="underline underline-offset-2">Configura avisos antes de cada plazo</Link>.
      </p>

      {regularization && <RetaNotice reg={regularization} />}
      {regularizationSkipped === "tarifa_plana" && (
        <p className="mt-6 rounded-md border border-linea bg-papel p-3 text-tinta-2" data-testid="reta-flat-rate">
          Estás en tarifa plana: durante esos meses la cuota no se regulariza con tus rendimientos, así que no calculamos ninguna diferencia. Volveremos a avisarte cuando termine.
        </p>
      )}
      {retaBaseMissing && (
        <p className="mt-6 rounded-md border border-linea bg-papel p-3 text-tinta-2">
          Indica en <Link href="/app/ajustes/" className="underline underline-offset-2">Ajustes</Link> la base de cotización que has elegido en el RETA y te avisaremos si tus rendimientos apuntan a una regularización de la cuota.
        </p>
      )}
    </section>
  );
}

function RetaNotice({ reg }: { reg: Regularization }) {
  const r = reg.result;
  const step = reg.breakdown.find((s) => s.ruleId === "REG.DIFERENCIA_ANUAL");
  const why = step ? explainStep(reg, step) : null;
  const tone = r.outcome === "sin_diferencia" ? "border-linea bg-papel text-tinta-2" : "border-hacienda bg-hacienda-claro text-tinta";
  return (
    <div className={`mt-6 rounded-md border p-4 ${tone}`} data-testid="reta-notice">
      <p className="font-semibold">Cuota de autónomos y regularización</p>
      {r.outcome === "sin_diferencia" ? (
        <p className="mt-1">
          Tu base de {formatEur(r.chosenMonthlyBase)}/mes está dentro de la horquilla del tramo {r.expectedBracket} ({formatEur(r.expectedBaseMin)} a {formatEur(r.expectedBaseMax)}) que corresponde a tus rendimientos proyectados ({formatEur(r.projectedAnnualNetIncome, true)} al año). No se espera regularización.
        </p>
      ) : (
        <p className="mt-1">
          Con lo registrado hasta hoy tus rendimientos proyectados ({formatEur(r.projectedAnnualNetIncome, true)} al año) caen en el tramo {r.expectedBracket}, con base entre {formatEur(r.expectedBaseMin)} y {formatEur(r.expectedBaseMax)}. Cotizas por {formatEur(r.chosenMonthlyBase)}/mes:{" "}
          {r.outcome === "a_pagar" ? (
            <>si no la cambias, la Seguridad Social te reclamaría unos <strong>{formatEur(r.annualDifference)}</strong> al regularizar.</>
          ) : (
            <>cotizas de más y te devolverían unos <strong>{formatEur(Math.abs(r.annualDifference))}</strong> al regularizar.</>
          )}{" "}
          {r.shouldReview && "Puedes cambiar la base hasta seis veces al año desde Import@ss."}
        </p>
      )}
      {ownWarnings(reg.warnings).map((w) => (
        <p key={w} className="mt-1 text-sm">{w}</p>
      ))}
      <p className="mt-1 text-sm text-tinta-3">Estimación con tus facturas, no con los datos de la Agencia Tributaria, que son los que usa la Seguridad Social.</p>
      {why && <WhyFigure explanation={why} className="mt-2" />}
    </div>
  );
}
