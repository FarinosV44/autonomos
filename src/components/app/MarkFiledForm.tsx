"use client";

import { useActionState } from "react";
import { markFiled, type FilingState } from "@/app/app/trimestre/actions";
import { Alert } from "./ui/Alert";

/**
 * «Marcar como presentado» de un modelo. No presenta nada: guarda que el cliente (o su gestor) ya lo presentó, con el CSV o
 * el nº de justificante y, opcionalmente, el justificante en PDF o imagen (bucket privado, máx. 900 KB).
 */
export function MarkFiledForm({ model, year, quarter, today }: { model: string; year: number; quarter: number | "ANUAL"; today: string }) {
  const [state, action, pending] = useActionState<FilingState, FormData>(markFiled, { ok: false });
  const id = `f-${model}`;
  return (
    <form action={action} className="mt-3 space-y-4 rounded-xl border border-linea bg-papel p-4">
      <input type="hidden" name="model" value={model} />
      <input type="hidden" name="year" value={year} />
      <input type="hidden" name="quarter" value={quarter} />
      <p className="text-sm text-tinta-2">Presenta el modelo tú (o tu gestor) en la sede electrónica de la Agencia Tributaria y vuelve aquí para dejar constancia. Nosotros no presentamos por ti.</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor={`${id}-ref`} className="campo-etiqueta">CSV o número de justificante</label>
          <input id={`${id}-ref`} name="reference" required minLength={8} maxLength={40} autoComplete="off" className="campo cifra-tab" aria-describedby={`${id}-ref-help`} />
          <p id={`${id}-ref-help`} className="campo-ayuda">Aparece en el justificante de la AEAT: el CSV (16 caracteres) o el nº de justificante (13 cifras).</p>
        </div>
        <div>
          <label htmlFor={`${id}-on`} className="campo-etiqueta">Fecha de presentación <span className="campo-opcional">(opcional)</span></label>
          <input id={`${id}-on`} name="filed_on" type="date" max={today} className="campo sm:max-w-56" />
        </div>
        <div className="sm:col-span-2">
          <label htmlFor={`${id}-file`} className="campo-etiqueta">Justificante <span className="campo-opcional">(opcional, PDF, PNG o JPEG, hasta 900 KB)</span></label>
          <input id={`${id}-file`} name="receipt" type="file" accept="application/pdf,image/png,image/jpeg" className="campo" aria-describedby={`${id}-file-help`} />
          <p id={`${id}-file-help`} className="campo-ayuda">Se guarda en tu carpeta privada de documentos y no se puede borrar mientras sea la prueba de esta presentación.</p>
        </div>
      </div>
      <div aria-live="polite">{state.message && <Alert tone={state.ok ? "success" : "error"}>{state.message}</Alert>}</div>
      <button className="btn btn-primario" disabled={pending} aria-busy={pending}>
        {pending ? "Guardando…" : `Marcar el modelo ${model} como presentado`}
      </button>
    </form>
  );
}
