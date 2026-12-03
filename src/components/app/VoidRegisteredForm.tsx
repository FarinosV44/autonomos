"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import type { IssueState } from "@/lib/issue-invoice";
import { Alert } from "./ui/Alert";

/**
 * Anulación de una factura registrada con confirmación EN LA PÁGINA (no un confirm() del navegador): «Anular» abre un paso de
 * confirmación con el foco en él; «Sí, anular» envía (con confirmar=si, que la acción exige) y «Cancelar» vuelve atrás y
 * devuelve el foco al botón. Esc también cancela.
 */
export function VoidRegisteredForm({ invoiceId, numSerie, action }: { invoiceId: string; numSerie: string; action: (prev: IssueState, form: FormData) => Promise<IssueState> }) {
  const [state, formAction, pending] = useActionState<IssueState, FormData>(action, { ok: false });
  const [confirming, setConfirming] = useState(false);
  const confirmRef = useRef<HTMLDivElement>(null);
  const openRef = useRef<HTMLButtonElement>(null);
  const wasConfirming = useRef(false);

  useEffect(() => {
    if (confirming) confirmRef.current?.focus();
    else if (wasConfirming.current) openRef.current?.focus();
    wasConfirming.current = confirming;
  }, [confirming]);

  if (!confirming) {
    return (
      <div className="space-y-3">
        {state.message && <Alert tone="error" testId="void-message">{state.message}</Alert>}
        <button ref={openRef} type="button" className="btn btn-secundario" onClick={() => setConfirming(true)} data-testid="void-open">
          Anular factura
        </button>
      </div>
    );
  }

  return (
    <form action={formAction} className="space-y-3">
      <input type="hidden" name="id" value={invoiceId} />
      <input type="hidden" name="confirmar" value="si" />
      <div
        ref={confirmRef}
        tabIndex={-1}
        role="group"
        aria-labelledby="void-confirm-title"
        aria-describedby="void-confirm-body"
        className="rounded-xl border border-aviso/35 bg-aviso-claro p-4 outline-none focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-cuadra"
        onKeyDown={(e) => {
          if (e.key === "Escape") setConfirming(false);
        }}
        data-testid="void-confirm"
      >
        <p id="void-confirm-title" className="font-semibold">¿Anular la factura {numSerie}?</p>
        <p id="void-confirm-body" className="mt-1 text-[0.95rem] text-tinta-2">
          Se genera un registro de anulación encadenado que se envía a la AEAT. La factura deja de contar en tus impuestos y su número no se puede volver a usar. No se puede deshacer.
        </p>
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <button className="btn btn-primario" disabled={pending} aria-busy={pending} data-testid="void-confirm-yes">
            {pending ? "Anulando…" : "Sí, anular la factura"}
          </button>
          <button type="button" className="btn btn-secundario" onClick={() => setConfirming(false)} disabled={pending}>
            Cancelar
          </button>
        </div>
      </div>
      {state.message && <Alert tone="error" testId="void-message">{state.message}</Alert>}
    </form>
  );
}
