"use server";

import { createSessionClient } from "@/lib/supabase/server";
import { sessionMfaState } from "@/lib/supabase/mfa-session";
import { queueMfaDisabledEmail, queueMfaEnabledEmail, queuePasswordChangedEmail } from "@/server/email/account-emails";
import { limiters } from "@/server/http";
import { changePasswordCore, disableTwoFactorCore, type SecurityResult } from "@/server/email/security-ops";

/**
 * Cambios de seguridad con aviso por correo. La contraseña nueva y la retirada del segundo factor se hacen AQUÍ, con el cliente
 * de sesión del titular, y el correo solo se programa si Supabase Auth confirma el cambio (src/server/email/security-ops.ts).
 * La activación del 2FA la completa el navegador (el desafío sube la sesión a aal2 en su propio cliente); el servidor solo
 * avisa si Auth refleja un factor TOTP verificado reciente. Sin sesión, o con el segundo factor pendiente, nada.
 */
async function verifiedSession() {
  const supabase = await createSessionClient();
  if (!supabase) return null;
  const state = await sessionMfaState(supabase);
  return state && !state.blocked ? { supabase, user: state.user } : null;
}

const TOO_MANY: SecurityResult = { ok: false, message: "Demasiados intentos seguidos. Espera un minuto." };
const limited = (userId: string, op: string) => !limiters.accountSecurity.check(`account-security:${op}:${userId}`).ok;

const UNAVAILABLE: SecurityResult = { ok: false, message: "No se ha podido completar. Vuelve a entrar e inténtalo de nuevo." };

export async function changePassword(password: string): Promise<SecurityResult> {
  const s = await verifiedSession();
  if (!s) return UNAVAILABLE;
  if (limited(s.user.id, "password")) return TOO_MANY;
  return changePasswordCore({ updatePassword: (pw) => s.supabase.auth.updateUser({ password: pw }), onChanged: () => queuePasswordChangedEmail(s.user) }, password);
}

export async function disableTwoFactor(factorId: string, code: string): Promise<SecurityResult> {
  const s = await verifiedSession();
  if (!s) return UNAVAILABLE;
  if (limited(s.user.id, "mfa-off")) return TOO_MANY;
  return disableTwoFactorCore({ factors: s.user.factors, mfa: s.supabase.auth.mfa, onDisabled: (id) => queueMfaDisabledEmail(s.user, id) }, factorId, code);
}

/** Tras activar el 2FA en el navegador. Nunca devuelve error: el correo no puede romper el flujo. */
export async function notifyMfaEnabled(): Promise<void> {
  try {
    const s = await verifiedSession();
    if (s) queueMfaEnabledEmail(s.user);
  } catch {
    // silencioso
  }
}
