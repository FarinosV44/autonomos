"use client";

import { useActionState, useState } from "react";
import { parseEsNumber } from "@/lib/es-number";
import { invoiceAmounts, toCents } from "@/lib/invoice-row";
import { CERTIFICATE_SETTINGS_PATH, ISSUE_MIN_DATE, ZERO_RATE_OPTIONS, type IssueState } from "@/lib/issue-invoice";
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

/**
 * Formulario de emisión de una factura con VERI*FACTU (/app/facturas/emitir/). Mismos campos y cálculo que el alta de un ingreso
 * (InvoiceForm, invoiceAmounts), más lo que exige el registro: cliente con NIF, descripción y, con IVA 0 %, exenta o no sujeta.
 * El número NO se escribe: se reserva al emitir (correlativo por serie y año). Con `blocked`, el botón queda desactivado y la
 * página explica arriba por qué (sin certificado válido, sin NIF en el perfil…).
 */
export function IssueInvoiceForm({ action, today, blocked = false }: { action: (prev: IssueState, form: FormData) => Promise<IssueState>; today: string; blocked?: boolean }) {
  const [state, formAction, pending] = useActionState<IssueState, FormData>(action, { ok: false });
  const [base, setBase] = useState("");
  const [vat, setVat] = useState("21");
  const [wh, setWh] = useState("0");
  const [zero, setZero] = useState("");
  const [payment, setPayment] = useState("pending");
  const a = invoiceAmounts({ direction: "issued", base_cents: toCents(parseEsNumber(base) ?? 0), vat_rate: Number(vat), withholding_rate: Number(wh), withholding_kind: null });
  const e = state.errors ?? {};
  const err = (k: string) => e[k] && <p className="campo-error" id={k + "-error"}>{e[k]}</p>;
  const desc = (...ids: Array<string | false | undefined>) => ids.filter(Boolean).join(" ") || undefined;
  const certLink = state.code === "issuer_unverified" || state.code === "certificate_expired" || state.code === "certificate_mismatch";

  return (
    <form action={formAction} className="space-y-6" data-testid="issue-form">
      <fieldset className="space-y-4">
        <legend className="text-lg font-[700]">Factura</legend>
        <div className="grid gap-x-5 gap-y-4 sm:grid-cols-3">
          <div>
            <label htmlFor="series" className="campo-etiqueta">Serie <span className="campo-opcional">(opcional)</span></label>
            <input id="series" name="series" className="campo" maxLength={20} autoComplete="off" aria-invalid={Boolean(e.series)} aria-describedby={desc("series-ayuda", e.series && "series-error")} />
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
            <input id="issue_date" name="issue_date" type="date" required min={ISSUE_MIN_DATE} max={today} defaultValue={today} className="campo" aria-invalid={Boolean(e.issue_date)} aria-describedby={desc(e.issue_date && "issue_date-error")} />
            {err("issue_date")}
          </div>
        </div>
      </fieldset>

      <fieldset className="space-y-4">
        <legend className="text-lg font-[700]">Cliente</legend>
        <div className="grid gap-x-5 gap-y-4 sm:grid-cols-2">
          <div>
            <label htmlFor="counterparty_name" className="campo-etiqueta">Nombre o razón social</label>
            <input id="counterparty_name" name="counterparty_name" required maxLength={120} autoComplete="off" className="campo" aria-invalid={Boolean(e.counterparty_name)} aria-describedby={desc(e.counterparty_name && "counterparty_name-error")} />
            {err("counterparty_name")}
          </div>
          <div>
            <label htmlFor="counterparty_tax_id" className="campo-etiqueta">NIF</label>
            <input id="counterparty_tax_id" name="counterparty_tax_id" required maxLength={20} autoComplete="off" autoCapitalize="characters" className="campo" aria-invalid={Boolean(e.counterparty_tax_id)} aria-describedby={desc("nif-ayuda", e.counterparty_tax_id && "counterparty_tax_id-error")} />
            <p id="nif-ayuda" className="campo-ayuda">NIF español del cliente. Comprobamos la letra o el dígito de control.</p>
            {err("counterparty_tax_id")}
          </div>
        </div>
      </fieldset>

      <fieldset className="space-y-4">
        <legend className="text-lg font-[700]">Operación e importes</legend>
        <div>
          <label htmlFor="concept" className="campo-etiqueta">Descripción</label>
          <textarea id="concept" name="concept" required maxLength={500} rows={3} className="campo" aria-invalid={Boolean(e.concept)} aria-describedby={desc("concept-ayuda", e.concept && "concept-error")} />
          <p id="concept-ayuda" className="campo-ayuda">Qué has vendido o qué servicio has prestado. Sale en la factura y en su registro (hasta 500 caracteres).</p>
          {err("concept")}
        </div>
        <div className="grid gap-x-5 gap-y-4 sm:grid-cols-3">
          <div>
            <label htmlFor="base" className="campo-etiqueta">Base imponible (sin IVA)</label>
            <input id="base" name="base" inputMode="decimal" required className="campo cifra-tab" value={base} onChange={(ev) => setBase(ev.target.value)} placeholder="1.250,50" aria-invalid={Boolean(e.base)} aria-describedby={desc("base-ayuda", e.base && "base-error")} />
            <p id="base-ayuda" className="campo-ayuda">Importe en euros, sin el IVA.</p>
            {err("base")}
          </div>
          <PremiumSelect name="vat_rate" label="IVA" options={VAT} value={vat} onChange={setVat} error={e.vat_rate} />
          <PremiumSelect name="withholding_rate" label="Retención de IRPF" options={WITHHOLDING} value={wh} onChange={setWh} hint="Si tu cliente es empresa o profesional y te retiene, indícalo." error={e.withholding_rate} />
        </div>
        {vat === "0" && (
          <PremiumSelect name="zero_rate" label="¿Por qué no lleva IVA?" options={ZERO_RATE_OPTIONS.map((o) => ({ value: o.value, label: o.label }))} value={zero} onChange={setZero} placeholder="Elige exenta o no sujeta" hint="La factura tiene que decir por qué no lleva IVA." error={e.zero_rate} />
        )}
        <div className="grid gap-x-5 gap-y-4 sm:grid-cols-2">
          <PremiumSelect name="payment_status" label="Estado de cobro" options={PAYMENT} value={payment} onChange={setPayment} />
          {payment === "pending" && (
            <div>
              <label htmlFor="due_date" className="campo-etiqueta">Vencimiento <span className="campo-opcional">(opcional)</span></label>
              <input id="due_date" name="due_date" type="date" className="campo" aria-invalid={Boolean(e.due_date)} aria-describedby={desc(e.due_date && "due_date-error")} />
              {err("due_date")}
            </div>
          )}
        </div>
      </fieldset>

      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-linea bg-linea sm:grid-cols-4" aria-live="polite" aria-label="Importes de la factura">
        {[
          ["Base", formatMoney(a.base / 100)],
          ["IVA (" + vat + " %)", formatMoney(a.vat / 100)],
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
        </Alert>
      )}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <button className="btn btn-primario w-full sm:w-auto" disabled={blocked || pending} aria-busy={pending} aria-describedby={blocked ? "emitir-bloqueado" : "emitir-ayuda"}>
          {pending ? "Emitiendo…" : "Emitir y registrar factura"}
        </button>
        {blocked ? (
          <p id="emitir-bloqueado" className="text-sm text-tinta-2">No puedes emitir todavía: mira el aviso de arriba.</p>
        ) : (
          <p id="emitir-ayuda" className="text-sm text-tinta-2">Al emitir se reserva el número y se genera el registro VERI*FACTU. Después no se puede cambiar: solo anular.</p>
        )}
      </div>
    </form>
  );
}
