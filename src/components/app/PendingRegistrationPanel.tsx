"use client";

import { useActionState, useEffect, useRef } from "react";
import type { IssueState } from "@/lib/issue-invoice";
import { Alert } from "./ui/Alert";
import { Card } from "./ui/Card";

/**
 * Factura emitida desde la app que todavía NO tiene registro VERI*FACTU (el registro falló de forma pasajera: red, base de datos,
 * cadena ocupada, certificado…). Conserva su número; «Reintentar el registro» vuelve a intentarlo (el registro es idempotente).
 * Si vuelve a fallar, el motivo aparece aquí y recibe el foco.
 */
export function PendingRegistrationPanel({ invoiceId, number, action }: { invoiceId: string; number: string; action: (prev: IssueState, form: FormData) => Promise<IssueState> }) {
  const [state, formAction, pending] = useActionState<IssueState, FormData>(action, { ok: false });
  const msgRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (state.message) msgRef.current?.focus();
  }, [state]);
  return (
    <Card title="Pendiente de registro en VERI*FACTU" description={`La factura ${number} está creada con su número, pero todavía no tiene registro.`} surface="amber" testId="pending-registration">
      <div className="space-y-3">
        <p className="text-[0.95rem] text-tinta-2">
          No la entregues al cliente hasta que esté registrada: entonces podrás descargarla en PDF con su código QR. Si el problema era el certificado o tus datos, corrígelo primero en Ajustes.
        </p>
        <form action={formAction}>
          <input type="hidden" name="id" value={invoiceId} />
          <button className="btn btn-primario" disabled={pending} aria-busy={pending} data-testid="retry-registration">
            {pending ? "Registrando…" : "Reintentar el registro"}
          </button>
        </form>
        {state.message && (
          <div ref={msgRef} tabIndex={-1} className="rounded-xl outline-none focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-cuadra">
            <Alert tone="error" testId="retry-message">{state.message}</Alert>
          </div>
        )}
      </div>
    </Card>
  );
}
