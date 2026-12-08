"use server";

import { revalidatePath } from "next/cache";
import { parseBalanceForm, type BalanceErrors } from "@/lib/balance-input";
import { madridIso } from "@/lib/madrid-date";
import { featureAccess } from "@/server/billing/features";
import { requireSessionUser } from "@/server/session";

const requireUser = () => requireSessionUser("/app/");

export type BalanceState = { ok: boolean; message?: string; errors?: BalanceErrors };

/** Guarda (o corrige, si ya hay uno de esa fecha) el saldo de la cuenta. Solo el titular y con su segundo factor. */
export async function saveBalance(_prev: BalanceState, form: FormData): Promise<BalanceState> {
  const { supabase, user } = await requireUser();
  // El saldo es parte del panel «Tu dinero frente a Hacienda» (plan Digital): la página lo oculta y aquí se hace cumplir.
  if (!(await featureAccess(supabase, user.id, "panel")).allowed) return { ok: false, message: "El panel «Tu dinero frente a Hacienda» no está incluido en tu plan." };
  const parsed = parseBalanceForm(Object.fromEntries(form.entries()), madridIso());
  if (!parsed.ok) return { ok: false, message: "Revisa los campos marcados.", errors: parsed.errors };
  const { error } = await supabase.rpc("save_account_balance", { p_balance_cents: parsed.cents, p_balance_date: parsed.date });
  if (error) {
    if (error.message?.includes("mfa_required")) return { ok: false, message: "Necesitas verificar tu segundo factor para guardar el saldo." };
    if (error.message?.includes("invalid_balance")) return { ok: false, message: "No se ha podido guardar: revisa el importe y la fecha." };
    return { ok: false, message: "No se ha podido guardar el saldo. Inténtalo de nuevo." };
  }
  revalidatePath("/app/");
  return { ok: true, message: "Saldo guardado. Ya lo hemos comparado con lo que es de Hacienda." };
}

/** Borra todos los saldos que el titular ha indicado (el resumen vuelve a la estimación con facturas). */
export async function clearBalances(_prev: BalanceState, _form: FormData): Promise<BalanceState> {
  const { supabase, user } = await requireUser();
  const { error } = await supabase.from("account_balances").delete().eq("owner_id", user.id);
  if (error) return { ok: false, message: "No se ha podido quitar el saldo. Inténtalo de nuevo." };
  revalidatePath("/app/");
  return { ok: true, message: "Hemos quitado tu saldo." };
}
