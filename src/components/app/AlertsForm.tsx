"use client";

import { useActionState } from "react";
import { saveAlerts, type AlertsState } from "@/app/app/alertas/actions";
import { ALERT_CHOICES } from "@/lib/alerts";

export interface AlertRow {
  model: string;
  title: string;
  /** Próxima fecha de este modelo, ya formateada. */
  next: string;
  /** Días elegidos, o null si no hay aviso. */
  days: number | null;
}

const label = (n: number) => (n === 0 ? "El mismo día" : n === 1 ? "1 día antes" : `${n} días antes`);

export function AlertsForm({ rows }: { rows: AlertRow[] }) {
  const [state, action, pending] = useActionState<AlertsState, FormData>(saveAlerts, { ok: false });
  return (
    <form action={action} className="max-w-2xl">
      <ul className="divide-y divide-linea-suave rounded-lg border border-linea bg-blanco">
        {rows.map((r) => (
          <li key={r.model} className="grid gap-2 p-4 sm:grid-cols-[1fr_12rem] sm:items-center">
            <div>
              <label htmlFor={`alert_${r.model}`} className="font-medium">
                Modelo {r.model} · {r.title}
              </label>
              <p className="text-sm text-tinta-3">Próximo plazo: {r.next}</p>
            </div>
            <select id={`alert_${r.model}`} name={`alert_${r.model}`} className="campo" defaultValue={r.days === null ? "" : String(r.days)}>
              <option value="">Sin aviso</option>
              {ALERT_CHOICES.map((n) => (
                <option key={n} value={n}>
                  {label(n)}
                </option>
              ))}
            </select>
          </li>
        ))}
      </ul>
      {state.message && (
        <p role="status" className={`mt-4 ${state.ok ? "text-cuadra" : "text-aviso"}`}>
          {state.message}
        </p>
      )}
      <button className="btn btn-primario mt-4" disabled={pending}>
        {pending ? "Guardando…" : "Guardar avisos"}
      </button>
    </form>
  );
}
