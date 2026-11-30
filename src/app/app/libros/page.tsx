import type { Metadata } from "next";
import { LedgerRows, QuarterTotals } from "@/components/app/LedgerTables";
import { madridIso } from "@/lib/madrid-date";
import { AccountWarnings } from "@/components/app/AccountWarnings";
import { createSessionClient } from "@/lib/supabase/server";
import { unrecognisedVatWarning } from "@/lib/vat-rates";
import { LedgerTooLargeError, loadLedger, parseLedgerQuery, type LedgerView } from "@/server/ledger";

export const metadata: Metadata = { title: "Libros fiscales", robots: { index: false, follow: false } };

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const currentYear = Number(madridIso().slice(0, 4));
  const parsed = parseLedgerQuery(first(sp.year), first(sp.quarter), currentYear);
  const { year, quarter } = parsed ?? { year: currentYear, quarter: null };

  const supabase = (await createSessionClient())!;
  const { data } = await supabase.auth.getUser();
  let view: LedgerView | null = null;
  try {
    view = await loadLedger(supabase, data.user!.id, year, quarter);
  } catch (e) {
    if (!(e instanceof LedgerTooLargeError)) throw e;
  }

  const invoices = view?.invoices ?? [];
  const books = view
    ? ([
        { kind: "ingresos", id: "ingresos", title: "Libro registro de ingresos", sub: "Facturas expedidas y ventas e ingresos", book: view.ledger.issued, empty: "No hay facturas emitidas confirmadas en este periodo." },
        { kind: "gastos", id: "gastos", title: "Libro registro de gastos", sub: "Facturas recibidas y compras y gastos", book: view.ledger.received, empty: "No hay facturas recibidas confirmadas en este periodo." },
      ] as const)
    : [];
  const years = Array.from({ length: 6 }, (_, k) => currentYear - k);
  if (!years.includes(year)) years.push(year);
  years.sort((a, b) => b - a);
  const qs = `year=${year}${quarter ? `&quarter=${quarter}` : ""}`;
  const scope = quarter ? `${quarter}.º trimestre de ${year}` : `ejercicio ${year}`;

  return (
    <div>
      <h1 className="text-3xl font-[750]">Libros fiscales</h1>
      <p className="mt-1 max-w-3xl text-tinta-2">
        Libro registro de ingresos (facturas expedidas) y libro registro de gastos (facturas recibidas) que lleva un autónomo en estimación directa,
        con las columnas y la nomenclatura del diseño de registro de la Agencia Tributaria. Solo aparecen las facturas confirmadas.
      </p>
      {parsed === null ? (
        <p role="alert" className="mt-4 rounded-md border border-aviso bg-aviso-claro p-3 text-aviso">El ejercicio o el trimestre indicados no son válidos; se muestra el ejercicio en curso.</p>
      ) : null}

      {view === null ? (
        <p role="alert" className="mt-4 rounded-md border border-aviso bg-aviso-claro p-3 text-aviso">
          El ejercicio {year} tiene demasiadas facturas para mostrarlo completo. No enseñamos un libro recortado: contacta con soporte para obtenerlo.
        </p>
      ) : null}

      <AccountWarnings warnings={view ? [unrecognisedVatWarning(view.invoices)].filter((w): w is string => w !== null) : []} />

      {view && view.skipped > 0 ? (
        <p role="alert" className="mt-4 rounded-md border border-aviso bg-aviso-claro p-3 text-aviso">
          {view.skipped === 1 ? "Hay 1 factura" : `Hay ${view.skipped} facturas`} con importes o fechas fuera de rango que no aparece{view.skipped === 1 ? "" : "n"} en estos libros ni en sus totales. Revísa{view.skipped === 1 ? "la" : "las"} en «Ingresos y gastos»; el CSV no se puede descargar hasta entonces.
        </p>
      ) : null}

      <form method="get" action="/app/libros/" className="mt-6 flex flex-wrap items-end gap-4" aria-label="Elegir periodo">
        <div>
          <label htmlFor="year" className="block text-sm font-medium">Ejercicio</label>
          <select id="year" name="year" defaultValue={String(year)} className="campo mt-1">
            {years.map((y) => (
              <option key={y} value={y}>{y}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="quarter" className="block text-sm font-medium">Trimestre</label>
          <select id="quarter" name="quarter" defaultValue={quarter ? String(quarter) : "all"} className="campo mt-1">
            <option value="all">Todo el ejercicio</option>
            <option value="1">1.º trimestre (ene-mar)</option>
            <option value="2">2.º trimestre (abr-jun)</option>
            <option value="3">3.º trimestre (jul-sep)</option>
            <option value="4">4.º trimestre (oct-dic)</option>
          </select>
        </div>
        <button className="btn btn-primario">Ver libros</button>
      </form>

      {books.map((b) => (
        <section key={b.kind} className="mt-10" aria-labelledby={b.id}>
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <div>
              <h2 id={b.id} className="text-xl font-semibold">{b.title}</h2>
              <p className="text-sm text-tinta-2">{b.sub} · {scope}</p>
            </div>
            <a
              href={`/api/libros/${b.kind}?${qs}`}
              download
              className="btn btn-secundario"
            >
              Descargar CSV<span className="sr-only"> del libro de {b.kind}, {scope}</span>
            </a>
          </div>
          {b.book.year.count === 0 ? (
            <p className="mt-3 text-tinta-2">
              {b.empty} Añade y confirma facturas en <a className="underline" href="/app/facturas/">Ingresos y gastos</a> y aparecerán aquí.
            </p>
          ) : (
            <>
              <QuarterTotals kind={b.kind} book={b.book} year={year} selected={quarter} />
              {b.book.rows.length === 0 ? (
                <p className="mt-3 text-tinta-2">No hay asientos en el {scope}. Prueba con otro trimestre o con todo el ejercicio.</p>
              ) : (
                <LedgerRows kind={b.kind} book={b.book} invoices={invoices} caption={`Asientos del libro registro de ${b.kind}, ${scope}`} />
              )}
            </>
          )}
        </section>
      ))}

      <aside className="mt-10 max-w-3xl rounded-lg border border-linea bg-blanco p-5 text-sm text-tinta-2" aria-labelledby="sobre-formato">
        <h2 id="sobre-formato" className="text-base font-semibold text-tinta">Sobre el formato</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>
            Nombres de columna y periodos (1T-4T) según la Orden HAC/773/2019 y el documento de la Agencia Tributaria{" "}
            <a className="underline" href="https://sede.agenciatributaria.gob.es/static_files/Sede/Tema/IVA/Fact_registro/Libros_registro/Formato_Electronico_Comun_Libros_Registro_IVA_IRPF.pdf" rel="noopener noreferrer" target="_blank">
              «Formatos de los Libros Registro de IVA e IRPF»
              <span className="sr-only"> (se abre en una pestaña nueva)</span>
            </a>{" "}
            (especificaciones 2025-2026, versión de 18/02/2026).
          </li>
          <li>
            El CSV (UTF-8, separador «;», coma decimal) sirve para revisar, guardar o entregar a tu asesor. No es el fichero de importación de la Agencia Tributaria,
            que exige un XLSX con todas las columnas del diseño (actividad, clave de operación, calificación…), que aún no recogemos.
          </li>
          <li>
            Cada factura es una sola línea con el tipo de IVA registrado; las facturas con varios tipos de IVA, el criterio de caja y las rectificativas con detalle propio
            no se desglosan todavía. El «tipo de factura» (F1, F2, R4) se deduce de si hay NIF de la contraparte y de si es rectificativa: revísalo antes de presentarlo.
          </li>
          {view ? <li>Cifras calculadas por el motor fiscal, versión {view.ledger.engineVersion}; esas cifras alimentan tus modelos 130 y 303 en «Impuestos»; el 303 solo recoge los tipos de IVA reconocidos (21, 10 y 4 %) y las facturas con otro tipo, que aquí sí figuran, quedan fuera de él (se avisa arriba).</li> : null}
          <li>Los gastos pendientes de revisar o no deducibles figuran con gasto deducible 0,00 hasta que se clasifiquen.</li>
          <li>Es una ayuda para llevar tus libros, no sustituye el criterio de un asesor ni se presenta nada ante Hacienda desde aquí.</li>
        </ul>
      </aside>
    </div>
  );
}
