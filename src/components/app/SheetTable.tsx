import { AppLink } from "@/components/app/ui/AppLink";
import type { BoxEntry, SheetBox } from "@/lib/presentation-sheet";
import { MAX_REFS } from "@/server/presentation";
import { CopyButton } from "./CopyButton";
import { Pill, type PillTone } from "./ui/Pill";
import { formatMoney, shortDate } from "./ui/money";

const ENTRY: Record<BoxEntry, { label: string; tone: PillTone }> = {
  escribir: { label: "La escribes tú", tone: "info" },
  auto: { label: "Se calcula sola", tone: "neutral" },
  prerrellena: { label: "Ya viene puesta", tone: "neutral" },
};

function display(b: SheetBox): string {
  if (b.kind === "count") return String(b.value);
  if (b.kind === "percent") return `${b.value.toLocaleString("es-ES")} %`;
  return formatMoney(b.value);
}

/**
 * Tabla casilla a casilla de un modelo: número, concepto (con de dónde sale), importe y botón de copiar.
 * En pantallas estrechas cada casilla se apila en una tarjeta (sin desplazamiento lateral). «Sale de estas N facturas»
 * es un desplegable nativo con las facturas que alimentan la cifra y un enlace para corregir cada una.
 */
export function SheetTable({ model, boxes }: { model: string; boxes: readonly SheetBox[] }) {
  const cell = "px-4 py-3 align-top max-md:block max-md:px-4 max-md:py-1.5 max-md:before:mb-0.5 max-md:before:block max-md:before:text-xs max-md:before:font-medium max-md:before:uppercase max-md:before:tracking-wide max-md:before:text-tinta-3 max-md:before:content-[attr(data-label)]";
  return (
    <div className="overflow-hidden rounded-2xl border border-linea bg-blanco shadow-[0_1px_2px_rgba(20,35,31,0.05)]">
      <table className="w-full border-collapse text-left text-[0.95rem]" data-testid="sheet-table">
        <caption className="sr-only">Casillas del modelo {model}</caption>
        <thead className="max-md:sr-only">
          <tr className="bg-papel text-xs font-semibold uppercase tracking-wide text-tinta-2">
            <th scope="col" className="px-4 py-3">Casilla</th>
            <th scope="col" className="px-4 py-3">Concepto</th>
            <th scope="col" className="px-4 py-3 text-right">Importe</th>
            <th scope="col" className="px-4 py-3">Copiar</th>
          </tr>
        </thead>
        <tbody>
          {boxes.map((b) => (
            <tr key={b.id ?? b.casilla} id={`casilla-${b.id ?? b.casilla}`} data-testid={`casilla-${b.id ?? b.casilla}`} className="border-t border-linea-suave max-md:block max-md:py-3">
              <th scope="row" data-label="Casilla" className={`${cell} w-24 font-[750] text-cuadra-oscuro`}>
                <span className="cifra text-lg">{b.casilla}</span>
                {b.verified === false && <span className="mt-1 block text-xs font-medium text-tinta-3">Sin contrastar</span>}
              </th>
              <td data-label="Concepto" className={`${cell} min-w-0`}>
                <p className="font-medium">{b.concept}</p>
                <p className="mt-1 flex flex-wrap items-center gap-2">
                  <Pill tone={ENTRY[b.entry].tone}>{ENTRY[b.entry].label}</Pill>
                  {b.formula && <span className="text-sm text-tinta-3">{b.formula}</span>}
                </p>
                {b.hint && <p className="mt-1 text-sm text-tinta-2">{b.hint}</p>}
                {b.invoiceCount > 0 && (
                  <details className="mt-2 rounded-lg border border-linea-suave bg-papel/60 px-3 py-2">
                    <summary className="cursor-pointer text-sm font-semibold text-cuadra-oscuro">
                      Sale de {b.invoiceCount === 1 ? "esta factura" : `estas ${b.invoiceCount} facturas`}
                      <span className="sr-only"> (casilla {b.casilla})</span>
                    </summary>
                    <ul className="mt-2 divide-y divide-linea-suave" data-testid={`facturas-${b.id ?? b.casilla}`}>
                      {b.invoices.map((i) => (
                        <li key={i.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-1.5 text-sm">
                          <span className="min-w-0">
                            <span className="text-tinta-3">{shortDate(i.date)}</span> ·{" "}
                            <AppLink href={i.href ?? `/app/facturas/${i.id}/`} className="font-medium underline underline-offset-2 hover:text-cuadra-oscuro">
                              {i.who}{i.number ? ` (Nº ${i.number})` : ""}
                            </AppLink>
                            {i.note && <span className="text-tinta-3"> · {i.note}</span>}
                          </span>
                          <span className="cifra-tab whitespace-nowrap font-medium">
                            {formatMoney(i.amountCents / 100)}
                            {i.fullAmountCents !== null && i.fullAmountCents !== i.amountCents && <span className="block text-xs font-normal text-tinta-3">de {formatMoney(i.fullAmountCents / 100)}</span>}
                          </span>
                        </li>
                      ))}
                    </ul>
                    {b.invoiceCount > MAX_REFS && <p className="mt-1 text-xs text-tinta-3">Se muestran las primeras {MAX_REFS} de {b.invoiceCount}.</p>}
                    <p className="mt-1 text-xs text-tinta-3">La casilla suma los importes de estas facturas (en gastos de uso mixto, solo la parte deducible) según el motor fiscal.</p>
                  </details>
                )}
              </td>
              <td data-label="Importe" className={`${cell} text-right max-md:text-left`}>
                <span className="cifra whitespace-nowrap text-lg font-[750]" data-testid={`valor-${b.id ?? b.casilla}`}>{display(b)}</span>
              </td>
              <td data-label="Copiar" className={cell}>
                <CopyButton text={b.copy} label={`casilla ${b.casilla}`} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
