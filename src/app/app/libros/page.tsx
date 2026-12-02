import type { Metadata } from "next";
import { LedgerRows, QuarterTotals } from "@/components/app/LedgerTables";
import { madridIso } from "@/lib/madrid-date";
import { AccountWarnings } from "@/components/app/AccountWarnings";
import { Alert, AppIcon, Card, EmptyState, FilterBar, LIBROS_TABS, PageHeader, PremiumSelect, RouteTabs, formatCents } from "@/components/app/ui";
import { AppLink } from "@/components/app/ui/AppLink";
import { UpgradeNotice } from "@/components/app/UpgradeNotice";
import { createSessionClient } from "@/lib/supabase/server";
import { FEATURE_NAME, featureAccess } from "@/server/billing/features";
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
  const access = await featureAccess(supabase, data.user!.id, "libros");
  if (!access.allowed) {
    return (
      <div className="space-y-6">
        <PageHeader title="Libros e informes" description="Tus libros registro de ingresos y de gastos." />
        <div className="max-w-2xl">
          <UpgradeNotice name={FEATURE_NAME.libros} plan={access.requiredPlan} />
        </div>
      </div>
    );
  }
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
    <div className="space-y-6">
      <PageHeader
        title="Libros e informes"
        description="Tus libros registro de ingresos y de gastos, con las columnas y la nomenclatura de la Agencia Tributaria. Solo aparecen las facturas confirmadas."
      />
      <RouteTabs label="Libros e informes" items={LIBROS_TABS} current="libros" />

      {parsed === null ? <Alert tone="error">El ejercicio o el trimestre indicados no son válidos; mostramos el ejercicio en curso.</Alert> : null}
      {view === null ? (
        <Alert tone="error" title="Este ejercicio tiene demasiadas facturas">
          El ejercicio {year} tiene demasiadas facturas para mostrarlo completo y no enseñamos un libro recortado. Escríbenos y te lo preparamos.
        </Alert>
      ) : null}

      <AccountWarnings warnings={view ? [unrecognisedVatWarning(view.invoices), ...view.warnings].filter((w): w is string => w !== null) : []} />

      {view && view.skipped > 0 ? (
        <Alert tone="error" title={`${view.skipped === 1 ? "Hay 1 factura" : `Hay ${view.skipped} facturas`} que no aparece${view.skipped === 1 ? "" : "n"} en los libros`}>
          Tiene{view.skipped === 1 ? "" : "n"} importes o fechas fuera de rango y no entra{view.skipped === 1 ? "" : "n"} en estos libros ni en sus totales. Revísa{view.skipped === 1 ? "la" : "las"} en <AppLink className="underline" href="/app/facturas/">Ingresos y gastos</AppLink>: hasta entonces no se puede descargar el CSV.
        </Alert>
      ) : null}

      <FilterBar action="/app/libros/" label="Elegir periodo" submitLabel="Ver libros">
        <PremiumSelect name="year" label="Ejercicio" compact submitOnChange defaultValue={String(year)} className="lg:w-40" options={years.map((y) => ({ value: String(y), label: String(y) }))} />
        <PremiumSelect
          name="quarter"
          label="Periodo"
          compact
          submitOnChange
          defaultValue={quarter ? String(quarter) : "all"}
          className="lg:w-64"
          options={[
            { value: "all", label: "Todo el ejercicio" },
            { value: "1", label: "1.er trimestre (ene-mar)" },
            { value: "2", label: "2.º trimestre (abr-jun)" },
            { value: "3", label: "3.er trimestre (jul-sep)" },
            { value: "4", label: "4.º trimestre (oct-dic)" },
          ]}
        />
      </FilterBar>

      {books.map((b) => (
        <section key={b.kind} aria-labelledby={b.id} className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 id={b.id} className="text-xl font-[700]">{b.title}</h2>
              <p className="text-tinta-2">{b.sub} · {scope}</p>
            </div>
            <a href={`/api/libros/${b.kind}?${qs}`} download className="btn btn-secundario">
              <AppIcon name="download" className="size-4" />
              Descargar CSV<span className="sr-only"> del libro de {b.kind}, {scope}</span>
            </a>
          </div>
          {b.kind === "gastos" && view && (view.amortization.linkedInvoiceIds.size > 0 || view.amortization.yearCents > 0) ? (
            <Alert tone="info" title="Amortización de bienes">
              Las facturas de tus bienes amortizables figuran con gasto deducible 0,00 (su IVA sí se deduce): se deducen por amortización. La amortización deducible del {scope} es{" "}
              <strong>{formatCents(quarter ? view.amortization.quarterCents[quarter - 1] : view.amortization.yearCents)}</strong>
               y se suma al gasto del modelo 130 y de la renta; no figura como asiento. Detalle en <AppLink className="underline" href="/app/informes/amortizaciones/">Amortizaciones</AppLink>.
            </Alert>
          ) : null}
          {b.book.year.count === 0 ? (
            <div className="rounded-2xl border border-linea bg-blanco">
              <EmptyState icon="book" title="Este libro está vacío" action={<AppLink className="btn btn-primario" href="/app/facturas/?nueva=1#nueva-factura">Añadir factura</AppLink>}>
                {b.empty} Cuando añadas y confirmes facturas en Ingresos y gastos, aparecerán aquí.
              </EmptyState>
            </div>
          ) : (
            <>
              <QuarterTotals kind={b.kind} book={b.book} year={year} selected={quarter} />
              {b.book.rows.length === 0 ? (
                <p className="text-tinta-2">No hay asientos en el {scope}. Prueba con otro trimestre o con todo el ejercicio.</p>
              ) : (
                <LedgerRows kind={b.kind} book={b.book} invoices={invoices} caption={`Asientos del libro registro de ${b.kind}, ${scope}`} amortized={view?.amortization.linkedInvoiceIds} />
              )}
            </>
          )}
        </section>
      ))}

      <Card id="sobre-formato" title="Sobre el formato y sus límites" surface="muted" headingLevel={2}>
        <ul className="list-disc space-y-2 pl-5 text-[0.95rem] text-tinta-2">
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
      </Card>
    </div>
  );
}
