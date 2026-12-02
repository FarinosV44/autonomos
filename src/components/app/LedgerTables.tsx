import type { LedgerBook, LedgerQuarter, LedgerTotals } from "@cuadra/tax-engine";
import { AMORTIZED_LABEL, deductibilityLabel, invoiceType, periodOf, type LedgerInvoice, type LedgerKind } from "@/lib/ledger-csv";
import { formatMoney } from "./ui/money";

/** Mostramos como mucho estas líneas en pantalla; el CSV lleva todas. */
export const MAX_ROWS_ON_SCREEN = 500;

const eur = (cents: number) => formatMoney(cents / 100);
const dmy = (iso: string) => iso.split("-").reverse().join("/");
const QUARTER_LABEL: Record<LedgerQuarter, string> = { 1: "1T (ene-mar)", 2: "2T (abr-jun)", 3: "3T (jul-sep)", 4: "4T (oct-dic)" };

const th = "sticky top-0 z-10 bg-papel px-3 py-3 text-xs font-semibold uppercase tracking-wide text-tinta-2 shadow-[0_1px_0_var(--color-linea)]";
const thR = `${th} text-right`;
const td = "px-3 py-2.5 align-top";
const tdR = "cifra-tab px-3 py-2.5 text-right whitespace-nowrap";

/** Región desplazable y enfocable: en móvil la tabla ancha se recorre con el teclado y el dedo. */
function Scroll({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div role="region" aria-label={label} tabIndex={0} className="max-h-[min(70vh,44rem)] overflow-auto rounded-2xl border border-linea bg-blanco shadow-[0_1px_2px_rgba(20,35,31,0.05)]">
      {children}
    </div>
  );
}

/** Totales por trimestre (calculados por el motor fiscal, no en la pantalla). */
export function QuarterTotals({ kind, book, year, selected }: { kind: LedgerKind; book: LedgerBook; year: number; selected: LedgerQuarter | null }) {
  const gastos = kind === "gastos";
  const rows: { key: string; label: string; t: LedgerTotals; bold?: boolean; current?: boolean }[] = [
    ...([1, 2, 3, 4] as LedgerQuarter[]).map((q) => ({ key: String(q), label: QUARTER_LABEL[q], t: book.quarters[q], current: selected === q })),
    { key: "year", label: `Ejercicio ${year}`, t: book.year, bold: true, current: selected === null },
  ];
  return (
    <Scroll label={`Totales por trimestre del libro de ${kind}, desplazable`}>
      <table className="w-full min-w-[34rem] text-left text-[0.95rem]">
        <caption className="px-4 py-3 text-left text-sm text-tinta-2">Totales por trimestre del libro registro de {kind} de {year}</caption>
        <thead>
          <tr>
            <th scope="col" className={th}>Periodo</th>
            <th scope="col" className={thR}>Facturas</th>
            <th scope="col" className={thR}>Base imponible</th>
            <th scope="col" className={thR}>{gastos ? "IVA soportado" : "IVA repercutido"}</th>
            {gastos ? <th scope="col" className={thR}>IVA deducible</th> : <th scope="col" className={thR}>Retención IRPF</th>}
            {gastos ? <th scope="col" className={thR}>Gasto deducible</th> : null}
            <th scope="col" className={thR}>Total</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className={`border-b border-linea-suave last:border-0 ${r.bold ? "font-semibold" : ""} ${r.current ? "bg-cuadra-claro/50" : ""}`}>
              <th scope="row" className={`${td} text-left font-medium`}>{r.label}{r.current ? <span className="sr-only"> (seleccionado)</span> : null}</th>
              <td className={tdR}>{r.t.count}</td>
              <td className={tdR}>{eur(r.t.baseCents)}</td>
              <td className={tdR}>{eur(r.t.vatCents)}</td>
              {gastos ? <td className={tdR}>{eur(r.t.deductibleVatCents)}</td> : <td className={tdR}>{eur(r.t.withholdingCents)}</td>}
              {gastos ? <td className={tdR}>{eur(r.t.deductibleBaseCents)}</td> : null}
              <td className={tdR}>{eur(r.t.totalCents)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Scroll>
  );
}

/** Asientos del libro, en el orden oficial de columnas (ver src/lib/ledger-csv.ts). */
export function LedgerRows({ kind, book, invoices, caption, amortized = new Set<string>() }: { kind: LedgerKind; book: LedgerBook; invoices: readonly LedgerInvoice[]; caption: string; amortized?: ReadonlySet<string> }) {
  const gastos = kind === "gastos";
  const byId = new Map(invoices.map((i) => [i.id, i]));
  const shown = book.rows.slice(0, MAX_ROWS_ON_SCREEN);
  const sel = book.selection;
  return (
    <>
      <Scroll label={`Asientos del libro de ${kind}, desplazable`}>
        <table className={`w-full text-left text-[0.95rem] ${gastos ? "min-w-[64rem]" : "min-w-[56rem]"}`}>
          <caption className="px-4 py-3 text-left text-sm text-tinta-2">{caption}</caption>
          <thead>
            <tr>
              <th scope="col" className={th}>Periodo</th>
              <th scope="col" className={th}>Tipo</th>
              <th scope="col" className={th}>Fecha expedición</th>
              <th scope="col" className={th}>Nº factura</th>
              <th scope="col" className={th}>{gastos ? "NIF expedidor" : "NIF destinatario"}</th>
              <th scope="col" className={`${th} min-w-[13rem]`}>{gastos ? "Nombre expedidor" : "Nombre destinatario"}</th>
              <th scope="col" className={thR}>Base imponible</th>
              <th scope="col" className={thR}>Tipo IVA</th>
              <th scope="col" className={thR}>{gastos ? "Cuota IVA soportado" : "Cuota IVA repercutida"}</th>
              {gastos ? <th scope="col" className={thR}>Cuota deducible</th> : <th scope="col" className={thR}>Retención IRPF</th>}
              {gastos ? <th scope="col" className={th}>Deducibilidad</th> : null}
              <th scope="col" className={thR}>Total factura</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => {
              const i = byId.get(r.id);
              if (!i) return null;
              return (
                <tr key={r.id} className="border-b border-linea-suave hover:bg-cuadra-claro/30">
                  <td className={`${td} whitespace-nowrap`}>{periodOf(r)}</td>
                  <td className={td}>{invoiceType(i)}</td>
                  <td className={`cifra ${td} whitespace-nowrap`}>{dmy(i.issue_date)}</td>
                  <th scope="row" className={`${td} text-left font-normal`}>{[i.series, i.number].filter(Boolean).join("-") || "—"}</th>
                  <td className={`${td} whitespace-nowrap`}>{i.counterparty_tax_id || "—"}</td>
                  <td className={td}>{i.counterparty_name || "—"}</td>
                  <td className={tdR}>{eur(r.baseCents)}</td>
                  <td className={tdR}>{i.vat_rate.toLocaleString("es-ES", { minimumFractionDigits: 2 })} %</td>
                  <td className={tdR}>{eur(r.vatCents)}</td>
                  {gastos ? <td className={tdR}>{eur(r.deductibleVatCents)}</td> : <td className={tdR}>{eur(r.withholdingCents)}</td>}
                  {gastos ? <td className={td}>{amortized.has(i.id) ? AMORTIZED_LABEL : deductibilityLabel(i.deductibility)}</td> : null}
                  <td className={tdR}>{eur(r.totalCents)}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot className="sticky bottom-0 bg-papel font-semibold shadow-[0_-1px_0_var(--color-linea)]">
            <tr>
              <th scope="row" colSpan={6} className={`${td} text-left`}>Total de la selección ({sel.count} {sel.count === 1 ? "factura" : "facturas"})</th>
              <td className={tdR}>{eur(sel.baseCents)}</td>
              <td className={tdR}></td>
              <td className={tdR}>{eur(sel.vatCents)}</td>
              {gastos ? <td className={tdR}>{eur(sel.deductibleVatCents)}</td> : <td className={tdR}>{eur(sel.withholdingCents)}</td>}
              {gastos ? <td className={td}></td> : null}
              <td className={tdR}>{eur(sel.totalCents)}</td>
            </tr>
          </tfoot>
        </table>
      </Scroll>
      {book.rows.length > MAX_ROWS_ON_SCREEN ? (
        <p className="text-sm text-tinta-2">
          Se muestran las {MAX_ROWS_ON_SCREEN} primeras de {book.rows.length} facturas; el CSV incluye todas.
        </p>
      ) : null}
    </>
  );
}
