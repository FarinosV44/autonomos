"use client";

import { useActionState, useState, type ReactNode } from "react";
import { createInvoice, type ActionState } from "@/app/app/actions";
import { updateInvoice } from "@/app/app/facturas/actions";
import type { FieldHint, FormField, InvoicePrefill } from "@/lib/documents/prefill";
import { EXPENSE_CATEGORIES } from "@/lib/expense-categories";
import { parseEsNumber } from "@/lib/es-number";
import { madridIso } from "@/lib/madrid-date";
import type { SuggestionView } from "@/lib/suggestions";
import type { InvoiceRow } from "@/server/account";
import { Alert } from "./ui/Alert";
import { formatMoney } from "./ui/money";
import { PremiumSelect } from "./ui/PremiumSelect";

const VAT = ["21", "10", "4", "0"].map((r) => ({ value: r, label: r + " %" }));
const WITHHOLDING = ["0", "7", "15", "19"].map((r) => ({ value: r, label: r === "0" ? "Sin retención" : r + " %" }));
/** Retención que practica quien registra un GASTO: va al 111 (profesionales) o al 115 (alquiler de local). */
const EXPENSE_WITHHOLDING = [
  { value: "0", label: "Sin retención" },
  { value: "profesional:15", label: "15 % a un profesional (modelo 111)" },
  { value: "profesional:7", label: "7 % a un profesional que empieza (modelo 111)" },
  { value: "alquiler:19", label: "19 % a un arrendador (modelo 115)" },
];
const DEDUCTIBLE = [
  { value: "pending_review", label: "No estoy seguro (revisar después)" },
  { value: "deductible", label: "Sí, es solo para la actividad" },
  { value: "partial", label: "En parte (uso mixto)" },
  { value: "not_deductible", label: "No" },
];
const PAYMENT = [
  { value: "paid", label: "Cobrada" },
  { value: "pending", label: "Pendiente de cobro" },
  { value: "unknown", label: "No lo sé" },
];

const PAYMENT_EXPENSE = [
  { value: "paid", label: "Pagado" },
  { value: "pending", label: "Pendiente de pago" },
  { value: "unknown", label: "No lo sé" },
];

const toEsText = (cents: number) => (cents / 100).toFixed(2).replace(".", ",");

/**
 * Datos leídos de un ticket o factura con IA para revisarlos antes de registrarlos (/app/documentos/[id]/): valores
 * iniciales, campos que conviene mirar (con el motivo), acción de confirmación, campos ocultos (documento) y contenido
 * extra (otros tipos de IVA de la misma factura).
 */
export interface InvoiceFormReview {
  prefill: InvoicePrefill;
  hints: Partial<Record<FormField, FieldHint>>;
  action: (prev: ActionState, form: FormData) => Promise<ActionState>;
  hidden: Record<string, string>;
  extra?: ReactNode;
  submitLabel: string;
}

const RING: Record<FieldHint["level"], string> = { medium: " ring-2 ring-hacienda", low: " ring-2 ring-aviso" };
const HINT_TEXT: Record<FieldHint["level"], string> = { medium: "text-hacienda-fuerte", low: "text-aviso" };

/**
 * Alta de un ingreso o gasto y, con `invoice`, edición de uno existente (misma pantalla, mismos campos). En una factura
 * emitida pide serie, número, estado de cobro y vencimiento (campos pensados para un futuro emisor VeriFactu: ver
 * docs/VERIFACTU-READY.md); en un gasto, la categoría, la deducibilidad con la sugerencia del motor y la retención
 * que practicas (111 o 115). Con `review`, rellena lo leído de un documento y marca los campos dudosos.
 */
export function InvoiceForm({ invoice, suggestions = {}, review }: { invoice?: InvoiceRow; suggestions?: Record<string, SuggestionView>; review?: InvoiceFormReview }) {
  const editing = Boolean(invoice);
  const pre = review?.prefill;
  const [state, action, pending] = useActionState<ActionState, FormData>(review?.action ?? (editing ? updateInvoice : createInvoice), { ok: false });
  const [direction, setDirection] = useState<"issued" | "received">(invoice?.direction ?? pre?.direction ?? "issued");
  const [base, setBase] = useState(invoice ? toEsText(invoice.base_cents) : (pre?.base ?? ""));
  const [vat, setVat] = useState(invoice ? String(Number(invoice.vat_rate)) : (pre?.vat_rate ?? "21"));
  const [wh, setWh] = useState(invoice && invoice.direction === "issued" ? String(Number(invoice.withholding_rate ?? 0)) : (pre?.withholding_rate ?? "0"));
  const [expenseWh, setExpenseWh] = useState(
    invoice && invoice.direction === "received" && Number(invoice.withholding_cents) !== 0 && invoice.withholding_kind ? invoice.withholding_kind + ":" + Number(invoice.withholding_rate ?? 0) : (pre?.expense_withholding ?? "0"),
  );
  const [deductibility, setDeductibility] = useState(invoice && invoice.direction === "received" ? invoice.deductibility : "pending_review");
  const [share, setShare] = useState(invoice?.deductible_share != null ? String(Number(invoice.deductible_share)) : "");
  const [shareIva, setShareIva] = useState(invoice?.deductible_share_iva != null ? String(Number(invoice.deductible_share_iva)) : "");
  const [category, setCategory] = useState(invoice?.category ?? pre?.category ?? "otros");
  const [payment, setPayment] = useState<string>(invoice?.payment_status && invoice.payment_status !== "unknown" ? invoice.payment_status : invoice || pre ? "unknown" : "paid");
  const b = parseEsNumber(base) ?? 0;
  const vatAmount = (b * Number(vat)) / 100;
  const [expenseKind, expenseRate] = expenseWh === "0" ? ["", 0] : [expenseWh.split(":")[0], Number(expenseWh.split(":")[1])];
  const whRate = direction === "issued" ? Number(wh) : expenseRate;
  const whAmount = (b * whRate) / 100;
  const total = b + vatAmount - whAmount;
  const err = (k: string) => state.errors?.[k] && <p className="campo-error" id={k + "-error"}>{state.errors[k]}</p>;
  // Campos leídos con IA que conviene revisar: anillo de color, texto con el motivo y aria-describedby.
  const hintOf = (f: FormField) => review?.hints[f];
  const ring = (f: FormField) => {
    const h = hintOf(f);
    return h ? RING[h.level] : "";
  };
  const hintEl = (f: FormField) => {
    const h = hintOf(f);
    if (!h) return null;
    return (
      <p id={f + "-ia"} className={"mt-1 text-sm font-medium " + HINT_TEXT[h.level]} data-testid={"hint-" + f}>
        {h.level === "low" ? "Revisa: " : "Comprueba: "}
        {h.text}
      </p>
    );
  };
  const describedBy = (f: FormField, ...ids: Array<string | false | undefined>) => {
    const all = [...ids.filter(Boolean), hintOf(f) ? f + "-ia" : null].filter(Boolean);
    return all.length ? all.join(" ") : undefined;
  };
  const selectHint = (f: FormField, fallback?: ReactNode): ReactNode => {
    const h = hintOf(f);
    if (!h) return fallback;
    return (
      <span className={"font-medium " + HINT_TEXT[h.level]} data-testid={"hint-" + f}>
        {h.level === "low" ? "Revisa: " : "Comprueba: "}
        {h.text}
      </span>
    );
  };
  const suggestion = direction === "received" ? suggestions[category] : undefined;
  const useSuggestion = () => {
    if (!suggestion || suggestion.irpfPercentage === null) return;
    const irpf = suggestion.irpfPercentage;
    if (irpf >= 100) {
      setDeductibility("deductible");
      setShare("");
    } else if (irpf <= 0) {
      setDeductibility("not_deductible");
      setShare("");
    } else {
      setDeductibility("partial");
      setShare(String(irpf));
    }
    // El IVA puede deducirse en otro porcentaje (vehículo de uso mixto: 0 % de IRPF y 50 % de IVA).
    setShareIva(suggestion.ivaPercentage !== null && suggestion.ivaPercentage !== irpf ? String(suggestion.ivaPercentage) : "");
  };

  return (
    <form action={action} className="space-y-6" noValidate={false}>
      {editing && <input type="hidden" name="id" value={invoice!.id} />}
      {review && Object.entries(review.hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      {editing ? (
        <>
          <input type="hidden" name="direction" value={direction} />
          <p className="text-[0.95rem] text-tinta-2">{direction === "issued" ? "Ingreso (factura emitida)" : "Gasto (factura recibida)"}. No se puede cambiar el tipo de un movimiento: si te equivocaste, anúlalo y créalo de nuevo.</p>
        </>
      ) : (
        <fieldset>
          <legend className="campo-etiqueta">¿Qué vas a registrar?</legend>
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-linea-suave p-1 sm:inline-grid sm:grid-cols-[auto_auto]">
            {(["issued", "received"] as const).map((d) => (
              <label key={d} className={"flex min-h-11 cursor-pointer items-center justify-center rounded-lg px-4 text-center text-[0.95rem] font-semibold transition-colors has-[:focus-visible]:outline has-[:focus-visible]:outline-[3px] has-[:focus-visible]:outline-cuadra " + (direction === d ? "bg-blanco text-cuadra-oscuro shadow-[0_1px_3px_rgba(20,35,31,0.15)]" : "text-tinta-2 hover:text-tinta")}>
                <input type="radio" name="direction" value={d} className="sr-only" checked={direction === d} onChange={() => setDirection(d)} />
                {d === "issued" ? "Ingreso (factura emitida)" : "Gasto (factura recibida)"}
              </label>
            ))}
          </div>
        </fieldset>
      )}

      <div className="grid gap-x-5 gap-y-4 sm:grid-cols-2">
        <div>
          <label htmlFor="issue_date" className="campo-etiqueta">Fecha de la factura</label>
          <input id="issue_date" name="issue_date" type="date" required className={"campo" + ring("issue_date")} defaultValue={invoice?.issue_date ?? pre?.issue_date ?? madridIso()} aria-invalid={Boolean(state.errors?.issue_date)} aria-describedby={describedBy("issue_date", state.errors?.issue_date && "issue_date-error")} />
          {hintEl("issue_date")}
          {err("issue_date")}
        </div>
        {direction === "issued" ? (
          <>
            <div>
              <label htmlFor="series" className="campo-etiqueta">Serie <span className="campo-opcional">(opcional)</span></label>
              <input id="series" name="series" className="campo" maxLength={20} autoComplete="off" defaultValue={invoice?.series ?? ""} aria-describedby="series-ayuda" />
              <p id="series-ayuda" className="campo-ayuda">Por ejemplo «A» o «2026». Cada serie lleva su propia numeración correlativa.</p>
            </div>
            <div>
              <label htmlFor="number" className="campo-etiqueta">Número de factura <span className="campo-opcional">(opcional)</span></label>
              <input id="number" name="number" className={"campo" + ring("number")} maxLength={60} autoComplete="off" defaultValue={invoice?.number ?? pre?.number ?? ""} aria-describedby={describedBy("number", "number-ayuda")} />
              <p id="number-ayuda" className="campo-ayuda">Avisamos si hay saltos o números repetidos en la serie.</p>
              {hintEl("number")}
            </div>
          </>
        ) : (
          <div>
            <label htmlFor="number" className="campo-etiqueta">Número de factura <span className="campo-opcional">(opcional)</span></label>
            <input id="number" name="number" className={"campo" + ring("number")} maxLength={60} autoComplete="off" defaultValue={invoice?.number ?? pre?.number ?? ""} aria-describedby={describedBy("number")} />
            {hintEl("number")}
          </div>
        )}
        <div>
          <label htmlFor="counterparty_name" className="campo-etiqueta">{direction === "issued" ? "Cliente" : "Proveedor"} <span className="campo-opcional">(opcional)</span></label>
          <input id="counterparty_name" name="counterparty_name" className={"campo" + ring("counterparty_name")} maxLength={160} autoComplete="off" defaultValue={invoice?.counterparty_name ?? pre?.counterparty_name ?? ""} aria-describedby={describedBy("counterparty_name")} />
          {hintEl("counterparty_name")}
        </div>
        <div>
          <label htmlFor="counterparty_tax_id" className="campo-etiqueta">NIF o CIF <span className="campo-opcional">(opcional)</span></label>
          <input id="counterparty_tax_id" name="counterparty_tax_id" className={"campo" + ring("counterparty_tax_id")} autoCapitalize="characters" maxLength={20} autoComplete="off" aria-describedby={describedBy("counterparty_tax_id", "nif-ayuda")} defaultValue={invoice?.counterparty_tax_id ?? pre?.counterparty_tax_id ?? ""} />
          <p id="nif-ayuda" className="campo-ayuda">Si lo indicas, aparece en tus libros registro{direction === "received" ? " y cuenta al contar perceptores en los modelos 111 y 115" : ""}.</p>
          {hintEl("counterparty_tax_id")}
        </div>
        <div className="sm:col-span-2">
          <label htmlFor="concept" className="campo-etiqueta">Concepto <span className="campo-opcional">(opcional)</span></label>
          <input id="concept" name="concept" className="campo" maxLength={200} defaultValue={invoice?.concept ?? pre?.concept ?? ""} />
        </div>
      </div>

      <div className="grid gap-x-5 gap-y-4 sm:grid-cols-3">
        <div>
          <label htmlFor="base" className="campo-etiqueta">Base imponible (sin IVA)</label>
          <input id="base" name="base" inputMode="decimal" required className={"campo cifra-tab" + ring("base")} value={base} onChange={(e) => setBase(e.target.value)} placeholder="1.250,50" aria-describedby={describedBy("base", "base-ayuda", state.errors?.base && "base-error")} aria-invalid={Boolean(state.errors?.base)} />
          <p id="base-ayuda" className="campo-ayuda">Importe en euros, sin el IVA.</p>
          {hintEl("base")}
          {err("base")}
        </div>
        <PremiumSelect name="vat_rate" label="IVA" options={VAT} value={vat} onChange={setVat} hint={selectHint("vat_rate")} />
        {direction === "issued" ? (
          <PremiumSelect name="withholding_rate" label="Retención de IRPF" options={WITHHOLDING} value={wh} onChange={setWh} hint={selectHint("withholding", "Si tu cliente te retiene, indícalo aquí.")} />
        ) : (
          <>
            <PremiumSelect label="Retención que practicas" options={EXPENSE_WITHHOLDING} value={expenseWh} onChange={setExpenseWh} hint={selectHint("withholding", "Solo si pagas a un profesional o alquilas un local con retención: la ingresarás en el 111 o el 115.")} error={state.errors?.withholding_kind ?? state.errors?.withholding_rate} />
            <input type="hidden" name="withholding_rate" value={String(whRate)} />
            {expenseKind && <input type="hidden" name="withholding_kind" value={expenseKind} />}
          </>
        )}
      </div>

      {direction === "issued" && (
        <div className="grid gap-x-5 gap-y-4 sm:grid-cols-2">
          <PremiumSelect name="payment_status" label="Estado de cobro" options={PAYMENT} value={payment} onChange={setPayment} hint="Si aún no te han pagado, el IVA se ingresa igualmente en el trimestre de la factura." />
          {payment === "pending" && (
            <div>
              <label htmlFor="due_date" className="campo-etiqueta">Vencimiento <span className="campo-opcional">(opcional)</span></label>
              <input id="due_date" name="due_date" type="date" className="campo" defaultValue={invoice?.due_date ?? pre?.due_date ?? ""} aria-describedby={state.errors?.due_date ? "due_date-ayuda due_date-error" : "due_date-ayuda"} aria-invalid={Boolean(state.errors?.due_date)} />
              <p id="due_date-ayuda" className="campo-ayuda">Con fecha, te avisamos cuando venza sin cobrar.</p>
              {err("due_date")}
            </div>
          )}
        </div>
      )}

      {direction === "received" && (
        <div className="space-y-4">
          <div className="grid gap-x-5 gap-y-4 sm:grid-cols-2">
            <PremiumSelect name="category" label="Categoría del gasto" options={EXPENSE_CATEGORIES.map(([value, label]) => ({ value, label }))} value={category} onChange={setCategory} hint={selectHint("category")} />
            <PremiumSelect name="deductibility" label="¿Es deducible?" options={DEDUCTIBLE} value={deductibility} onChange={setDeductibility} hint="Si no estás seguro, no contará como deducible hasta que lo revises." />
            {deductibility === "partial" && (
              <div>
                <label htmlFor="deductible_share" className="campo-etiqueta">Porcentaje para la actividad</label>
                <div className="flex items-center gap-2">
                  <input id="deductible_share" name="deductible_share" type="number" inputMode="decimal" min={0.01} max={99.99} step={0.01} required className="campo w-28" value={share} onChange={(e) => setShare(e.target.value)} aria-describedby={state.errors?.deductible_share ? "deductible_share-help deductible_share-error" : "deductible_share-help"} aria-invalid={Boolean(state.errors?.deductible_share)} />
                  <span aria-hidden>%</span>
                </div>
                <p id="deductible_share-help" className="campo-ayuda">Por ejemplo, 50 si usas el teléfono a medias para trabajo y para ti.</p>
                {err("deductible_share")}
              </div>
            )}
            {deductibility !== "pending_review" && (
              <div>
                <label htmlFor="deductible_share_iva" className="campo-etiqueta">IVA deducible (%) <span className="campo-opcional">(solo si es distinto)</span></label>
                <div className="flex items-center gap-2">
                  <input id="deductible_share_iva" name="deductible_share_iva" type="number" inputMode="decimal" min={0} max={100} step={0.01} className="campo w-28" value={shareIva} onChange={(e) => setShareIva(e.target.value)} aria-describedby={state.errors?.deductible_share_iva ? "deductible_share_iva-help deductible_share_iva-error" : "deductible_share_iva-help"} aria-invalid={Boolean(state.errors?.deductible_share_iva)} />
                  <span aria-hidden>%</span>
                </div>
                <p id="deductible_share_iva-help" className="campo-ayuda">Déjalo vacío si el IVA se deduce en el mismo porcentaje. Un vehículo de uso mixto, por ejemplo, no deduce IRPF pero sí el 50 % del IVA.</p>
                {err("deductible_share_iva")}
              </div>
            )}
          </div>
          <div className="grid gap-x-5 gap-y-4 sm:grid-cols-2">
            <PremiumSelect name="payment_status" label="Estado de pago" options={PAYMENT_EXPENSE} value={payment} onChange={setPayment} hint="Si aún no has pagado esta factura, la verás en «Pendientes de pago» del resumen. El IVA se deduce igualmente en el trimestre de la factura." />
            {payment === "pending" && (
              <div>
                <label htmlFor="due_date" className="campo-etiqueta">Vencimiento <span className="campo-opcional">(opcional)</span></label>
                <input id="due_date" name="due_date" type="date" className="campo" defaultValue={invoice?.due_date ?? pre?.due_date ?? ""} aria-describedby={state.errors?.due_date ? "due_date-ayuda due_date-error" : "due_date-ayuda"} aria-invalid={Boolean(state.errors?.due_date)} />
                <p id="due_date-ayuda" className="campo-ayuda">Con fecha, te avisamos cuando se acerque o venza sin pagar.</p>
                {err("due_date")}
              </div>
            )}
          </div>
          {expenseKind && payment !== "pending" && (
            <div className="max-w-xs">
              <label htmlFor="payment_date" className="campo-etiqueta">Fecha de pago <span className="campo-opcional">(recomendada)</span></label>
              <input id="payment_date" name="payment_date" type="date" className="campo" defaultValue={invoice?.payment_date ?? ""} aria-describedby="payment_date-help" />
              <p id="payment_date-help" className="campo-ayuda">La retención cuenta en el trimestre en que pagas la factura (art. 78.1 del Reglamento del IRPF). Sin fecha, se usa la de la factura y te lo avisamos.</p>
              {err("payment_date")}
            </div>
          )}
          {suggestion && suggestion.status !== "review" && suggestion.irpfPercentage !== null && (
            <div className="rounded-xl border border-cuadra/25 bg-cuadra-claro/60 p-4 text-[0.95rem]" data-testid="deductibility-suggestion">
              <p className="font-semibold">
                Sugerencia: IRPF {suggestion.irpfPercentage.toLocaleString("es-ES")} %
                {suggestion.ivaPercentage !== null && suggestion.ivaPercentage !== suggestion.irpfPercentage ? " · IVA " + suggestion.ivaPercentage.toLocaleString("es-ES") + " %" : ""}
              </p>
              <p className="mt-1 text-tinta-2">{suggestion.reason}</p>
              {suggestion.caution && <p className="mt-2 rounded-lg border border-hacienda/40 bg-hacienda-claro p-3 text-sm text-tinta" data-testid="suggestion-caution"><strong>Antes de aplicarla:</strong> {suggestion.caution}</p>}
              {suggestion.citations.length > 0 && <p className="mt-1 text-sm text-tinta-3">{suggestion.citations.map((c) => c.reference).filter(Boolean).join(" · ")}</p>}
              <button type="button" onClick={useSuggestion} className="btn btn-secundario mt-3">Usar esta sugerencia</button>
            </div>
          )}
          {suggestion && (suggestion.status === "review" || suggestion.irpfPercentage === null) && (
            <div className="rounded-xl border border-linea bg-papel p-4 text-[0.95rem] text-tinta-2" data-testid="deductibility-suggestion">
              <p>{suggestion.reason}</p>
              {suggestion.caution && <p className="mt-2 rounded-lg border border-hacienda/40 bg-hacienda-claro p-3 text-sm text-tinta" data-testid="suggestion-caution"><strong>Atención:</strong> {suggestion.caution}</p>}
            </div>
          )}
        </div>
      )}

      {review?.extra}

      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-linea bg-linea sm:grid-cols-4" aria-live="polite" aria-label="Importes de la factura">
        {[
          ["Base", formatMoney(b)],
          ["IVA (" + vat + " %)", formatMoney(vatAmount)],
          ["Retención", "− " + formatMoney(whAmount)],
          ["Total de la factura", formatMoney(total)],
        ].map(([k, v], i) => (
          <div key={k} className={"min-w-0 bg-blanco p-3 " + (i === 3 ? "bg-cuadra-claro/50" : "")}>
            <dt className="text-xs font-medium uppercase tracking-wide text-tinta-2">{k}</dt>
            <dd className={"cifra romper mt-0.5 " + (i === 3 ? "text-lg font-[750] text-cuadra-oscuro" : "font-semibold")}>{v}</dd>
          </div>
        ))}
      </dl>

      {state.message && <Alert tone={state.ok ? "success" : "error"}>{state.message}</Alert>}
      <button className="btn btn-primario w-full sm:w-auto" disabled={pending} aria-busy={pending}>
        {pending ? "Guardando…" : review ? review.submitLabel : editing ? "Guardar cambios" : direction === "issued" ? "Guardar ingreso" : "Guardar gasto"}
      </button>
    </form>
  );
}
