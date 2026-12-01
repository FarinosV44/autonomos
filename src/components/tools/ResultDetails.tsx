import { Fragment } from "react";
import type { CalculationResult, StepExplanation, TraceStep } from "@cuadra/tax-engine";
import { formatValue } from "@/lib/format";
import { formatMoney } from "@/components/app/ui/money";

/** `grouped`: importes con separador de miles también en cuatro cifras (área privada). */
const stepValue = (s: Pick<TraceStep, "value" | "unit">, grouped = false) => (s.unit === "texto" ? s.value : s.unit === "%" ? `${s.value} %` : grouped ? formatMoney(s.value as number) : formatValue(s.value as number));

/**
 * «¿Por qué esta cifra?»: qué es, fórmula, cifras de las que depende y precepto que la ampara.
 * Desplegable nativo (details/summary): accesible con teclado y lector de pantalla, sin scripts.
 * El texto sale del motor (`explainStep`), redactado una vez y versionado con él.
 */
export function WhyFigure({ explanation, className = "", grouped = false }: { explanation: StepExplanation; className?: string; grouped?: boolean }) {
  return (
    <details className={`why-figure text-sm ${className}`}>
      <summary className="cursor-pointer text-cuadra-oscuro underline underline-offset-2">
        ¿Por qué esta cifra?<span className="sr-only">: {explanation.label}</span>
      </summary>
      <div className="mt-2 space-y-2 rounded-md bg-linea-suave/60 p-3 text-tinta-2">
        <p>{explanation.what}</p>
        <p>
          <span className="font-medium text-tinta">Cómo se obtiene: </span>
          {explanation.formula}
        </p>
        {explanation.inputs.length > 0 && (
          <div>
            <p className="font-medium text-tinta">Cifras de las que depende</p>
            <ul className="mt-1 space-y-0.5">
              {explanation.inputs.map((s) => (
                <li key={s.ruleId} className="flex justify-between gap-3">
                  <span>{s.label}</span>
                  <span className="cifra whitespace-nowrap text-tinta">{stepValue(s, grouped)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        <div>
          <p className="font-medium text-tinta">Fuente legal</p>
          <ul className="mt-1 space-y-1">
            {explanation.sources.map((s) => (
              <li key={s.id}>
                <a className="underline underline-offset-2 hover:text-cuadra" href={s.url} target="_blank" rel="noopener noreferrer">
                  {s.title}
                </a>
                {s.reference && <span className="block text-tinta-3">{s.reference}</span>}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </details>
  );
}

/**
 * "¿De dónde sale esta cifra?": desglose paso a paso, fuentes e hipótesis.
 * Con `explanations` (una por paso, de `explainResult`) cada cifra lleva su desplegable «¿Por qué esta cifra?».
 */
export function ResultDetails({ result, explanations, grouped = false }: { result: CalculationResult<unknown>; explanations?: Array<StepExplanation | null>; grouped?: boolean }) {
  return (
    <div className="divide-y divide-linea-suave text-[0.95rem]">
      {result.warnings.length > 0 && (
        <div className="bg-hacienda-claro/60 p-4 sm:px-6">
          <p className="font-semibold text-hacienda-fuerte">Ten en cuenta</p>
          <ul className="mt-1 list-disc space-y-1 pl-5 text-tinta-2">
            {result.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </div>
      )}
      <details className="group p-4 sm:px-6" open>
        <summary className="cursor-pointer list-none font-semibold marker:hidden">
          <span className="inline-flex items-center gap-2">
            <span aria-hidden className="transition-transform group-open:rotate-90">›</span>
            De dónde sale cada cifra
          </span>
        </summary>
        <table className="mt-3 w-full border-collapse">
          <caption className="sr-only">Desglose del cálculo</caption>
          <tbody>
            {result.breakdown.map((s, i) => {
              const why = explanations?.[i];
              return (
                <Fragment key={`${s.ruleId}-${i}`}>
                  <tr className="border-t border-linea-suave align-top first:border-t-0">
                    <th scope="row" className="py-1.5 pr-3 text-left font-normal text-tinta-2">
                      {s.label}
                      {s.detail && <span className="block text-sm text-tinta-3">{s.detail}</span>}
                    </th>
                    <td className="cifra whitespace-nowrap py-1.5 text-right">
                      {stepValue(s, grouped)}
                      {s.unit === "EUR/mes" && <span className="text-sm text-tinta-3"> /mes</span>}
                    </td>
                  </tr>
                  {why && (
                    <tr>
                      <td colSpan={2} className="pb-2">
                        <WhyFigure explanation={why} grouped={grouped} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </details>
      <details className="group p-4 sm:px-6">
        <summary className="cursor-pointer list-none font-semibold">
          <span className="inline-flex items-center gap-2">
            <span aria-hidden className="transition-transform group-open:rotate-90">›</span>
            Hipótesis, límites y fuentes
          </span>
        </summary>
        <div className="mt-3 space-y-3 text-tinta-2">
          {result.assumptions.length > 0 && (
            <div>
              <p className="font-medium text-tinta">Hipótesis</p>
              <ul className="mt-1 list-disc space-y-1 pl-5">
                {result.assumptions.map((a) => (
                  <li key={a}>{a}</li>
                ))}
              </ul>
            </div>
          )}
          {result.limitations.length > 0 && (
            <div>
              <p className="font-medium text-tinta">Qué no incluye</p>
              <ul className="mt-1 list-disc space-y-1 pl-5">
                {result.limitations.map((a) => (
                  <li key={a}>{a}</li>
                ))}
              </ul>
            </div>
          )}
          <div>
            <p className="font-medium text-tinta">Fuentes oficiales</p>
            <ul className="mt-1 space-y-1">
              {result.sources.map((s) => (
                <li key={s.id}>
                  <a className="underline underline-offset-2 hover:text-cuadra" href={s.url} target="_blank" rel="noopener noreferrer">
                    {s.title}
                  </a>
                </li>
              ))}
            </ul>
          </div>
          <p className="text-sm text-tinta-3">
            Motor fiscal {result.engineVersion} · reglas {result.rulesetVersion} · cálculo <code>{result.calculationId}</code>
            {result.reviewStatus === "pending_professional_review" && " · criterio pendiente de revisión profesional"}
          </p>
        </div>
      </details>
    </div>
  );
}
