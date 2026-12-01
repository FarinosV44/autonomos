"use client";

import { useActionState, useState } from "react";
import { updateCollection, type EditState } from "@/app/app/facturas/actions";
import type { InvoiceRow } from "@/server/account";
import { Alert } from "./ui/Alert";
import { PremiumSelect } from "./ui/PremiumSelect";

const PAYMENT = [
  { value: "paid", label: "Cobrada" },
  { value: "pending", label: "Pendiente de cobro" },
  { value: "unknown", label: "No lo sé" },
];

/**
 * Datos de cobro de una factura emitida y confirmada: lo ÚNICO que se puede cambiar en ella (el resto exige una factura
 * rectificativa; así lo impone también la base de datos). Sirve igual si la factura forma parte de una cadena de registros.
 */
export function CollectionForm({ invoice }: { invoice: InvoiceRow }) {
  const [state, action, pending] = useActionState<EditState, FormData>(updateCollection, { ok: false });
  const [payment, setPayment] = useState<string>(invoice.payment_status ?? "unknown");
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="id" value={invoice.id} />
      <div className="grid gap-x-5 gap-y-4 sm:grid-cols-3">
        <PremiumSelect name="payment_status" label="Estado de cobro" options={PAYMENT} value={payment} onChange={setPayment} hint="Si aún no te han pagado, el IVA se ingresa igualmente en el trimestre de la factura." />
        <div>
          <label htmlFor="due_date" className="campo-etiqueta">Vencimiento <span className="campo-opcional">(opcional)</span></label>
          <input id="due_date" name="due_date" type="date" className="campo" min={invoice.issue_date} defaultValue={invoice.due_date ?? ""} />
        </div>
        {payment === "paid" && (
          <div>
            <label htmlFor="payment_date" className="campo-etiqueta">Fecha de cobro <span className="campo-opcional">(opcional)</span></label>
            <input id="payment_date" name="payment_date" type="date" className="campo" defaultValue={invoice.payment_date ?? ""} />
          </div>
        )}
      </div>
      {state.message && <Alert tone={state.ok ? "success" : "error"}>{state.message}</Alert>}
      <button className="btn btn-primario" disabled={pending} aria-busy={pending}>{pending ? "Guardando…" : "Guardar datos de cobro"}</button>
    </form>
  );
}
