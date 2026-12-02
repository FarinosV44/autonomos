import { confirmMatches, deleteStatement, undoMatch } from "@/app/app/conciliacion/actions";
import type { InvoiceBrief, MatchedView, MovementBrief, ProposalView, StatementView } from "@/lib/bank/view";
import { AppLink } from "./ui/AppLink";
import { Card } from "./ui/Card";
import { DataTable, type Column } from "./ui/DataTable";
import { EmptyState } from "./ui/EmptyState";
import { AppIcon } from "./ui/icons";
import { formatCents, shortDate } from "./ui/money";
import { Pill, type PillTone } from "./ui/Pill";

const CONFIDENCE: Record<ProposalView["confidence"], { label: string; tone: PillTone }> = {
  alta: { label: "Confianza alta", tone: "ok" },
  media: { label: "Confianza media", tone: "info" },
  baja: { label: "Confianza baja", tone: "warn" },
};

const SOURCE = { norma43: "Norma 43", csv: "CSV" } as const;
const plural = (n: number, one: string, many: string) => `${n.toLocaleString("es-ES")} ${n === 1 ? one : many}`;
const verbOf = (i: InvoiceBrief) => (i.direction === "issued" ? "cobrada" : "pagada");
const sideOf = (i: InvoiceBrief) => (i.direction === "issued" ? "Cliente" : "Proveedor");
const invoiceName = (i: InvoiceBrief) => i.number || "factura sin número";

function Fact({ label, children, wide = false }: { label: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className={`min-w-0 ${wide ? "sm:col-span-2" : ""}`}>
      <dt className="text-xs font-semibold uppercase tracking-wide text-tinta-3">{label}</dt>
      <dd className="mt-0.5 break-words text-tinta">{children}</dd>
    </div>
  );
}

function InvoiceFacts({ i }: { i: InvoiceBrief }) {
  return (
    <dl className="grid gap-x-4 gap-y-2 sm:grid-cols-2">
      <Fact label="Factura">
        <AppLink href={`/app/facturas/${i.id}/`} className="font-semibold text-cuadra-oscuro underline underline-offset-2">
          {invoiceName(i)}
        </AppLink>
      </Fact>
      <Fact label={sideOf(i)}>{i.name || "—"}</Fact>
      <Fact label="Emitida">{shortDate(i.issueDate)}</Fact>
      <Fact label="Vencimiento">{i.dueDate ? shortDate(i.dueDate) : "Sin fecha"}</Fact>
      <Fact label={i.direction === "issued" ? "Falta por cobrar" : "Falta por pagar"} wide>
        <span className="cifra-tab font-semibold">{formatCents(Math.abs(i.totalCents))}</span>
      </Fact>
    </dl>
  );
}

function ProposalItem({ p }: { p: ProposalView }) {
  const c = CONFIDENCE[p.confidence];
  const incoming = p.movement.amountCents > 0;
  const pair = `${p.movementId}:${p.invoiceId}`;
  const checkId = `pair-${p.movementId}`;
  const label = `${incoming ? "Cobro" : "Pago"} de ${formatCents(Math.abs(p.movement.amountCents))} del ${shortDate(p.movement.valueDate)} con la factura ${invoiceName(p.invoice)}`;
  return (
    <li data-testid="proposal" data-confidence={p.confidence} data-ambiguous={p.ambiguous ? "true" : "false"} className="min-w-0 rounded-xl border border-linea bg-blanco p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <input id={checkId} type="checkbox" name="pair" value={pair} defaultChecked={p.confidence === "alta" && !p.ambiguous} className="size-5 shrink-0 accent-cuadra" />
        <label htmlFor={checkId} className="sr-only">Seleccionar: {label}</label>
        <Pill tone={c.tone}>{c.label}</Pill>
        <span className="text-sm text-tinta-2">Puntuación <strong className="cifra-tab text-tinta">{p.score}</strong> de 100</span>
        {p.ambiguous && <Pill tone="warn">Hay otra opción parecida</Pill>}
      </div>
      <div className="mt-4 grid gap-5 lg:grid-cols-2">
        <div className="min-w-0">
          <h3 className="mb-2 text-sm font-[700] text-tinta-2">Movimiento del banco</h3>
          <dl className="grid gap-x-4 gap-y-2 sm:grid-cols-2">
            <Fact label="Fecha valor">{shortDate(p.movement.valueDate)}</Fact>
            <Fact label={incoming ? "Abono (entra)" : "Cargo (sale)"}>
              <span className="cifra-tab font-semibold">{formatCents(Math.abs(p.movement.amountCents))}</span>
            </Fact>
            <Fact label="Concepto" wide>{p.movement.concept || "Sin concepto"}</Fact>
          </dl>
        </div>
        <div className="min-w-0">
          <h3 className="mb-2 text-sm font-[700] text-tinta-2">Factura pendiente</h3>
          <InvoiceFacts i={p.invoice} />
        </div>
      </div>
      <ul className="mt-4 space-y-1 border-t border-linea-suave pt-3 text-[0.95rem] text-tinta-2" aria-label="Por qué se propone">
        {p.reasons.map((r) => (
          <li key={r} className="flex gap-2">
            <AppIcon name="check" className="mt-1 size-4 shrink-0 text-cuadra" />
            <span className="min-w-0 break-words">{r}</span>
          </li>
        ))}
      </ul>
      {p.alternatives.length > 0 && (
        <details className="mt-3 rounded-lg border border-linea-suave bg-papel px-3 py-2">
          <summary className="cursor-pointer text-[0.95rem] font-semibold text-tinta-2">Otras facturas que también encajan ({p.alternatives.length})</summary>
          <ul className="mt-2 space-y-2">
            {p.alternatives.map((a) => (
              <li key={a.invoice.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-[0.95rem]">
                <span className="min-w-0 break-words">
                  <strong>{invoiceName(a.invoice)}</strong> · {a.invoice.name || "sin nombre"} · vence {a.invoice.dueDate ? shortDate(a.invoice.dueDate) : "sin fecha"} · puntuación {a.score}
                </span>
                <button type="submit" name="only" value={`${p.movementId}:${a.invoice.id}`} className="btn btn-secundario" aria-label={`Confirmar con la factura ${invoiceName(a.invoice)} en lugar de ${invoiceName(p.invoice)}`}>
                  Usar esta
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="submit" name="only" value={pair} className="btn btn-primario" aria-label={`Confirmar: ${label}`}>
          Confirmar solo esta
        </button>
        <span className="text-sm text-tinta-3">La factura pasará a {verbOf(p.invoice)} con fecha {shortDate(p.movement.valueDate)}.</span>
      </div>
    </li>
  );
}

/** Pantalla de conciliación: propuestas por confirmar, movimientos sin coincidencia, emparejamientos recientes y extractos. */
export function BankReconciliation({
  proposals,
  unmatched,
  unmatchedTotal,
  matched,
  statements,
}: {
  proposals: readonly ProposalView[];
  unmatched: readonly MovementBrief[];
  unmatchedTotal: number;
  matched: readonly MatchedView[];
  statements: readonly StatementView[];
}) {
  const high = proposals.filter((p) => p.confidence === "alta" && !p.ambiguous).length;
  const unmatchedColumns: Column<MovementBrief>[] = [
    { key: "fecha", header: "Fecha valor", primary: true, rowHeader: true, className: "whitespace-nowrap cifra-tab", cell: (m) => shortDate(m.valueDate) },
    { key: "importe", header: "Importe", align: "right", className: "whitespace-nowrap cifra-tab", cell: (m) => formatCents(m.amountCents) },
    { key: "tipo", header: "Tipo", className: "whitespace-nowrap", cell: (m) => (m.amountCents > 0 ? "Abono (entra)" : "Cargo (sale)") },
    { key: "concepto", header: "Concepto", className: "min-w-[14rem] max-w-[28rem] break-words", cell: (m) => m.concept || "—" },
  ];

  return (
    <div className="space-y-6">
      <Card
        testId="bank-proposals"
        title="Coincidencias propuestas"
        description="Casamos cada movimiento con una factura pendiente por importe exacto, fecha y concepto. Nada se aplica solo: tú confirmas, una a una o varias a la vez."
      >
        {proposals.length === 0 ? (
          <EmptyState icon="inbox" title="No hay coincidencias por confirmar">
            {unmatchedTotal > 0
              ? "Ningún movimiento sin casar coincide con el importe exacto de una factura pendiente."
              : "Sube un extracto y aquí verás qué factura cobra o paga cada movimiento."}
          </EmptyState>
        ) : (
          <form action={confirmMatches} aria-label="Confirmar coincidencias">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <p role="status" className="text-tinta-2" data-testid="proposals-summary">
                {plural(proposals.length, "propuesta", "propuestas")}; <strong className="text-tinta">{high.toLocaleString("es-ES")} de confianza alta</strong> {high === 1 ? "viene marcada" : "vienen marcadas"}. Las demás las marcas tú tras revisarlas.
              </p>
              <button type="submit" className="btn btn-primario w-full sm:w-auto" data-testid="confirm-selected">Confirmar las marcadas</button>
            </div>
            <ul className="space-y-4" aria-label="Propuestas de coincidencia">
              {proposals.map((p) => <ProposalItem key={p.movementId} p={p} />)}
            </ul>
            <div className="mt-4">
              <button type="submit" className="btn btn-primario w-full sm:w-auto">Confirmar las marcadas</button>
            </div>
          </form>
        )}
      </Card>

      {unmatched.length > 0 && (
        <Card testId="bank-unmatched" title={`Movimientos sin coincidencia (${unmatchedTotal.toLocaleString("es-ES")})`} description="No hay ninguna factura pendiente con ese importe exacto: puede ser un pago parcial, algo que no es una factura o una factura que aún no has registrado.">
          <details>
            <summary className="cursor-pointer font-semibold text-cuadra-oscuro">Ver los movimientos</summary>
            <div className="mt-4">
              <DataTable caption="Movimientos del banco sin coincidencia" columns={unmatchedColumns} rows={unmatched} rowKey={(m) => m.id} minWidth="min-w-[40rem]" cardsBelow="lg" />
              {unmatchedTotal > unmatched.length && <p className="mt-2 text-sm text-tinta-3">Se muestran los {unmatched.length} primeros.</p>}
            </div>
          </details>
        </Card>
      )}

      <Card testId="bank-matched" title="Emparejamientos confirmados" description="Los últimos. Deshacer devuelve la factura a «pendiente» y el movimiento a «sin casar».">
        {matched.length === 0 ? (
          <p className="text-tinta-2">Todavía no has confirmado ninguno.</p>
        ) : (
          <ul className="divide-y divide-linea-suave" aria-label="Emparejamientos confirmados">
            {matched.map((m) => (
              <li key={m.movement.id} data-testid="matched" className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 py-3">
                <div className="min-w-0 break-words">
                  <p className="font-semibold">
                    <span className="cifra-tab">{formatCents(Math.abs(m.movement.amountCents))}</span> · {m.movement.amountCents > 0 ? "cobro" : "pago"} del {shortDate(m.movement.valueDate)}
                  </p>
                  <p className="text-[0.95rem] text-tinta-2">
                    {m.invoice ? (
                      <>
                        Factura{" "}
                        <AppLink href={`/app/facturas/${m.invoice.id}/`} className="font-semibold text-cuadra-oscuro underline underline-offset-2">{invoiceName(m.invoice)}</AppLink>
                        {m.invoice.name ? ` · ${m.invoice.name}` : ""}
                      </>
                    ) : (
                      "La factura ya no existe."
                    )}
                  </p>
                </div>
                <form action={undoMatch}>
                  <input type="hidden" name="movement" value={m.movement.id} />
                  <button type="submit" className="btn btn-secundario" aria-label={`Deshacer el emparejamiento de ${formatCents(Math.abs(m.movement.amountCents))} del ${shortDate(m.movement.valueDate)}`}>Deshacer</button>
                </form>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {statements.length > 0 && (
        <Card testId="bank-statements" title="Extractos subidos" description="Para borrar un extracto, antes hay que deshacer sus emparejamientos. Borrarlo no cambia ninguna factura.">
          <ul className="divide-y divide-linea-suave" aria-label="Extractos subidos">
            {statements.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 py-3">
                <div className="min-w-0 break-words">
                  <p className="font-semibold">
                    {SOURCE[s.source]}
                    {s.label ? ` · cuenta ${s.label}` : ""}
                    {s.from && s.to ? ` · ${shortDate(s.from)} a ${shortDate(s.to)}` : ""}
                  </p>
                  <p className="text-[0.95rem] text-tinta-2">
                    {plural(s.count, "movimiento", "movimientos")} · subido el {shortDate(s.createdAt)}
                    {s.fileName ? ` · ${s.fileName}` : ""}
                  </p>
                </div>
                {s.locked ? (
                  <Pill tone="neutral">Tiene movimientos casados</Pill>
                ) : (
                  <form action={deleteStatement} className="flex flex-wrap items-center gap-3">
                    <input type="hidden" name="statement" value={s.id} />
                    <label className="flex items-center gap-2 text-[0.95rem]">
                      <input type="checkbox" name="confirmar" className="size-5 accent-cuadra" />
                      Confirmo el borrado
                      <span className="sr-only"> del extracto {s.label ?? s.fileName ?? ""}</span>
                    </label>
                    <button type="submit" className="btn btn-secundario">Borrar extracto</button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
