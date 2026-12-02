import { explainStep, type CalculationResult, type LiquidityResult } from "@cuadra/tax-engine";
import { WhyFigure } from "@/components/tools/ResultDetails";
import { Alert } from "./ui/Alert";
import { Card } from "./ui/Card";
import { StatCard, StatGrid } from "./ui/StatCard";
import { formatMoney, shortDate } from "./ui/money";
import { BalanceForm } from "./BalanceForm";

type Liquidity = CalculationResult<LiquidityResult>;

/** Reparto visual del saldo positivo: lo de Hacienda, lo de proveedores y lo libre (nunca más ancho que el saldo). */
function barParts(r: LiquidityResult) {
  const hacienda = Math.min(r.haciendaReserve, r.balance);
  const payables = Math.min(r.payables, Math.max(0, r.balance - hacienda));
  const free = Math.max(0, r.balance - hacienda - payables);
  return [
    { id: "hacienda", label: "Hacienda", value: hacienda, cls: "bg-hacienda" },
    { id: "proveedores", label: "Proveedores", value: payables, cls: "bg-ss" },
    { id: "libre", label: "Libre", value: free, cls: "bg-cuadra" },
  ];
}

/**
 * «Tu liquidez real»: el saldo que la persona indica frente a su beneficio y a lo que es de Hacienda y de proveedores.
 * Las cifras son del motor (`calculateLiquidity`); aquí solo se presentan. Sin saldo, invita a indicarlo.
 */
export function LiquidityCard({ result, today, balanceCents, balanceDate }: { result: Liquidity | null; today: string; balanceCents?: number; balanceDate?: string }) {
  const r = result?.result;
  const free = r ? r.free : 0;
  const step = result?.breakdown.find((s) => s.ruleId === "LIQ.LIBRE");
  const why = result && step ? explainStep(result, step) : null;
  const parts = r && r.balance > 0 ? barParts(r) : [];
  const barTotal = parts.reduce((a, p) => a + p.value, 0);
  return (
    <Card
      id="liquidez"
      testId="liquidity"
      title="Tu liquidez real"
      description="Lo que tienes en la cuenta frente a lo que ya es de Hacienda y de tus proveedores. Tú indicas el saldo: todavía no leemos tu banco."
    >
      {!r || !result ? (
        <div className="space-y-4">
          <p className="text-tinta-2">
            Con el saldo de tu cuenta podemos decirte cuánto dinero es realmente tuyo una vez apartado el IVA, el IRPF y las retenciones que debes ingresar. Escríbelo a mano: es solo para ti.
          </p>
          <BalanceForm today={today} />
        </div>
      ) : (
        <div className="space-y-5">
          {r.coverage === "insuficiente" && (
            <Alert tone="error" title="Tu saldo no llega para lo que debes" testId="liquidity-status">
              Entre Hacienda{r.payables > 0 ? " y tus proveedores" : ""} te corresponden {formatMoney(r.haciendaReserve + r.payables)} y en la cuenta tienes {formatMoney(r.balance)}: faltan <strong className="text-tinta">{formatMoney(r.shortfall)}</strong>. Conviene apartar dinero antes de los próximos plazos.
            </Alert>
          )}
          {r.coverage === "justa" && (
            <Alert tone="warn" title="Llegas justo" testId="liquidity-status">
              Cubres lo que debes, pero una vez apartado todo no alcanza para la próxima cuota de autónomos ({formatMoney(r.free - r.freeAfterSocialSecurity)}).
            </Alert>
          )}
          {r.coverage === "holgada" && (
            <Alert tone="success" title="Estás cubierto" testId="liquidity-status">
              Después de apartar lo de Hacienda{r.payables > 0 ? " y lo de tus proveedores" : ""}, te quedan <strong className="text-tinta">{formatMoney(r.free)}</strong> libres en la cuenta.
            </Alert>
          )}
          {r.stale && (
            <Alert tone="info" testId="liquidity-stale">
              Tu saldo es de hace {r.balanceAgeDays} días. Actualízalo para que esta comparación sea fiable.
            </Alert>
          )}

          <StatGrid columns={3} label="Saldo, reserva fiscal y beneficio">
            <StatCard label="Saldo de tu cuenta" value={formatMoney(r.balance)} hint={`A ${shortDate(r.balanceDate)}, el que has indicado`} />
            <StatCard label="Reserva fiscal" value={formatMoney(r.haciendaReserve)} tone="hacienda" hint="IVA, IRPF y retenciones que debes ingresar: no es tuyo" />
            <StatCard label="Beneficio del año" value={formatMoney(r.profitYtd)} hint="Ingresos menos gastos deducibles, sin IVA" />
          </StatGrid>

          <div>
            <p className="text-sm font-medium text-tinta-2">Dinero libre</p>
            <p className={`cifra text-[2rem] font-[750] leading-tight sm:text-4xl ${free < 0 ? "text-aviso" : "text-cuadra"}`} data-testid="liquidity-free">{formatMoney(free)}</p>
            <p className="mt-1 text-sm text-tinta-3">Saldo − reserva fiscal{r.payables > 0 ? " − facturas de gastos por pagar" : ""}.</p>
            {barTotal > 0 && (
              <>
                <div
                  className="mt-3 flex h-3.5 w-full overflow-hidden rounded-full bg-linea-suave"
                  role="img"
                  aria-label={`Reparto de ${formatMoney(r.balance)}. ${parts.map((p) => `${p.label}: ${formatMoney(p.value)}`).join("; ")}.`}
                >
                  {parts.map((p) => (p.value > 0 ? <div key={p.id} className={p.cls} style={{ width: `${(p.value / barTotal) * 100}%` }} /> : null))}
                </div>
                <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm text-tinta-2" aria-hidden>
                  {parts.map((p) => (
                    <li key={p.id} className="inline-flex items-center gap-1.5"><span className={`size-2.5 rounded-sm ${p.cls}`} />{p.label}</li>
                  ))}
                </ul>
              </>
            )}
            {why && <WhyFigure grouped explanation={why} className="mt-2" />}
          </div>

          <ul className="space-y-1.5 text-tinta-2">
            {r.payables > 0 && <li>Debes a proveedores <strong className="text-tinta">{formatMoney(r.payables)}</strong> en facturas de gastos sin pagar: está en tu cuenta, pero no es tuyo.</li>}
            {r.toCollect > 0 && <li>Cuando cobres lo que te deben ({formatMoney(r.toCollect)}), tendrás libres <strong className="text-tinta">{formatMoney(r.freeWhenCollected)}</strong>. El IVA de esas facturas ya está en la reserva fiscal.</li>}
            <li>
              El beneficio no es lo que hay en la cuenta: no cuenta el IVA ni lo que aún no has cobrado o pagado, y tu saldo puede incluir dinero personal.
              {r.gapIsLarge && <> Tu saldo se aleja {formatMoney(Math.abs(r.estimateGap))} del dinero que estimamos con tus facturas ({formatMoney(r.cashEstimate)}): puede faltar algún cobro, gasto o movimiento por registrar.</>}
            </li>
          </ul>

          <details className="rounded-xl border border-linea-suave bg-papel/70 p-4">
            <summary className="cursor-pointer font-medium text-cuadra-oscuro underline underline-offset-2">Actualizar mi saldo</summary>
            <div className="mt-4">
              <BalanceForm today={today} currentCents={balanceCents} currentDate={balanceDate} />
            </div>
          </details>
        </div>
      )}
    </Card>
  );
}
