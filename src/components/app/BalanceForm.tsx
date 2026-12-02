"use client";

import { useActionState } from "react";
import { clearBalances, saveBalance, type BalanceState } from "@/app/app/liquidez/actions";
import { formatCents } from "./ui/money";
import { Alert } from "./ui/Alert";

/**
 * Saldo de la cuenta indicado a mano, con su fecha. Todavía no se conecta ningún banco: lo escribe la persona y se
 * guarda solo para ella. «Quitar mi saldo» borra todo lo indicado.
 */
export function BalanceForm({ today, currentCents, currentDate }: { today: string; currentCents?: number; currentDate?: string }) {
  const [state, action, pending] = useActionState<BalanceState, FormData>(saveBalance, { ok: false });
  const [cleared, clearAction, clearing] = useActionState<BalanceState, FormData>(clearBalances, { ok: false });
  const err = (k: "balance" | "balance_date") => state.errors?.[k] && <p className="campo-error" id={`${k}-error`}>{state.errors[k]}</p>;
  return (
    <div className="space-y-3">
      <form action={action} className="space-y-4" data-testid="balance-form" noValidate>
        <div className="grid gap-x-5 gap-y-4 sm:grid-cols-2">
          <div>
            <label htmlFor="balance" className="campo-etiqueta">Saldo de tu cuenta (€)</label>
            <input
              id="balance"
              name="balance"
              inputMode="decimal"
              autoComplete="off"
              required
              className="campo cifra-tab"
              placeholder="3.450,20"
              defaultValue={currentCents !== undefined ? (currentCents / 100).toFixed(2).replace(".", ",") : ""}
              aria-describedby={state.errors?.balance ? "balance-ayuda balance-error" : "balance-ayuda"}
              aria-invalid={Boolean(state.errors?.balance)}
            />
            <p id="balance-ayuda" className="campo-ayuda">Lo que ves hoy en tu banco. Con signo menos si estás en descubierto.</p>
            {err("balance")}
          </div>
          <div>
            <label htmlFor="balance_date" className="campo-etiqueta">Fecha del saldo</label>
            <input
              id="balance_date"
              name="balance_date"
              type="date"
              className="campo"
              max={today}
              defaultValue={today}
              aria-describedby={state.errors?.balance_date ? "balance_date-error" : undefined}
              aria-invalid={Boolean(state.errors?.balance_date)}
            />
            {err("balance_date")}
          </div>
        </div>
        {state.message && <Alert tone={state.ok ? "success" : "error"}>{state.message}</Alert>}
        <div className="flex flex-wrap items-center gap-3">
          <button className="btn btn-primario" disabled={pending} aria-busy={pending}>{pending ? "Guardando…" : currentCents !== undefined ? "Actualizar saldo" : "Guardar saldo"}</button>
          <p className="text-sm text-tinta-3">Solo lo ves tú. No conectamos con tu banco.</p>
        </div>
      </form>
      {currentCents !== undefined && (
        <form action={clearAction} className="flex flex-wrap items-center gap-3 border-t border-linea-suave pt-3">
          <p className="min-w-0 flex-1 text-sm text-tinta-2">Último saldo guardado: <strong className="text-tinta">{formatCents(currentCents)}</strong>{currentDate ? ` (${currentDate.split("-").reverse().join("/")})` : ""}.</p>
          <button className="btn btn-secundario" disabled={clearing} aria-busy={clearing}>{clearing ? "Quitando…" : "Quitar mi saldo"}</button>
          {cleared.message && <Alert tone={cleared.ok ? "success" : "error"} className="w-full">{cleared.message}</Alert>}
        </form>
      )}
    </div>
  );
}
