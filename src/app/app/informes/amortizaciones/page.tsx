import type { Metadata } from "next";
import { SUPPORTED_YEARS, isInvestmentGood, portionCents, type FiscalYear } from "@cuadra/tax-engine";
import { AccountWarnings } from "@/components/app/AccountWarnings";
import { AmortizationView, type AmortizationSuggestion } from "@/components/app/AmortizationView";
import type { AssetFormInitial, AssetFormInvoice } from "@/components/app/AssetForm";
import { UpgradeNotice } from "@/components/app/UpgradeNotice";
import { Alert, FilterBar, LIBROS_TABS, PageHeader, PremiumSelect, RouteTabs, formatCents, shortDate } from "@/components/app/ui";
import { amortizationApplies } from "@/lib/fixed-assets";
import { vatDeductiblePercent } from "@/lib/ledger-entry";
import { parseReportQuery } from "@/lib/report";
import { createSessionClient } from "@/lib/supabase/server";
import { loadAccount, resolveFiscalYear, summarize, type InvoiceRow } from "@/server/account";
import { FEATURE_NAME, featureAccess } from "@/server/billing/features";

export const metadata: Metadata = { title: "Amortizaciones", robots: { index: false, follow: false } };

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_LINKABLE = 200;

/** IVA soportado que no se deduce: forma parte del coste del bien. Un gasto aún por revisar no se supone nada (0). */
const nonDeductibleVat = (i: InvoiceRow) => (i.deductibility === "pending_review" ? 0 : Math.max(0, Number(i.vat_cents) - portionCents(Number(i.vat_cents), vatDeductiblePercent(i))));
const invoiceLabel = (i: InvoiceRow) => `${shortDate(i.issue_date)} · ${i.counterparty_name ?? "Sin nombre"} · ${formatCents(Number(i.base_cents))}`;

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const fy = resolveFiscalYear();
  const parsed = parseReportQuery(first(sp.year), null, fy.year, SUPPORTED_YEARS);
  const year = (parsed?.year ?? fy.year) as FiscalYear;

  const supabase = (await createSessionClient())!;
  const { data } = await supabase.auth.getUser();
  const access = await featureAccess(supabase, data.user!.id, "amortizaciones");
  const header = (
    <>
      <PageHeader title="Libros e informes" description="El cuadro de amortización de tus bienes: cuánto deduces cada año, cómo entra en el modelo 130 y en la renta, y su calendario hasta amortizarlo." />
      <RouteTabs label="Libros e informes" items={LIBROS_TABS} current="amortizaciones" />
    </>
  );
  if (!access.allowed) {
    return (
      <div className="space-y-6">
        {header}
        <UpgradeNotice name={FEATURE_NAME.amortizaciones} plan={access.requiredPlan} />
      </div>
    );
  }

  const { profile, invoices, assets, warnings: loadWarnings } = await loadAccount(supabase, data.user!.id);
  const s = summarize(profile!, invoices, year, undefined, assets);
  const mode = s.amortization.mode;

  // Facturas de gasto confirmadas que se pueden vincular a un bien: las que no tienen ya uno (salvo la del bien que se edita).
  const editId = first(sp.editar);
  const editing = editId && UUID.test(editId) ? assets.find((a) => a.id === editId) : undefined;
  const taken = new Set(assets.filter((a) => a.id !== editing?.id).map((a) => a.invoice_id).filter((v): v is string => Boolean(v)));
  const received = invoices.filter((i) => i.direction === "received" && i.status === "confirmed" && !taken.has(i.id)).sort((a, b) => b.issue_date.localeCompare(a.issue_date));
  const toOption = (i: InvoiceRow): AssetFormInvoice => ({ id: i.id, label: invoiceLabel(i), date: i.issue_date, baseCents: Number(i.base_cents), nonDeductibleVatCents: nonDeductibleVat(i), category: i.category });
  const linkable = received.slice(0, MAX_LINKABLE).map(toOption);

  // Equipos de más de 300 € sin bien vinculado: siguen contando como gasto corriente del trimestre (aviso de doble cómputo).
  const linkedIds = new Set(assets.map((a) => a.invoice_id).filter((v): v is string => Boolean(v)));
  const pendingEquipment = received.filter((i) => i.category === "equipos" && Number(i.base_cents) > 30_000 && i.issue_date.startsWith(String(year)) && !linkedIds.has(i.id));
  const suggestions: AmortizationSuggestion[] = pendingEquipment.slice(0, 5).map((i) => ({ id: i.id, label: `${invoiceLabel(i)}${isInvestmentGood(i.category, Number(i.base_cents)) ? " (bien de inversión del IVA)" : ""}`, href: `/app/informes/amortizaciones/?year=${year}&factura=${i.id}#alta` }));

  const preselect = first(sp.factura);
  const fromInvoice = !editing && preselect && UUID.test(preselect) ? received.find((i) => i.id === preselect) : undefined;
  const initial: AssetFormInitial | undefined = editing
    ? {
        id: editing.id,
        name: editing.name,
        kind: editing.kind,
        inServiceDate: editing.in_service_date,
        baseCents: editing.base_cents,
        nonDeductibleVatCents: editing.non_deductible_vat_cents,
        units: editing.units,
        businessUsePercent: editing.business_use_percent,
        isNew: editing.is_new,
        freeDepreciation: editing.free_depreciation,
        doubleCoefficient: editing.double_coefficient,
        coefficientPercent: editing.coefficient_percent,
        invoiceId: editing.invoice_id,
      }
    : fromInvoice
      ? { name: fromInvoice.concept?.slice(0, 120) ?? "", kind: "equipos_informaticos", inServiceDate: fromInvoice.issue_date, baseCents: Number(fromInvoice.base_cents), nonDeductibleVatCents: nonDeductibleVat(fromInvoice), units: 1, businessUsePercent: 100, isNew: true, freeDepreciation: true, doubleCoefficient: false, coefficientPercent: null, invoiceId: fromInvoice.id }
      : undefined;

  return (
    <div className="space-y-6">
      {header}
      {parsed === null && <Alert tone="error">El ejercicio indicado no es válido; mostramos el ejercicio en curso.</Alert>}
      {!amortizationApplies(profile!) && (
        <Alert tone="info" title="Estás en módulos">En estimación objetiva el 131 no se calcula con la amortización por bien: este cuadro no se aplica a tus modelos. Puedes llevarlo igualmente como registro de tus bienes.</Alert>
      )}
      <FilterBar action="/app/informes/amortizaciones/" label="Elegir ejercicio" submitLabel="Ver cuadro">
        <PremiumSelect name="year" label="Ejercicio" compact submitOnChange defaultValue={String(year)} className="lg:w-40" options={[...SUPPORTED_YEARS].sort((a, b) => b - a).map((y) => ({ value: String(y), label: String(y) }))} />
      </FilterBar>
      {/* Los avisos que ya enseña el propio cuadro (calc.warnings) no se repiten arriba. */}
      <AccountWarnings warnings={[...loadWarnings, ...s.warnings.filter((w) => !s.amortization.calc?.warnings.includes(w))]} />
      <AmortizationView year={year} mode={mode} calc={s.amortization.calc} linkable={linkable} editing={initial} suggestions={suggestions} excluded={s.amortization.excluded} csvHref={`/api/informes/amortizaciones?year=${year}`} />
    </div>
  );
}
