import type { LedgerBook, LedgerQuarter, LedgerTotals } from "@cuadra/tax-engine";
import { deductibilityLabel, invoiceType, periodOf, type LedgerInvoice, type LedgerKind } from "@/lib/ledger-csv";
import { formatEur } from "@/lib/format";

/** Mostramos como mucho estas líneas en pantalla; el CSV lleva todas. */
export const MAX_ROWS_ON_SCREEN = 500;

const eur = (cents: number) => formatEur(cents / 100);
const dmy = (iso: string) => iso.split("-").reverse().join("/");
const QUARTER_LABEL: Record<LedgerQuarter, string> = { 1: "1T (ene-mar)", 2: "2T (abr-jun)", 3: "3T (jul-sep)", 4: "4T (oct-dic)" };

const th = "p-3 font-medium";
const thR = "p-3 text-right font-medium";
const td = "p-3";
const tdR = "cifra p-3 text-right whitespace-nowrap";

/** Región desplazable y enfocable: en móvil la tabla ancha se recorre con el teclado y el dedo. */
function Scroll({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div role="region" aria-label={label} tabIndex={0} className="mt-3 overflow-x-auto rounded-lg border border-linea bg-blanco focus-visible:outline-2 focus-visible:outline-offset-2">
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
        <caption className="p-3 text-left text-sm text-tinta-2">Totales por trimestre del libro registro de {kind} de {year}</caption>
        <thead className="border-y border-linea text-sm text-tinta-2">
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
            <tr key={r.key} className={`border-b border-linea-suave last:border-0 ${r.bold ? "font-semibold" : ""} ${r.current ? "bg-cuadra-claro/40" : ""}`}>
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
export function LedgerRows({ kind, book, invoices, caption }: { kind: LedgerKind; book: LedgerBook; invoices: readonly LedgerInvoice[]; caption: string }) {
  const gastos = kind === "gastos";
  const byId = new Map(invoices.map((i) => [i.id, i]));
  const shown = book.rows.slice(0, MAX_ROWS_ON_SCREEN);
  const sel = book.selection;
  return (
    <>
      <Scroll label={`Asientos del libro de ${kind}, desplazable`}>
        <table className={`w-full text-left text-[0.95rem] ${gastos ? "min-w-[64rem]" : "min-w-[56rem]"}`}>
          <caption className="p-3 text-left text-sm text-tinta-2">{caption}</caption>
          <thead className="border-y border-linea text-sm text-tinta-2">
            <tr>
              <th scope="col" className={th}>Periodo</th>
              <th scope="col" className={th}>Tipo</th>
              <th scope="col" className={th}>Fecha expedición</th>
              <th scope="col" className={th}>Nº factura</th>
              <th scope="col" className={th}>{gastos ? "NIF expedidor" : "NIF destinatario"}</th>
              <th scope="col" className={th}>{gastos ? "Nombre expedidor" : "Nombre destinatario"}</th>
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
                <tr key={r.id} className="border-b border-linea-suave">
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
                  {gastos ? <td className={td}>{deductibilityLabel(i.deductibility)}</td> : null}
                  <td className={tdR}>{eur(r.totalCents)}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot className="border-t border-linea font-semibold">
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
        <p className="mt-2 text-sm text-tinta-2">
          Se muestran las {MAX_ROWS_ON_SCREEN} primeras de {book.rows.length} facturas; el CSV incluye todas.
        </p>
      ) : null}
    </>
  );
}
