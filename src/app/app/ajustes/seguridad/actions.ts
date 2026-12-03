"use server";

import { createSessionClient } from "@/lib/supabase/server";
import { sessionMfaState } from "@/lib/supabase/mfa-session";
import { queueMfaChangeEmail, queuePasswordChangedEmail } from "@/server/email/account-emails";

/**
 * Avisos por correo de cambios de seguridad que el navegador hace directamente contra Supabase Auth (contraseña nueva y
 * verificación en dos pasos). El cliente solo dice «he terminado»: el servidor lee el usuario verificado (getUser) y las claims
 * del JWT, y decide si de verdad hubo un cambio reciente (src/server/email/session-events.ts). Sin sesión, o con el segundo
 * factor pendiente, no hace nada. Nunca devuelve error al cliente: el correo no puede romper el flujo.
 */
async function verifiedSession() {
  const supabase = await createSessionClient();
  if (!supabase) return null;
  const state = await sessionMfaState(supabase);
  return state && !state.blocked ? state : null;
}

export async function notifyPasswordChanged(): Promise<void> {
  try {
    const state = await verifiedSession();
    if (state) queuePasswordChangedEmail(state.user);
  } catch {
    // silencioso
  }
}

/** @param removedFactorId - Solo al desactivar: id del factor retirado (se valida como UUID y se usa como clave única). */
export async function notifyMfaChanged(removedFactorId?: string): Promise<void> {
  try {
    const state = await verifiedSession();
    if (state) queueMfaChangeEmail(state.user, state.amr, removedFactorId ?? null);
  } catch {
    // silencioso
  }
}
