import { AppLink } from "@/components/app/ui/AppLink";
import { Alert, AppIcon, Card, Pill, formatMoney } from "@/components/app/ui";
import { formatDate } from "@/lib/format";
import type { AnnualSheet } from "@/lib/annual-sheet";
import { MarkFiledForm } from "./MarkFiledForm";
import { PartiesTable } from "./PartiesTable";
import { SheetTable } from "./SheetTable";

export interface AnnualFilingInfo {
  /** Al perfil le toca este modelo en este ejercicio según el calendario del motor. */
  applies: "yes" | "maybe" | "no";
  filed: { filedAt: string | null; receipt: string | null } | null;
}

/**
 * Cuerpo de la hoja anual (390, 347, 190 o 180): resultado o resumen, casilla a casilla (390) o fila a fila (347, 190, 180),
 * avisos, criterios del motor, pasos, enlaces a la AEAT, CSV y «marcar como presentado». No presenta nada ante la AEAT.
 */
export function AnnualSheetView({ sheet, filing, today }: { sheet: AnnualSheet; filing: AnnualFilingInfo; today: string }) {
  const model = sheet.model;
  const csvHref = `/api/impuestos/${model}/csv?year=${sheet.year}`;
  return (
    <>
      <Card surface="tint" testId="sheet-result">
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-2 text-tinta-2">
              {sheet.dueDate ? <>Plazo hasta el {formatDate(sheet.dueDate)} (ejercicio {sheet.year})</> : null}
              <Pill tone="warn">{sheet.yearInProgress ? "Ejercicio sin cerrar" : "Estimación"}</Pill>
              {filing.applies !== "no" && <Pill tone={filing.applies === "yes" ? "warn" : "neutral"}>{filing.applies === "yes" ? "Te toca" : "Puede tocarte"}</Pill>}
              {sheet.parameterStatus !== "verified" && <Pill tone="warn">{sheet.parameterStatus === "provisional" ? "Parámetros provisionales" : "Parámetros pendientes de verificación"}</Pill>}
            </p>
            <p className="mt-1 text-sm text-tinta-2" data-testid="sheet-engine">
              Motor fiscal {sheet.engineVersion} · parámetros {sheet.rulesetVersion} · calendario {sheet.calendarVersion}
            </p>
          </div>
          {sheet.result && (
            <div className="sm:text-right">
              <p className="text-sm font-medium text-tinta-2">{sheet.result.label}</p>
              <p className="cifra text-3xl font-[750] text-hacienda-fuerte">{formatMoney(sheet.result.amount)}</p>
            </div>
          )}
        </div>
        {sheet.summary.length > 0 && (
          <dl className="mt-4 grid gap-x-6 gap-y-2 border-t border-linea-suave pt-4 sm:grid-cols-2 lg:grid-cols-4" data-testid="sheet-summary">
            {sheet.summary.map((it) => (
              <div key={it.label}>
                <dt className="text-xs font-medium uppercase tracking-wide text-tinta-2">{it.label}</dt>
                <dd className="cifra-tab font-semibold">{it.value}</dd>
              </div>
            ))}
          </dl>
        )}
        <p className="mt-4">
          <a href={csvHref} className="btn btn-secundario" data-testid="descargar-csv" download>
            Descargar CSV
            <AppIcon name="arrowRight" className="size-4" />
            <span className="sr-only"> de la hoja del modelo {model} del ejercicio {sheet.year}</span>
          </a>
        </p>
      </Card>

      {model === "390" ? (
        <section aria-labelledby="casillas" className="space-y-3">
          <h2 id="casillas" className="text-xl font-[700]">Casilla a casilla</h2>
          <SheetTable model={model} boxes={sheet.boxes} />
        </section>
      ) : (
        <div className="space-y-6">
          {sheet.sections.map((sec) => (
            <PartiesTable key={sec.id} model={model} section={sec} />
          ))}
        </div>
      )}

      {sheet.reconciliation && (
        <Card title={model === "390" ? "Cuadre con tus 303" : `Cuadre con tus ${model === "190" ? "111" : "115"}`} headingLevel={2}>
          <table className="w-full text-left text-[0.95rem]" data-testid="sheet-reconciliation">
            <caption className="sr-only">Importe de cada trimestre y suma de esta hoja</caption>
            <thead>
              <tr className="text-xs font-semibold uppercase tracking-wide text-tinta-2">
                <th scope="col" className="py-2 pr-4">Trimestre</th>
                <th scope="col" className="py-2 pr-4 text-right">Modelo trimestral</th>
                <th scope="col" className="py-2 text-right">Esta hoja</th>
              </tr>
            </thead>
            <tbody>
              {sheet.reconciliation.map((r) => (
                <tr key={r.quarter} className="border-t border-linea-suave">
                  <th scope="row" className="py-2 pr-4 font-medium">{r.quarter}T</th>
                  <td className="cifra-tab py-2 pr-4 text-right">{formatMoney(r.quarterly)}</td>
                  <td className="cifra-tab py-2 text-right">{formatMoney(r.annual)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      {sheet.assumptions.length > 0 && (
        <Card title="Criterios aplicados" headingLevel={2}>
          <ul className="list-disc space-y-1 pl-5 text-tinta-2" data-testid="sheet-assumptions">
            {sheet.assumptions.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
        </Card>
      )}

      {sheet.limitations.length > 0 && (
        <Card title="Lo que esta hoja no cubre" headingLevel={2}>
          <ul className="list-disc space-y-1 pl-5 text-tinta-2" data-testid="sheet-limitations">
            {sheet.limitations.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
        </Card>
      )}

      <Card title="Cómo rellenarlo en la Sede" description="Los pasos son orientativos: guíate por el nombre del campo y por lo que dice la propia Sede, que puede cambiar de un ejercicio a otro.">
        <ol className="list-decimal space-y-2 pl-5 text-tinta-2" data-testid="sheet-steps">
          {sheet.steps.map((st) => (
            <li key={st.text}>{st.text}</li>
          ))}
        </ol>
        {sheet.links.length > 0 && (
          <ul className="mt-4 flex flex-wrap gap-3">
            {sheet.links.map((l) => (
              <li key={l.url}>
                <a href={l.url} target="_blank" rel="noopener noreferrer" className="btn btn-secundario" data-testid="aeat-link">
                  {l.label}
                  <AppIcon name="arrowRight" className="size-4" />
                  <span className="sr-only"> (se abre en una pestaña nueva)</span>
                </a>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title="Dejar constancia" description="Marcar el modelo como presentado solo guarda tu CSV o justificante: no envía nada a Hacienda." surface="muted">
        {filing.filed ? (
          <p className="text-tinta-2" data-testid="anual-presentado">
            <Pill tone="ok">Presentado</Pill> {filing.filed.filedAt ? `el ${formatDate(filing.filed.filedAt.slice(0, 10))}` : ""}
            {filing.filed.receipt ? ` · justificante ${filing.filed.receipt}` : ""}
          </p>
        ) : sheet.yearInProgress ? (
          <p className="text-tinta-2">Podrás marcarlo como presentado a partir del 1 de enero de {sheet.year + 1}, cuando el ejercicio haya terminado.</p>
        ) : filing.applies === "no" ? (
          <p className="text-tinta-2">Con los datos de tu perfil este modelo no te toca en {sheet.year}. Si presentas uno, no hace falta que lo marques aquí.</p>
        ) : (
          <details>
            <summary className="inline-flex min-h-10 cursor-pointer items-center font-semibold text-cuadra underline-offset-2 hover:underline">Ya lo he presentado</summary>
            <MarkFiledForm model={model} year={sheet.year} quarter="ANUAL" today={today} />
          </details>
        )}
      </Card>
    </>
  );
}

export function AnnualYearNav({ model, years, current }: { model: string; years: number[]; current: number }) {
  return (
    <nav aria-label="Ejercicio de la hoja" className="flex flex-wrap items-center gap-2">
      <span className="text-sm font-medium text-tinta-2">Ejercicio:</span>
      {years.map((y) => (
        <AppLink
          key={y}
          href={`/app/impuestos/${model}/?ejercicio=${y}`}
          aria-current={y === current ? "page" : undefined}
          className={`inline-flex min-h-10 items-center rounded-full border px-4 text-sm font-semibold ${y === current ? "border-cuadra bg-cuadra-claro text-cuadra-oscuro" : "border-linea bg-blanco text-tinta hover:border-cuadra"}`}
        >
          {y}
        </AppLink>
      ))}
    </nav>
  );
}

export function AnnualNotApplicable({ text }: { text: string }) {
  return <Alert tone="info" title="No hay hoja para este modelo">{text}</Alert>;
}
