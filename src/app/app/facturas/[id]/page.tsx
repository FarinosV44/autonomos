import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { CollectionForm } from "@/components/app/CollectionForm";
import { InvoiceForm } from "@/components/app/InvoiceForm";
import { Alert, Card, PageHeader, Pill, formatMoney, shortDate } from "@/components/app/ui";
import { categoryLabel } from "@/lib/expense-categories";
import { suggestDeductibility } from "@cuadra/tax-engine";
import { BASIS_LABEL, suggestionsByCategory, toSuggestionView } from "@/lib/suggestions";
import { createSessionClient } from "@/lib/supabase/server";
import { INVOICE_COLUMNS, type InvoiceRow } from "@/server/account";
import { PendingRegistrationPanel } from "@/components/app/PendingRegistrationPanel";
import { VerifactuPanel } from "@/components/app/VerifactuPanel";
import { loadVerifactuView } from "@/server/verifactu/invoice-view";
import { voidInvoice } from "../actions";
import { retryRegistration, voidRegistered } from "../verifactu-actions";

export const metadata: Metadata = { title: "Editar movimiento", robots: { index: false, follow: false } };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const FIELD_LABEL: Record<string, string> = {
  series: "Serie",
  number: "Número",
  issue_date: "Fecha",
  counterparty_name: "Cliente o proveedor",
  counterparty_tax_id: "NIF o CIF",
  concept: "Concepto",
  base_cents: "Base imponible",
  vat_rate: "Tipo de IVA",
  vat_cents: "Cuota de IVA",
  withholding_rate: "Tipo de retención",
  withholding_cents: "Retención",
  withholding_kind: "Modelo de la retención",
  total_cents: "Total",
  category: "Categoría",
  deductibility: "Deducibilidad",
  deductible_share: "Porcentaje deducible (IRPF)",
  deductible_share_iva: "Porcentaje de IVA deducible",
  payment_date: "Fecha de pago o cobro",
  payment_status: "Estado de cobro",
  due_date: "Vencimiento",
  status: "Estado",
};
const SOURCE_LABEL: Record<string, string> = { user: "Tú", professional: "Tu asesor", extraction: "Proceso automático" };
const VALUE_LABEL: Record<string, string> = {
  pending: "Pendiente de cobro", paid: "Cobrada", unknown: "Sin indicar", pending_review: "Por revisar", deductible: "Deducible", partial: "En parte", not_deductible: "No deducible",
  not_applicable: "No aplica", void: "Anulada", confirmed: "Confirmada", draft: "Borrador", profesional: "Profesional (111)", alquiler: "Alquiler (115)",
};

function showValue(field: string, v: unknown): string {
  if (v === null || v === undefined || v === "") return "—";
  if (field.endsWith("_cents") && typeof v === "number") return formatMoney(v / 100);
  if (field === "issue_date" || field === "due_date") return shortDate(String(v));
  if (field === "category") return categoryLabel(String(v));
  return VALUE_LABEL[String(v)] ?? String(v);
}

/** Avisos tras emitir o anular con VERI*FACTU (lista cerrada: el texto nunca sale de la URL). */
const NOTICE: Record<string, string> = {
  emitida: "Factura emitida y registrada. Ya puedes descargarla en PDF con su código QR.",
  anulada_vf: "Factura anulada: se ha generado su registro de anulación.",
  pendiente_registro: "Factura creada, pero el registro en VERI*FACTU no se ha podido completar ahora. Queda pendiente: reinténtalo abajo.",
};

export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { id } = await params;
  const aviso = (await searchParams).aviso;
  const notice = typeof aviso === "string" ? NOTICE[aviso] : undefined;
  const noticeTone = aviso === "pendiente_registro" ? "warn" : "success";
  if (!UUID.test(id)) redirect("/app/facturas/");
  const supabase = (await createSessionClient())!;
  const { data: auth } = await supabase.auth.getUser();
  const uid = auth.user!.id;
  const { data: invoice } = await supabase.from("invoices").select(INVOICE_COLUMNS).eq("id", id).eq("owner_id", uid).maybeSingle<InvoiceRow>();
  if (!invoice) redirect("/app/facturas/?aviso=no_encontrada");

  const [{ data: profile }, { data: history }, vf, { data: issued }] = await Promise.all([
    supabase.from("profiles").select("home_office_percent").eq("id", uid).maybeSingle(),
    supabase.from("invoice_corrections").select("id,field,old_value,new_value,source,changed_at").eq("invoice_id", id).order("changed_at", { ascending: false }).order("id", { ascending: false }).limit(40),
    invoice.direction === "issued" ? loadVerifactuView(supabase, uid, id) : Promise.resolve(null),
    invoice.direction === "issued"
      ? supabase.from("invoices").select("issue_request_id").eq("id", id).eq("owner_id", uid).maybeSingle<{ issue_request_id: string | null }>()
      : Promise.resolve({ data: null }),
  ]);
  const suggestions = suggestionsByCategory(profile?.home_office_percent);
  // Para esta factura el motor conoce su importe (equipos: libertad de amortización o bien de inversión).
  if (invoice.direction === "received" && invoice.category) {
    const home = profile?.home_office_percent != null ? Number(profile.home_office_percent) : undefined;
    suggestions[invoice.category] = toSuggestionView(suggestDeductibility({ category: invoice.category, baseCents: Math.max(0, Number(invoice.base_cents)), ...(home ? { homeOfficePercent: home } : {}) }));
  }
  const s = invoice.direction === "received" ? suggestions[invoice.category ?? "otros"] : undefined;
  const voided = invoice.status === "void";
  const lockedIssued = invoice.direction === "issued" && invoice.status === "confirmed";
  // Una factura registrada en VERI*FACTU solo se anula con su registro de anulación (bloque VERI*FACTU), nunca con un UPDATE.
  const registered = Boolean(vf);
  // Emitida desde la app (issue_invoice) y sin registro: el registro falló de forma pasajera y se puede reintentar.
  const pendingRegistration = !registered && invoice.status === "confirmed" && Boolean(issued?.issue_request_id);
  const who = invoice.counterparty_name ?? "Sin nombre";

  return (
    <div className="space-y-6">
      <PageHeader
        back={{ href: "/app/facturas/", label: "Volver a ingresos y gastos" }}
        eyebrow={invoice.direction === "issued" ? "Ingreso (factura emitida)" : "Gasto (factura recibida)"}
        title={`${who}${invoice.number ? ` · Nº ${invoice.series ? `${invoice.series} · ` : ""}${invoice.number}` : ""}`}
        description={`${shortDate(invoice.issue_date)} · base ${formatMoney(invoice.base_cents / 100)} · total ${formatMoney(invoice.total_cents / 100)}`}
      />

      {notice && <Alert tone={noticeTone} testId="aviso-ficha">{notice}</Alert>}

      {pendingRegistration && <PendingRegistrationPanel invoiceId={invoice.id} number={invoice.number ?? ""} action={retryRegistration} />}

      {vf && <VerifactuPanel invoiceId={invoice.id} view={vf} voidAction={voidRegistered} pdfHref={`/app/facturas/${invoice.id}/pdf/`} />}

      {voided ? (
        <Alert tone="info" title="Este movimiento está anulado">Ya no cuenta en tus cálculos ni en los libros, y no se puede cambiar. Se conserva con su historial.</Alert>
      ) : lockedIssued ? (
        <>
          <Alert tone="warn" title="Una factura emitida y confirmada no se corrige" testId="aviso-rectificativa">
            Para cambiar su importe, su fecha, su número o su cliente hay que emitir una factura rectificativa (todavía no puedes hacerlo desde aquí). {registered ? "Si la emitiste por error, puedes anularla en el bloque «Registro VERI*FACTU»." : "Si fue un error al registrarla, puedes anularla más abajo y volver a registrarla bien."} Sí puedes actualizar si se ha cobrado.
          </Alert>
          <Card title="Datos de cobro" description="Es lo único que cambia en una factura emitida: no modifica ninguna cifra fiscal.">
            <CollectionForm invoice={invoice} />
          </Card>
        </>
      ) : (
        <Card title="Datos del movimiento" description="Cada cambio que guardes queda registrado en el historial de abajo (quién, cuándo, valor anterior y nuevo).">
          <InvoiceForm invoice={invoice} suggestions={suggestions} />
        </Card>
      )}

      {s && !voided && (
        <Card title="Qué dice el motor fiscal de este gasto" description={`Categoría: ${categoryLabel(invoice.category)}`} surface="tint" testId="suggestion-detail">
          {s.status === "review" || s.irpfPercentage === null ? (
            <div className="space-y-2">
              <p className="text-tinta-2">{s.reason}</p>
              {s.caution && <Alert tone="warn">{s.caution}</Alert>}
            </div>
          ) : (
            <div className="space-y-2">
              <p className="text-lg font-[700]">
                IRPF {s.irpfPercentage.toLocaleString("es-ES")} %{s.ivaPercentage !== null && s.ivaPercentage !== s.irpfPercentage ? ` · IVA ${s.ivaPercentage.toLocaleString("es-ES")} %` : ""}{" "}
                {s.basis && <Pill tone={s.basis === "criterio" ? "warn" : "ok"} className="ml-1 align-middle">{BASIS_LABEL[s.basis]}</Pill>}
              </p>
              <p className="text-tinta-2">{s.reason}</p>
              {s.caution && <Alert tone="warn" title="Antes de aplicarla">{s.caution}</Alert>}
            </div>
          )}
          {s.citations.length > 0 && (
            <ul className="mt-3 space-y-1 text-sm text-tinta-2">
              {s.citations.map((c) => (
                <li key={`${c.id}-${c.reference}`}>
                  {c.reference || c.title} · <a href={c.url} className="underline underline-offset-2" target="_blank" rel="noopener noreferrer">{c.title}<span className="sr-only"> (se abre en una pestaña nueva)</span></a>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-3 text-sm text-tinta-3">Es la regla general, no un dictamen sobre tu caso: confirma o corrige el porcentaje con lo que de verdad usas para la actividad.</p>
        </Card>
      )}

      {!voided && !registered && (
        <Card title="Anular este movimiento" description="Lo deja fuera de tus impuestos y de los libros. No se borra: conserva su historial y puedes verlo con el filtro «Anuladas». No se puede deshacer.">
          <form action={voidInvoice} className="space-y-3">
            <input type="hidden" name="id" value={invoice.id} />
            <label className="flex items-start gap-2.5 text-[0.95rem]">
              <input type="checkbox" name="confirmar" required className="mt-1 size-5 shrink-0 accent-[var(--color-cuadra)]" />
              <span>Entiendo que anular este movimiento no se puede deshacer.</span>
            </label>
            <button className="btn btn-secundario">Anular movimiento</button>
          </form>
        </Card>
      )}

      <Card title="Historial de cambios" description="Registro automático de cada corrección." headingLevel={2}>
        {(history ?? []).length === 0 ? (
          <p className="text-tinta-2">Todavía no se ha corregido nada en este movimiento.</p>
        ) : (
          <div role="region" aria-label="Historial de cambios (se puede desplazar)" tabIndex={0} className="overflow-auto rounded-xl border border-linea">
            <table className="w-full min-w-[34rem] text-left text-[0.95rem]">
              <caption className="sr-only">Historial de cambios del movimiento</caption>
              <thead className="bg-papel text-xs uppercase tracking-wide text-tinta-2">
                <tr>
                  <th scope="col" className="px-3 py-2">Cuándo</th>
                  <th scope="col" className="px-3 py-2">Campo</th>
                  <th scope="col" className="px-3 py-2">Antes</th>
                  <th scope="col" className="px-3 py-2">Después</th>
                  <th scope="col" className="px-3 py-2">Quién</th>
                </tr>
              </thead>
              <tbody>
                {(history ?? []).map((h) => (
                  <tr key={h.id} className="border-t border-linea-suave align-top">
                    <td className="whitespace-nowrap px-3 py-2">{shortDate(String(h.changed_at))} {String(h.changed_at).slice(11, 16)}</td>
                    <td className="px-3 py-2">{FIELD_LABEL[h.field] ?? h.field}</td>
                    <td className="romper px-3 py-2 text-tinta-2">{showValue(h.field, h.old_value)}</td>
                    <td className="romper px-3 py-2">{showValue(h.field, h.new_value)}</td>
                    <td className="px-3 py-2">{SOURCE_LABEL[h.source] ?? h.source}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
