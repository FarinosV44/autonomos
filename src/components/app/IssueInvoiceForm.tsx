"use client";

import { useActionState, useState } from "react";
import { parseEsNumber } from "@/lib/es-number";
import { invoiceAmounts, lineBaseCents, toCents } from "@/lib/invoice-row";
import { CERTIFICATE_SETTINGS_PATH, CONCEPT_MAX_LINES, ISSUE_MIN_DATE, ZERO_RATE_OPTIONS, type IssueState } from "@/lib/issue-invoice";
import { Alert } from "./ui/Alert";
import { AppLink } from "./ui/AppLink";
import { formatMoney } from "./ui/money";
import { PremiumSelect } from "./ui/PremiumSelect";

const VAT = ["21", "10", "4", "0"].map((r) => ({ value: r, label: r + " %" }));
const WITHHOLDING = ["0", "7", "15", "19"].map((r) => ({ value: r, label: r === "0" ? "Sin retención" : r + " %" }));
const PAYMENT = [
  { value: "pending", label: "Pendiente de cobro" },
  { value: "paid", label: "Cobrada" },
  { value: "unknown", label: "No lo sé" },
];

type Fields = {
  series: string;
  issue_date: string;
  operation_date: string;
  issuer_address: string;
  counterparty_name: string;
  counterparty_tax_id: string;
  counterparty_address: string;
  concept: string;
  quantity: string;
  unit_price: string;
  vat_rate: string;
  withholding_rate: string;
  zero_rate: string;
  payment_status: string;
  due_date: string;
};

const newToken = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : "");

/**
 * Formulario de emisión de una factura con VERI*FACTU (/app/facturas/emitir/). Pide lo que exige el art. 6.1 del Reglamento de
 * facturación (RD 1619/2012): domicilio del emisor y del cliente, NIF del cliente, descripción, cantidad y precio unitario, tipo
 * de IVA y, si difiere de la expedición, la fecha de la operación. Con IVA 0 %, exenta o no sujeta. Mismo cálculo que el alta
 * de un ingreso (invoiceAmounts) sobre la base cantidad × precio (lineBaseCents).
 *
 * Todos los campos son CONTROLADOS: React 19 vacía los no controlados tras cada acción y, tras un error, el usuario perdería lo
 * escrito. El número NO se escribe: issue_invoice lo asigna al emitir. `request_id` (oculto) evita el doble envío: la base de
 * datos devuelve la misma factura si llega dos veces; se renueva tras cada respuesta para que el siguiente intento sea otro.
 * Con `blocked`, el botón queda desactivado y la página explica arriba por qué.
 */
export function IssueInvoiceForm({
  action,
  today,
  requestId,
  issuerAddress = "",
  blocked = false,
}: {
  action: (prev: IssueState, form: FormData) => Promise<IssueState>;
  today: string;
  requestId: string;
  issuerAddress?: string;
  blocked?: boolean;
}) {
  const [state, formAction, pending] = useActionState<IssueState, FormData>(action, { ok: false });
  const [f, setF] = useState<Fields>({
    series: "", issue_date: today, operation_date: "", issuer_address: issuerAddress, counterparty_name: "", counterparty_tax_id: "", counterparty_address: "",
    concept: "", quantity: "1", unit_price: "", vat_rate: "21", withholding_rate: "0", zero_rate: "", payment_status: "pending", due_date: "",
  });
  const [token, setToken] = useState(requestId);
  const [seen, setSeen] = useState(state);
  if (seen !== state) {
    // Respuesta nueva: el próximo envío es otro intento (otra factura si el anterior no la creó o la anuló).
    setSeen(state);
    setToken(newToken() || requestId);
  }
  const set = (k: keyof Fields) => (v: string) => setF((p) => ({ ...p, [k]: v }));
  const on = (k: keyof Fields) => ({ name: k, id: k, value: f[k], onChange: (ev: { target: { value: string } }) => set(k)(ev.target.value) });

  const qty = parseEsNumber(f.quantity) ?? 0;
  const base = lineBaseCents(qty > 0 ? qty : 0, toCents(parseEsNumber(f.unit_price) ?? 0));
  const a = invoiceAmounts({ direction: "issued", base_cents: base, vat_rate: Number(f.vat_rate), withholding_rate: Number(f.withholding_rate), withholding_kind: null });
  const e = state.errors ?? {};
  const err = (k: string) => e[k] && <p className="campo-error" id={k + "-error"}>{e[k]}</p>;
  const desc = (...ids: Array<string | false | undefined>) => ids.filter(Boolean).join(" ") || undefined;
  const inv = (k: string) => ({ "aria-invalid": Boolean(e[k]) });
  const certLink = state.code === "issuer_unverified" || state.code === "certificate_expired" || state.code === "certificate_mismatch";

  return (
    <form action={formAction} className="space-y-6" data-testid="issue-form">
      <input type="hidden" name="request_id" value={token} />
      <fieldset className="space-y-4">
        <legend className="text-lg font-[700]">Factura</legend>
        <div className="grid gap-x-5 gap-y-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label htmlFor="series" className="campo-etiqueta">Serie <span className="campo-opcional">(opcional)</span></label>
            <input {...on("series")} className="campo" maxLength={20} autoComplete="off" {...inv("series")} aria-describedby={desc("series-ayuda", e.series && "series-error")} />
            <p id="series-ayuda" className="campo-ayuda">Por ejemplo «A». Sin guiones.</p>
            {err("series")}
          </div>
          <div>
            <p className="campo-etiqueta">Número</p>
            <p className="flex min-h-12 items-center rounded-[var(--radius-md)] border border-dashed border-linea bg-papel px-3.5 text-tinta-2" data-testid="numero-auto">
              Se asigna al emitir
            </p>
            <p className="campo-ayuda">El siguiente de la serie en el año, sin saltos (p. ej. 2026-0007).</p>
          </div>
          <div>
            <label htmlFor="issue_date" className="campo-etiqueta">Fecha de expedición</label>
            <input {...on("issue_date")} type="date" required min={ISSUE_MIN_DATE} max={today} className="campo" {...inv("issue_date")} aria-describedby={desc(e.issue_date && "issue_date-error")} />
            {err("issue_date")}
          </div>
          <div>
            <label htmlFor="operation_date" className="campo-etiqueta">Fecha de la operación <span className="campo-opcional">(si es otra)</span></label>
            <input {...on("operation_date")} type="date" max={today} className="campo" {...inv("operation_date")} aria-describedby={desc("operation_date-ayuda", e.operation_date && "operation_date-error")} />
            <p id="operation_date-ayuda" className="campo-ayuda">Solo si prestaste el servicio o entregaste el bien otro día.</p>
            {err("operation_date")}
          </div>
        </div>
      </fieldset>

      <fieldset className="space-y-4">
        <legend className="text-lg font-[700]">Tus datos</legend>
        <div>
          <label htmlFor="issuer_address" className="campo-etiqueta">Tu domicilio fiscal</label>
          <input {...on("issuer_address")} required maxLength={200} autoComplete="street-address" className="campo" {...inv("issuer_address")} aria-describedby={desc("issuer_address-ayuda", e.issuer_address && "issuer_address-error")} />
          <p id="issuer_address-ayuda" className="campo-ayuda">Calle, número, código postal y municipio. Sale en cada factura; lo guardamos para la próxima.</p>
          {err("issuer_address")}
        </div>
      </fieldset>

      <fieldset className="space-y-4">
        <legend className="text-lg font-[700]">Cliente</legend>
        <div className="grid gap-x-5 gap-y-4 sm:grid-cols-2">
          <div>
            <label htmlFor="counterparty_name" className="campo-etiqueta">Nombre o razón social</label>
            <input {...on("counterparty_name")} required maxLength={120} autoComplete="off" className="campo" {...inv("counterparty_name")} aria-describedby={desc(e.counterparty_name && "counterparty_name-error")} />
            {err("counterparty_name")}
          </div>
          <div>
            <label htmlFor="counterparty_tax_id" className="campo-etiqueta">NIF</label>
            <input {...on("counterparty_tax_id")} required maxLength={20} autoComplete="off" autoCapitalize="characters" className="campo" {...inv("counterparty_tax_id")} aria-describedby={desc("nif-ayuda", e.counterparty_tax_id && "counterparty_tax_id-error")} />
            <p id="nif-ayuda" className="campo-ayuda">NIF español del cliente. Comprobamos la letra o el dígito de control.</p>
            {err("counterparty_tax_id")}
          </div>
        </div>
        <div>
          <label htmlFor="counterparty_address" className="campo-etiqueta">Domicilio del cliente</label>
          <input {...on("counterparty_address")} required maxLength={200} autoComplete="off" className="campo" {...inv("counterparty_address")} aria-describedby={desc(e.counterparty_address && "counterparty_address-error")} />
          {err("counterparty_address")}
        </div>
      </fieldset>

      <fieldset className="space-y-4">
        <legend className="text-lg font-[700]">Operación e importes</legend>
        <div>
          <label htmlFor="concept" className="campo-etiqueta">Descripción</label>
          <textarea {...on("concept")} required maxLength={500} rows={3} className="campo" {...inv("concept")} aria-describedby={desc("concept-ayuda", e.concept && "concept-error")} />
          <p id="concept-ayuda" className="campo-ayuda">Qué has vendido o qué servicio has prestado. Sale en la factura y en su registro (hasta 500 caracteres y {CONCEPT_MAX_LINES} líneas).</p>
          {err("concept")}
        </div>
        <div className="grid gap-x-5 gap-y-4 sm:grid-cols-2">
          <div>
            <label htmlFor="quantity" className="campo-etiqueta">Cantidad</label>
            <input {...on("quantity")} inputMode="decimal" required className="campo cifra-tab" {...inv("quantity")} aria-describedby={desc("quantity-ayuda", e.quantity && "quantity-error")} />
            <p id="quantity-ayuda" className="campo-ayuda">Unidades u horas (hasta tres decimales).</p>
            {err("quantity")}
          </div>
          <div>
            <label htmlFor="unit_price" className="campo-etiqueta">Precio unitario (sin IVA)</label>
            <input {...on("unit_price")} inputMode="decimal" required className="campo cifra-tab" placeholder="1.250,50" {...inv("unit_price")} aria-describedby={desc("unit_price-ayuda", e.unit_price && "unit_price-error")} />
            <p id="unit_price-ayuda" className="campo-ayuda">En euros. La base es cantidad × precio.</p>
            {err("unit_price")}
          </div>
        </div>
        <div className="grid gap-x-5 gap-y-4 sm:grid-cols-2">
          <PremiumSelect name="vat_rate" label="IVA" options={VAT} value={f.vat_rate} onChange={set("vat_rate")} error={e.vat_rate} />
          <PremiumSelect name="withholding_rate" label="Retención de IRPF" options={WITHHOLDING} value={f.withholding_rate} onChange={set("withholding_rate")} hint="Si tu cliente es empresa o profesional y te retiene, indícalo." error={e.withholding_rate} />
        </div>
        {f.vat_rate === "0" && (
          <PremiumSelect name="zero_rate" label="¿Por qué no lleva IVA?" options={ZERO_RATE_OPTIONS.map((o) => ({ value: o.value, label: o.label }))} value={f.zero_rate} onChange={set("zero_rate")} placeholder="Elige exenta o no sujeta" hint="La factura tiene que decir por qué no lleva IVA." error={e.zero_rate} />
        )}
        <div className="grid gap-x-5 gap-y-4 sm:grid-cols-2">
          <PremiumSelect name="payment_status" label="Estado de cobro" options={PAYMENT} value={f.payment_status} onChange={set("payment_status")} />
          {f.payment_status === "pending" && (
            <div>
              <label htmlFor="due_date" className="campo-etiqueta">Vencimiento <span className="campo-opcional">(opcional)</span></label>
              <input {...on("due_date")} type="date" className="campo" {...inv("due_date")} aria-describedby={desc(e.due_date && "due_date-error")} />
              {err("due_date")}
            </div>
          )}
        </div>
      </fieldset>

      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-linea bg-linea sm:grid-cols-4" aria-live="polite" aria-label="Importes de la factura">
        {[
          ["Base", formatMoney(a.base / 100)],
          ["IVA (" + f.vat_rate + " %)", formatMoney(a.vat / 100)],
          ["Retención", "− " + formatMoney(a.wh / 100)],
          ["Total a cobrar", formatMoney(a.total / 100)],
        ].map(([k, v], i) => (
          <div key={k} className={"min-w-0 bg-blanco p-3 " + (i === 3 ? "bg-cuadra-claro/50" : "")}>
            <dt className="text-xs font-medium uppercase tracking-wide text-tinta-2">{k}</dt>
            <dd className={"cifra romper mt-0.5 " + (i === 3 ? "text-lg font-[750] text-cuadra-oscuro" : "font-semibold")}>{v}</dd>
          </div>
        ))}
      </dl>

      {state.message && (
        <Alert tone={state.ok ? "success" : "error"} testId="issue-message">
          {state.message}
          {certLink && (
            <>
              {" "}
              <AppLink href={CERTIFICATE_SETTINGS_PATH} className="font-semibold underline underline-offset-2">Ir a Certificado y VeriFactu</AppLink>
            </>
          )}
          {state.invoiceId && (
            <>
              {" "}
              <AppLink href={`/app/facturas/${state.invoiceId}/`} className="font-semibold underline underline-offset-2">Ver la factura</AppLink>
            </>
          )}
        </Alert>
      )}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <button className="btn btn-primario w-full sm:w-auto" disabled={blocked || pending || !token} aria-busy={pending} aria-describedby={blocked ? "emitir-bloqueado" : "emitir-ayuda"}>
          {pending ? "Emitiendo…" : "Emitir y registrar factura"}
        </button>
        {blocked ? (
          <p id="emitir-bloqueado" className="text-sm text-tinta-2">No puedes emitir todavía: mira el aviso de arriba.</p>
        ) : (
          <p id="emitir-ayuda" className="text-sm text-tinta-2">Al emitir se asigna el número y se genera el registro VERI*FACTU. Después no se puede cambiar: solo anular.</p>
        )}
      </div>
    </form>
  );
}
