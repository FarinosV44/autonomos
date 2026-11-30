import type { CalculationResult } from "@cuadra/tax-engine";
import { formatValue } from "@/lib/format";

/** "¿De dónde sale esta cifra?": desglose paso a paso, fuentes e hipótesis. */
export function ResultDetails({ result }: { result: CalculationResult<unknown> }) {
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
            {result.breakdown.map((s, i) => (
              <tr key={`${s.ruleId}-${i}`} className="border-t border-linea-suave first:border-t-0 align-top">
                <th scope="row" className="py-1.5 pr-3 text-left font-normal text-tinta-2">
                  {s.label}
                  {s.detail && <span className="block text-sm text-tinta-3">{s.detail}</span>}
                </th>
                <td className="cifra whitespace-nowrap py-1.5 text-right">
                  {s.unit === "texto" ? s.value : s.unit === "%" ? `${s.value} %` : formatValue(s.value as number)}
                  {s.unit === "EUR/mes" && <span className="text-sm text-tinta-3"> /mes</span>}
                </td>
              </tr>
            ))}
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
