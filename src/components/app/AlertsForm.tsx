"use client";

import { useActionState } from "react";
import { saveAlerts, type AlertsState } from "@/app/app/alertas/actions";
import { ALERT_CHOICES } from "@/lib/alerts";
import { Alert } from "./ui/Alert";
import { PremiumSelect } from "./ui/PremiumSelect";

export interface AlertRow {
  model: string;
  title: string;
  /** Próxima fecha de este modelo, ya formateada. */
  next: string;
  /** Días elegidos, o null si no hay aviso. */
  days: number | null;
}

const label = (n: number) => (n === 0 ? "El mismo día" : n === 1 ? "1 día antes" : `${n} días antes`);
const OPTIONS = [{ value: "", label: "Sin aviso" }, ...ALERT_CHOICES.map((n) => ({ value: String(n), label: label(n) }))];

export function AlertsForm({ rows }: { rows: AlertRow[] }) {
  const [state, action, pending] = useActionState<AlertsState, FormData>(saveAlerts, { ok: false });
  return (
    <form action={action} className="space-y-5">
      <ul className="divide-y divide-linea-suave rounded-2xl border border-linea bg-blanco shadow-[0_1px_2px_rgba(20,35,31,0.05)]">
        {rows.map((r) => (
          <li key={r.model} className="grid gap-3 p-4 sm:grid-cols-[minmax(0,1fr)_15rem] sm:items-center sm:px-6">
            <div className="flex min-w-0 items-start gap-3">
              <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-xl bg-hacienda-claro text-sm font-bold text-hacienda-fuerte">{r.model}</span>
              <div className="min-w-0">
                <p className="font-semibold">Modelo {r.model} · {r.title}</p>
                <p className="text-sm text-tinta-3">Próximo plazo: {r.next}</p>
              </div>
            </div>
            <PremiumSelect name={`alert_${r.model}`} label={`Aviso para el modelo ${r.model}`} hideLabel compact defaultValue={r.days === null ? "" : String(r.days)} options={OPTIONS} />
          </li>
        ))}
      </ul>
      {state.message && <Alert tone={state.ok ? "success" : "error"}>{state.message}</Alert>}
      <button className="btn btn-primario w-full sm:w-auto" disabled={pending} aria-busy={pending}>
        {pending ? "Guardando…" : "Guardar avisos"}
      </button>
    </form>
  );
}
