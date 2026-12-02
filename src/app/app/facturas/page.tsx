import type { Metadata } from "next";
import { analyzeInvoiceNumbering, analyzePayables, analyzeReceivables, suggestDeductibility } from "@cuadra/tax-engine";
import { AccountWarnings } from "@/components/app/AccountWarnings";
import { InvoiceForm } from "@/components/app/InvoiceForm";
import { Alert, AppIcon, DataTable, EmptyState, FilterBar, MOVIMIENTOS_TABS, PageHeader, Pill, PremiumSelect, RouteTabs, SearchField, formatMoney, shortDate, type Column, type FilterChip, type PillTone } from "@/components/app/ui";
import { AppLink } from "@/components/app/ui/AppLink";
import { categoryLabel } from "@/lib/expense-categories";
import { FILTROS, TIPOS, filterInvoices, parseChoice, type Filtro, type Tipo } from "@/lib/invoice-filter";
import { madridIso } from "@/lib/madrid-date";
import { suggestionsByCategory } from "@/lib/suggestions";
import { createSessionClient } from "@/lib/supabase/server";
import { loadAccount, type InvoiceRow } from "@/server/account";
import { reviewExpense, reviewExpenses, saveHomeOffice, setPaymentStatus } from "./actions";

export const metadata: Metadata = { title: "Ingresos y gastos", robots: { index: false, follow: false } };

const DEDUCT: Record<string, { label: string; tone: PillTone }> = {
  pending_review: { label: "Por revisar", tone: "warn" },
  deductible: { label: "Deducible", tone: "ok" },
  partial: { label: "Deducible en parte", tone: "ok" },
  not_deductible: { label: "No deducible", tone: "neutral" },
  not_applicable: { label: "Ingreso", tone: "info" },
};

/** Avisos tras una acción (la URL solo lleva un código; los textos salen de esta lista cerrada). */
const AVISOS: Record<string, { tone: "success" | "error" | "info"; text: (n: number, omitidos: number) => string }> = {
  editada: { tone: "success", text: () => "Cambios guardados. Queda constancia de cada corrección." },
  anulada: { tone: "success", text: () => "Movimiento anulado: ya no cuenta en tus cálculos ni en los libros. Puedes verlo con el filtro «Anuladas»." },
  revisados_confirmar: { tone: "success", text: (n, o) => `${n} ${n === 1 ? "gasto confirmado" : "gastos confirmados"} con la sugerencia del motor.${o > 0 ? ` ${o} sin sugerencia: revísalos uno a uno.` : ""}` },
  revisados_rechazar: { tone: "success", text: (n) => `${n} ${n === 1 ? "gasto marcado" : "gastos marcados"} como no deducible${n === 1 ? "" : "s"}.` },
  confirmar_individual: { tone: "info", text: () => "Ese gasto depende de datos que solo tú conoces (uso del vehículo, equipos, dietas…): ábrelo con «Revisar» y confírmalo con la advertencia a la vista." },
  ya_revisado: { tone: "info", text: () => "Ese gasto ya estaba revisado: para cambiarlo, ábrelo con «Editar»." },
  revision_bloqueada: { tone: "error", text: () => "No se ha podido cambiar: el trimestre de esa factura ya está presentado, o el gasto ya estaba revisado." },
  anular_bloqueada: { tone: "error", text: () => "No se puede anular: el trimestre de esa factura ya está presentado o forma parte de una cadena de registros." },
  cobro_guardado: { tone: "success", text: () => "Datos de cobro guardados." },
  sin_sugerencia: { tone: "info", text: () => "Ese gasto no tiene una sugerencia automática: ábrelo con «Editar» y elige tú el porcentaje." },
  nada_seleccionado: { tone: "info", text: () => "No has seleccionado ningún gasto." },
  demasiados: { tone: "error", text: () => "Se pueden revisar hasta 200 gastos a la vez." },
  cobrada: { tone: "success", text: () => "Factura marcada como cobrada." },
  pagada: { tone: "success", text: () => "Gasto marcado como pagado." },
  pendiente: { tone: "success", text: () => "Factura marcada como pendiente de cobro." },
  vivienda_guardada: { tone: "success", text: () => "Guardado. Los suministros de la vivienda se sugerirán con ese porcentaje." },
  vivienda_invalida: { tone: "error", text: () => "Indica un porcentaje entre 0 y 100, con como mucho dos decimales." },
  anular_sin_confirmar: { tone: "info", text: () => "Para anular un movimiento marca la casilla de confirmación." },
  no_encontrada: { tone: "error", text: () => "No encontramos ese movimiento." },
  error: { tone: "error", text: () => "No se ha podido completar la acción. Inténtalo de nuevo." },
};

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const SHOWN = 200;
const smallBtn = "inline-flex min-h-9 items-center justify-center rounded-lg border border-linea bg-blanco px-3 text-sm font-semibold text-tinta hover:border-cuadra focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-cuadra";

const invoiceNumber = (i: InvoiceRow) => (i.number ? `${i.series ? `${i.series} · ` : ""}${i.number}` : null);

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const filtro = parseChoice(first(sp.filtro), Object.keys(FILTROS) as Filtro[]);
  const tipo = parseChoice(first(sp.tipo), Object.keys(TIPOS) as Tipo[]);
  const q = (first(sp.q) ?? "").trim().slice(0, 80);
  const openForm = first(sp.nueva) === "1";
  const aviso = AVISOS[first(sp.aviso) ?? ""];
  const avisoN = Math.min(1000, Math.max(0, Number.parseInt(first(sp.n) ?? "0", 10) || 0));
  const avisoOmitidos = Math.min(1000, Math.max(0, Number.parseInt(first(sp.omitidos) ?? "0", 10) || 0));

  const supabase = (await createSessionClient())!;
  const { data } = await supabase.auth.getUser();
  const { profile, invoices, warnings } = await loadAccount(supabase, data.user!.id);
  const today = madridIso();

  const live = invoices.filter((i) => i.status !== "void");
  const rows = filterInvoices(invoices, { tipo, filtro, q });
  const toReview = live.filter((i) => i.direction === "received" && i.deductibility === "pending_review").length;
  const suggestions = suggestionsByCategory(profile?.home_office_percent);

  // Cobros (solo facturas emitidas confirmadas) y numeración por serie (las anuladas ocupan su número). Todo lo calcula el motor.
  const issuedConfirmed = invoices.filter((i) => i.direction === "issued" && i.status === "confirmed");
  const receivables = analyzeReceivables({
    today,
    entries: issuedConfirmed.map((i) => ({ id: i.id, issueDate: i.issue_date, dueDate: i.due_date ?? null, paymentStatus: i.payment_status ?? "unknown", vatCents: Number(i.vat_cents), totalCents: Number(i.total_cents) })),
  });
  const overdue = new Set(receivables.overdueIds);
  // Pagos (solo gastos confirmados): lo que debes a proveedores. El total ya va sin la retención practicada.
  const payables = analyzePayables({
    today,
    entries: invoices
      .filter((i) => i.direction === "received" && i.status === "confirmed")
      .map((i) => ({ id: i.id, issueDate: i.issue_date, dueDate: i.due_date ?? null, paymentStatus: i.payment_status ?? "unknown", totalCents: Number(i.total_cents) })),
  });
  const payOverdue = new Set(payables.overdueIds);
  const payDueSoon = new Set(payables.dueSoonIds);
  const numbering = analyzeInvoiceNumbering({
    entries: invoices.filter((i) => i.direction === "issued" && i.status !== "draft").map((i) => ({ id: i.id, series: i.series ?? null, number: i.number, issueDate: i.issue_date, voided: i.status === "void" })),
  });
  const flagged = new Set(numbering.flaggedIds);
  const numberingReports = numbering.reports.filter((r) => r.gaps.length > 0 || r.duplicates.length > 0 || r.outOfOrderIds.length > 0);

  // Gastos de la lista actual que el motor sabe sugerir (los que recibe «Confirmar todos»).
  const home = profile?.home_office_percent != null ? Number(profile.home_office_percent) : undefined;
  const rowSuggestion = (i: InvoiceRow) => suggestDeductibility({ category: i.category, baseCents: Math.max(0, Number(i.base_cents)), ...(home ? { homeOfficePercent: home } : {}) });
  // Solo las que se pueden aplicar sin mirar: las que dependen de un hecho del cliente (vehículo, equipos, dietas, teléfono) se revisan una a una.
  const bulkIds = rows
    .filter((i) => i.direction === "received" && i.deductibility === "pending_review" && (() => { const s = rowSuggestion(i); return s.irpfPercentage !== null && !s.requiresIndividualConfirmation; })())
    .slice(0, 200)
    .map((i) => i.id);
  const individualCount = rows.filter((i) => i.direction === "received" && i.deductibility === "pending_review" && rowSuggestion(i).requiresIndividualConfirmation).length;
  const hasHomeSupplies = invoices.some((i) => i.category === "suministros_vivienda");

  const labelTipo = { ingreso: "Ingresos", gasto: "Gastos" };
  const labelFiltro = { revisar: "Por revisar", deducible: "Deducibles", "no-deducible": "No deducibles", pendientes: "Pendientes de cobro", "por-pagar": "Pendientes de pago", anuladas: "Anuladas" };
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
      cell: (i) => {
        const canSelect = i.direction === "received" && i.deductibility === "pending_review" && i.status !== "void";
        const label = i.counterparty_name ?? "Sin nombre";
        return (
          <span className="flex items-start gap-2.5">
            {canSelect && <input type="checkbox" name="ids" value={i.id} form="revision-lote" className="mt-1 size-5 shrink-0 accent-[var(--color-cuadra)]" aria-label={`Seleccionar el gasto de ${label}`} />}
            <span className="min-w-0">
              <span className="font-medium">{label}</span>
              {invoiceNumber(i) && <span className="block text-sm text-tinta-3">Nº {invoiceNumber(i)}</span>}
              {flagged.has(i.id) && <Pill tone="warn" className="mt-1">Revisar numeración</Pill>}
            </span>
          </span>
        );
      },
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
        if (i.status === "void") return <Pill tone="neutral">Anulada</Pill>;
        if (i.direction === "issued") {
          if (i.payment_status === "pending") {
            return (
              <span className="block space-y-1">
                {overdue.has(i.id) ? <Pill tone="stop">Vencida hace {receivables.overdueDays[i.id]} {receivables.overdueDays[i.id] === 1 ? "día" : "días"}</Pill> : <Pill tone="warn">Pendiente de cobro</Pill>}
                {i.due_date && <span className="block text-sm text-tinta-3">Vence el {shortDate(i.due_date)}</span>}
              </span>
            );
          }
          return <Pill tone={i.payment_status === "paid" ? "ok" : "info"}>{i.payment_status === "paid" ? "Cobrada" : "Ingreso"}</Pill>;
        }
        const d = DEDUCT[i.deductibility];
        const s = i.deductibility === "pending_review" ? rowSuggestion(i) : undefined;
        return (
          <span className="block space-y-1">
            {i.payment_status === "pending" && (
              <span className="block space-y-1">
                {payOverdue.has(i.id) ? <Pill tone="stop">Vencida hace {payables.overdueDays[i.id]} {payables.overdueDays[i.id] === 1 ? "día" : "días"}</Pill> : <Pill tone="warn">{payDueSoon.has(i.id) ? "Vence pronto" : "Pendiente de pago"}</Pill>}
                {i.due_date && <span className="block text-sm text-tinta-3">Vence el {shortDate(i.due_date)}</span>}
              </span>
            )}
            <Pill tone={d?.tone ?? "neutral"}>{d ? (i.deductibility === "partial" && i.deductible_share ? `Deducible ${Number(i.deductible_share).toLocaleString("es-ES")} %` : d.label) : i.deductibility}</Pill>
            {Number(i.withholding_cents) !== 0 && i.withholding_kind && <span className="block text-sm text-tinta-3">Retención del {Number(i.withholding_rate)} % → modelo {i.withholding_kind === "alquiler" ? "115" : "111"}</span>}
            {s && (
              <span className="block text-sm text-tinta-2">
                {s.irpfPercentage !== null ? (
                  <>
                    Sugerido: IRPF <strong className="font-semibold text-tinta">{s.irpfPercentage.toLocaleString("es-ES")} %</strong>
                    {s.ivaPercentage !== null && s.ivaPercentage !== s.irpfPercentage && <> · IVA <strong className="font-semibold text-tinta">{s.ivaPercentage.toLocaleString("es-ES")} %</strong></>} · {categoryLabel(i.category)}
                  </>
                ) : (
                  <>{s.amortization ? "Se amortiza: no es gasto del trimestre" : "Sin sugerencia"} ({categoryLabel(i.category)})</>
                )}
                {s.requiresIndividualConfirmation && <span className="block text-xs text-tinta-3">Revísalo uno a uno: depende de datos que solo tú conoces.</span>}
              </span>
            )}
          </span>
        );
      },
    },
    {
      key: "acciones",
      header: "Acciones",
      cell: (i) => (
        <span className="flex flex-wrap gap-2">
          {i.status !== "void" && (
            <AppLink href={`/app/facturas/${i.id}/`} className={smallBtn}>
              Editar<span className="sr-only"> el movimiento de {i.counterparty_name ?? "sin nombre"}</span>
            </AppLink>
          )}
          {i.direction === "received" && i.deductibility === "pending_review" && i.status !== "void" && (
            <>
              {rowSuggestion(i).requiresIndividualConfirmation || rowSuggestion(i).irpfPercentage === null ? (
                <AppLink href={`/app/facturas/${i.id}/`} className={smallBtn}>Revisar<span className="sr-only"> el gasto de {i.counterparty_name ?? "sin nombre"} con la advertencia a la vista</span></AppLink>
              ) : (
                <form action={reviewExpense}>
                  <input type="hidden" name="id" value={i.id} />
                  <button name="decision" value="confirmar" className={smallBtn}>Confirmar<span className="sr-only"> con la sugerencia el gasto de {i.counterparty_name ?? "sin nombre"}</span></button>
                </form>
              )}
              <form action={reviewExpense}>
                <input type="hidden" name="id" value={i.id} />
                <button name="decision" value="rechazar" className={smallBtn}>Rechazar<span className="sr-only"> el gasto de {i.counterparty_name ?? "sin nombre"} (no deducible)</span></button>
              </form>
            </>
          )}
          {i.direction === "received" && i.status === "confirmed" && i.payment_status === "pending" && (
            <form action={setPaymentStatus}>
              <input type="hidden" name="id" value={i.id} />
              <input type="hidden" name="lado" value="gasto" />
              <button name="estado" value="paid" className={smallBtn}>Marcar pagado<span className="sr-only">: {i.counterparty_name ?? "sin nombre"}{i.withholding_kind ? " (fija el trimestre de la retención)" : ""}</span></button>
            </form>
          )}
          {i.direction === "received" && i.status === "confirmed" && i.payment_status !== "pending" && i.withholding_kind && !i.payment_date && (
            <form action={setPaymentStatus}>
              <input type="hidden" name="id" value={i.id} />
              <button name="estado" value="paid" className={smallBtn}>Marcar pagada hoy<span className="sr-only">: {i.counterparty_name ?? "sin nombre"} (fija el trimestre de la retención)</span></button>
            </form>
          )}
          {i.direction === "issued" && i.status === "confirmed" && (
            <form action={setPaymentStatus}>
              <input type="hidden" name="id" value={i.id} />
              {i.payment_status === "pending" ? (
                <button name="estado" value="paid" className={smallBtn}>Marcar cobrada<span className="sr-only">: {i.counterparty_name ?? "sin nombre"}</span></button>
              ) : (
                <button name="estado" value="pending" className={smallBtn}>Marcar pendiente<span className="sr-only"> de cobro: {i.counterparty_name ?? "sin nombre"}</span></button>
              )}
            </form>
          )}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Ingresos y gastos"
        description="Aquí está todo lo que has facturado y gastado. Cada movimiento que confirmas recalcula tus impuestos."
        actions={
          <>
          <AppLink href="/app/documentos/escanear/" className="btn btn-primario" data-testid="scan-cta">
            <AppIcon name="camera" className="size-5" />
            Escanear factura o ticket
          </AppLink>
          <AppLink href="/app/facturas/?nueva=1#nueva-factura" className="btn btn-secundario">
            <AppIcon name="plus" className="size-5" />
            Añadir factura
          </AppLink>
          </>
        }
      />
      <RouteTabs label="Ingresos y gastos" items={MOVIMIENTOS_TABS} current="movimientos" />
      <AccountWarnings warnings={warnings} />
      {aviso && <Alert tone={aviso.tone} testId="aviso-accion">{aviso.text(avisoN, avisoOmitidos)}</Alert>}

      {receivables.pendingCount > 0 && (
        <Alert tone={receivables.overdueCount > 0 ? "error" : "warn"} title={`${receivables.pendingCount} ${receivables.pendingCount === 1 ? "factura pendiente" : "facturas pendientes"} de cobro (${formatMoney(receivables.pendingTotalCents / 100)})`} testId="aviso-cobros">
          {receivables.overdueCount > 0 && <>{receivables.overdueCount} {receivables.overdueCount === 1 ? "está vencida" : "están vencidas"} ({formatMoney(receivables.overdueTotalCents / 100)}). </>}
          El IVA de estas facturas ({formatMoney(receivables.pendingVatCents / 100)}) se ingresa igualmente en el 303 del trimestre en que las emitiste. <AppLink href="/app/facturas/?filtro=pendientes" className="font-medium underline underline-offset-2">Ver pendientes de cobro</AppLink>
        </Alert>
      )}
      {payables.pendingCount > 0 && (
        <Alert tone={payables.overdueCount > 0 ? "error" : "warn"} title={`${payables.pendingCount} ${payables.pendingCount === 1 ? "factura de gasto pendiente" : "facturas de gastos pendientes"} de pago (${formatMoney(payables.pendingTotalCents / 100)})`} testId="aviso-pagos">
          {payables.overdueCount > 0 && <>{payables.overdueCount} {payables.overdueCount === 1 ? "está vencida" : "están vencidas"} ({formatMoney(payables.overdueTotalCents / 100)}). </>}
          {payables.dueSoonCount > 0 && <>{payables.dueSoonCount} {payables.dueSoonCount === 1 ? "vence" : "vencen"} en los próximos días. </>}
          <AppLink href="/app/facturas/?tipo=gasto&filtro=por-pagar" className="font-medium underline underline-offset-2">Ver pendientes de pago</AppLink>
        </Alert>
      )}
      {numberingReports.length > 0 && (
        <Alert tone="warn" title="Numeración de tus facturas emitidas: conviene revisarla" testId="aviso-numeracion">
          <ul className="list-disc space-y-1 pl-5">
            {numberingReports.slice(0, 5).map((r) => (
              <li key={`${r.series}|${r.prefix}|${r.year}`}>
                Serie {r.series || "sin serie"} ({r.year}, de {r.firstLabel} a {r.lastLabel}):
                {r.gaps.length > 0 && <> faltan {r.gaps.map((g) => (g.count === 1 ? g.fromLabel : `del ${g.fromLabel} al ${g.toLabel}`)).join(", ")}.</>}
                {r.duplicates.length > 0 && <> repetidos: {r.duplicates.map((d) => d.label).join(", ")}.</>}
                {r.outOfOrderIds.length > 0 && <> {r.outOfOrderIds.length} {r.outOfOrderIds.length === 1 ? "factura tiene" : "facturas tienen"} una fecha anterior a la de un número menor.</>}
              </li>
            ))}
          </ul>
          <p className="mt-2">La numeración de cada serie debe ser correlativa (art. 6 del Reglamento de facturación). Si un número falta porque la anulaste, regístrala como anulada para que cuente.</p>
        </Alert>
      )}

      <details id="nueva-factura" open={openForm || invoices.length === 0} className="group scroll-mt-24 rounded-2xl border border-linea bg-blanco shadow-[0_1px_2px_rgba(20,35,31,0.05)]">
        <summary className="flex min-h-16 cursor-pointer list-none items-center justify-between gap-3 rounded-2xl px-5 py-3 sm:px-6 [&::-webkit-details-marker]:hidden">
          <span>
            <span className="block text-lg font-[700]">Añadir una factura</span>
            <span className="block text-sm text-tinta-2">Un ingreso que has emitido o un gasto que has recibido.</span>
          </span>
          <AppIcon name="chevronDown" className="size-5 text-tinta-3 transition-transform group-open:rotate-180 motion-reduce:transition-none" />
        </summary>
        <div className="border-t border-linea-suave px-5 py-6 sm:px-6">
          <InvoiceForm suggestions={suggestions} />
        </div>
      </details>

      {(hasHomeSupplies || profile?.home_office_percent != null) && (
        <details className="rounded-2xl border border-linea bg-blanco p-5 shadow-[0_1px_2px_rgba(20,35,31,0.05)] sm:px-6" open={hasHomeSupplies && profile?.home_office_percent == null}>
          <summary className="cursor-pointer text-lg font-[700]">Vivienda donde trabajas{profile?.home_office_percent != null ? ` (${Number(profile.home_office_percent).toLocaleString("es-ES")} %)` : ""}</summary>
          <form action={saveHomeOffice} className="mt-4 flex flex-wrap items-end gap-3">
            <div>
              <label htmlFor="home_office_percent" className="campo-etiqueta">Parte de la vivienda dedicada a la actividad (%)</label>
              <input id="home_office_percent" name="home_office_percent" inputMode="decimal" className="campo w-40" defaultValue={profile?.home_office_percent != null ? String(Number(profile.home_office_percent)).replace(".", ",") : ""} aria-describedby="home-ayuda" />
            </div>
            <button className="btn btn-secundario">Guardar</button>
            <p id="home-ayuda" className="campo-ayuda basis-full">Metros cuadrados dedicados a la actividad entre los metros cuadrados totales de tu vivienda habitual. Se deduce el 30 % de esa proporción en los suministros (art. 30.2.5.ª b de la Ley del IRPF).</p>
          </form>
        </details>
      )}

      <section aria-labelledby="listado" className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="listado" className="text-xl font-[700]">Movimientos</h2>
          <p className="text-sm text-tinta-2" role="status">
            {live.length === 0 ? "Aún no hay movimientos" : rows.length === live.length ? `${live.length} ${live.length === 1 ? "movimiento" : "movimientos"}` : `${rows.length} de ${live.length} movimientos`}
          </p>
        </div>
        {invoices.length > 0 && (
          <FilterBar action="/app/facturas/" label="Filtrar movimientos" chips={chips} resetHref={chips.length > 1 ? "/app/facturas/" : undefined}>
            <SearchField name="q" label="Buscar" defaultValue={q} placeholder="Cliente, proveedor, concepto o número" />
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
              className="lg:w-60"
              options={[
                { value: "", label: "Todos los estados" },
                { value: "revisar", label: `Por revisar${toReview ? ` (${toReview})` : ""}` },
                { value: "pendientes", label: `Pendientes de cobro${receivables.pendingCount ? ` (${receivables.pendingCount})` : ""}` },
                { value: "por-pagar", label: `Pendientes de pago${payables.pendingCount ? ` (${payables.pendingCount})` : ""}` },
                { value: "deducible", label: "Deducibles" },
                { value: "no-deducible", label: "No deducibles" },
                { value: "anuladas", label: "Anuladas" },
              ]}
            />
          </FilterBar>
        )}

        {toReview > 0 && filtro !== "pendientes" && filtro !== "por-pagar" && filtro !== "anuladas" && (
          <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-linea bg-papel p-4" role="group" aria-label="Revisar gastos en bloque">
            <p className="min-w-0 flex-1 text-[0.95rem] text-tinta-2">
              <strong className="text-tinta">{toReview} {toReview === 1 ? "gasto por revisar" : "gastos por revisar"}.</strong> Marca los que quieras en la lista, o acepta la sugerencia del motor de golpe{individualCount > 0 ? ` (${individualCount} ${individualCount === 1 ? "se revisa" : "se revisan"} uno a uno: vehículo, equipos, dietas o teléfono)` : ""}.
            </p>
            <form id="revision-lote" action={reviewExpenses} className="flex flex-wrap gap-2">
              <button name="decision" value="confirmar" className={smallBtn}>Confirmar marcados</button>
              <button name="decision" value="rechazar" className={smallBtn}>Rechazar marcados</button>
            </form>
            {bulkIds.length > 0 && (
              <form action={reviewExpenses}>
                {bulkIds.map((id) => (
                  <input key={id} type="hidden" name="ids" value={id} />
                ))}
                <button name="decision" value="confirmar" className="btn btn-primario !min-h-9 !px-3 text-sm">Confirmar los {bulkIds.length} con sugerencia</button>
              </form>
            )}
          </div>
        )}

        <DataTable
          caption="Movimientos de ingresos y gastos"
          columns={columns}
          rows={rows.slice(0, SHOWN)}
          rowKey={(i) => i.id}
          minWidth="min-w-[56rem]"
          cardsBelow="lg"
          empty={
            live.length === 0 && filtro !== "anuladas" ? (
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
          Los gastos «por revisar» no cuentan como deducibles hasta que los confirmes. La sugerencia sale del motor fiscal con su precepto: ábrela con «Editar» para ver la razón y corregirla. La lectura automática de facturas desde una foto o un PDF llegará más adelante; mientras tanto puedes añadirlas a mano o importarlas.
        </p>
      </section>
    </div>
  );
}
