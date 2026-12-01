import type { Metadata } from "next";
import { AccountWarnings } from "@/components/app/AccountWarnings";
import { InvoiceForm } from "@/components/app/InvoiceForm";
import { DataTable, EmptyState, FilterBar, MOVIMIENTOS_TABS, PageHeader, Pill, PremiumSelect, RouteTabs, SearchField, formatMoney, shortDate, AppIcon, type Column, type FilterChip, type PillTone } from "@/components/app/ui";
import { AppLink } from "@/components/app/ui/AppLink";
import { FILTROS, TIPOS, filterInvoices, parseChoice, type Filtro, type Tipo } from "@/lib/invoice-filter";
import { createSessionClient } from "@/lib/supabase/server";
import { loadAccount, type InvoiceRow } from "@/server/account";

export const metadata: Metadata = { title: "Ingresos y gastos", robots: { index: false, follow: false } };

const DEDUCT: Record<string, { label: string; tone: PillTone }> = {
  pending_review: { label: "Por revisar", tone: "warn" },
  deductible: { label: "Deducible", tone: "ok" },
  partial: { label: "Deducible en parte", tone: "ok" },
  not_deductible: { label: "No deducible", tone: "neutral" },
  not_applicable: { label: "Ingreso", tone: "info" },
};

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const SHOWN = 200;

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const filtro = parseChoice(first(sp.filtro), Object.keys(FILTROS) as Filtro[]);
  const tipo = parseChoice(first(sp.tipo), Object.keys(TIPOS) as Tipo[]);
  const q = (first(sp.q) ?? "").trim().slice(0, 80);
  const openForm = first(sp.nueva) === "1";

  const supabase = (await createSessionClient())!;
  const { data } = await supabase.auth.getUser();
  const { invoices, warnings } = await loadAccount(supabase, data.user!.id);

  const rows = filterInvoices(invoices, { tipo, filtro, q });
  const toReview = invoices.filter((i) => i.direction === "received" && i.deductibility === "pending_review").length;

  const labelTipo = { ingreso: "Ingresos", gasto: "Gastos" };
  const labelFiltro = { revisar: "Por revisar", deducible: "Deducibles", "no-deducible": "No deducibles" };
  const hrefWithout = (drop: "tipo" | "filtro" | "q") => {
    const p = new URLSearchParams();
    if (tipo && drop !== "tipo") p.set("tipo", tipo);
    if (filtro && drop !== "filtro") p.set("filtro", filtro);
    if (q && drop !== "q") p.set("q", q);
    const s = p.toString();
    return `/app/facturas/${s ? `?${s}` : ""}`;
  };
  const chips: FilterChip[] = [
    ...(tipo ? [{ label: `Tipo: ${labelTipo[tipo]}`, removeHref: hrefWithout("tipo") }] : []),
    ...(filtro ? [{ label: `Estado: ${labelFiltro[filtro]}`, removeHref: hrefWithout("filtro") }] : []),
    ...(q ? [{ label: `Búsqueda: «${q}»`, removeHref: hrefWithout("q") }] : []),
  ];

  const columns: Column<InvoiceRow>[] = [
    {
      key: "contraparte",
      header: "Cliente o proveedor",
      primary: true,
      className: "max-w-[22rem]",
      cell: (i) => (
        <>
          <span className="font-medium">{i.counterparty_name ?? "Sin nombre"}</span>
          {i.number && <span className="block text-sm text-tinta-3">Nº {i.number}</span>}
        </>
      ),
    },
    { key: "fecha", header: "Fecha", className: "whitespace-nowrap cifra-tab", cell: (i) => shortDate(i.issue_date) },
    { key: "concepto", header: "Concepto", className: "max-w-[20rem] text-tinta-2", cell: (i) => i.concept ?? <span className="text-tinta-3">—</span> },
    {
      key: "base",
      header: "Base",
      align: "right",
      cell: (i) => (i.direction === "issued" ? <span className="text-cuadra-oscuro">{formatMoney(i.base_cents / 100)}</span> : <>−{formatMoney(i.base_cents / 100)}</>),
    },
    { key: "iva", header: "IVA", align: "right", cell: (i) => formatMoney(i.vat_cents / 100) },
    {
      key: "estado",
      header: "Estado",
      cell: (i) => {
        const d = DEDUCT[i.deductibility];
        return <Pill tone={d?.tone ?? "neutral"}>{d ? (i.deductibility === "partial" && i.deductible_share ? `Deducible ${i.deductible_share} %` : d.label) : i.deductibility}</Pill>;
      },
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Ingresos y gastos"
        description="Aquí está todo lo que has facturado y gastado. Cada movimiento que confirmas recalcula tus impuestos."
        actions={
          <AppLink href="/app/facturas/?nueva=1#nueva-factura" className="btn btn-primario">
            <AppIcon name="plus" className="size-5" />
            Añadir factura
          </AppLink>
        }
      />
      <RouteTabs label="Ingresos y gastos" items={MOVIMIENTOS_TABS} current="movimientos" />
      <AccountWarnings warnings={warnings} />

      <details id="nueva-factura" open={openForm || invoices.length === 0} className="group scroll-mt-24 rounded-2xl border border-linea bg-blanco shadow-[0_1px_2px_rgba(20,35,31,0.05)]">
        <summary className="flex min-h-16 cursor-pointer list-none items-center justify-between gap-3 rounded-2xl px-5 py-3 sm:px-6 [&::-webkit-details-marker]:hidden">
          <span>
            <span className="block text-lg font-[700]">Añadir una factura</span>
            <span className="block text-sm text-tinta-2">Un ingreso que has emitido o un gasto que has recibido.</span>
          </span>
          <AppIcon name="chevronDown" className="size-5 text-tinta-3 transition-transform group-open:rotate-180 motion-reduce:transition-none" />
        </summary>
        <div className="border-t border-linea-suave px-5 py-6 sm:px-6">
          <InvoiceForm />
        </div>
      </details>

      <section aria-labelledby="listado" className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="listado" className="text-xl font-[700]">Movimientos</h2>
          <p className="text-sm text-tinta-2" role="status">
            {invoices.length === 0 ? "Aún no hay movimientos" : rows.length === invoices.length ? `${invoices.length} ${invoices.length === 1 ? "movimiento" : "movimientos"}` : `${rows.length} de ${invoices.length} movimientos`}
          </p>
        </div>
        {invoices.length > 0 && (
          <FilterBar action="/app/facturas/" label="Filtrar movimientos" chips={chips} resetHref={chips.length > 1 ? "/app/facturas/" : undefined}>
            <SearchField name="q" label="Buscar" defaultValue={q} placeholder="Cliente, proveedor o concepto" />
            <PremiumSelect
              name="tipo"
              label="Tipo"
              compact
              defaultValue={tipo ?? ""}
              submitOnChange
              className="lg:w-48"
              options={[
                { value: "", label: "Ingresos y gastos" },
                { value: "ingreso", label: "Solo ingresos" },
                { value: "gasto", label: "Solo gastos" },
              ]}
            />
            <PremiumSelect
              name="filtro"
              label="Estado"
              compact
              defaultValue={filtro ?? ""}
              submitOnChange
              className="lg:w-56"
              options={[
                { value: "", label: "Todos los estados" },
                { value: "revisar", label: `Por revisar${toReview ? ` (${toReview})` : ""}` },
                { value: "deducible", label: "Deducibles" },
                { value: "no-deducible", label: "No deducibles" },
              ]}
            />
          </FilterBar>
        )}
        <DataTable
          caption="Movimientos de ingresos y gastos"
          columns={columns}
          rows={rows.slice(0, SHOWN)}
          rowKey={(i) => i.id}
          empty={
            invoices.length === 0 ? (
              <EmptyState icon="receipt" title="Todavía no hay movimientos" action={<><AppLink href="/app/facturas/?nueva=1#nueva-factura" className="btn btn-primario">Añadir tu primera factura</AppLink><AppLink href="/app/importar/" className="btn btn-secundario">Importar un archivo</AppLink></>}>
                Registra tu primer ingreso o gasto y aquí verás el listado con su estado fiscal.
              </EmptyState>
            ) : (
              <EmptyState icon="search" title="Ningún movimiento coincide" action={<AppLink href="/app/facturas/" className="btn btn-secundario">Quitar los filtros</AppLink>}>
                Prueba con otra búsqueda o quita algún filtro para ver todos tus movimientos.
              </EmptyState>
            )
          }
        />
        {rows.length > SHOWN && <p className="text-sm text-tinta-2">Se muestran los {SHOWN} más recientes de {rows.length}. Usa los filtros para acotar la lista.</p>}
        <p className="text-sm text-tinta-3">
          Los gastos «por revisar» no cuentan como deducibles hasta que los confirmes. La lectura automática de facturas desde una foto o un PDF llegará más adelante; mientras tanto puedes añadirlas a mano o importarlas.
        </p>
      </section>
    </div>
  );
}
