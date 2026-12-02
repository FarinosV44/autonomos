"use server";

import { createClient } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { supabaseConfig } from "@/lib/supabase/config";
import { createServiceClient } from "@/lib/supabase/server";
import { stripe } from "@/server/billing/stripe";
import { limiters } from "@/server/http";
import { cancelErasure, ERASURE_MESSAGES, runErasure } from "@/server/privacy/erase";
import { realErasurePorts } from "@/server/privacy/erase-ports";
import { phraseMatches, verifyReauth } from "@/server/privacy/reauth";
import { requireSessionUser } from "@/server/session";

/**
 * Borrado de cuenta desde Ajustes → «Tus datos» (art. 17 RGPD). Server action: Next comprueba el origen (CSRF). Orden: sesión y
 * segundo factor (requireSessionUser) → límite por minuto → frase escrita → reautenticación (código TOTP de un factor anterior a
 * esta sesión, contraseña, o inicio reciente de ESTA sesión según el amr del JWT) → proceso reanudable (src/server/privacy/erase.ts) con service_role. El titular de la sesión es el
 * único que se puede borrar: no hay ningún identificador en el formulario.
 */
export type DeleteAccountState = { ok: boolean; message?: string; errors?: Record<string, string> };

const PATH = "/app/ajustes/";

/** Comprueba correo y contraseña con un cliente aparte (sin sesión persistente): la sesión actual no se toca. */
async function checkPassword(email: string, password: string): Promise<string | null> {
  const config = supabaseConfig();
  if (!config) return null;
  const probe = createClient(config.url, config.anonKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  const { data, error } = await probe.auth.signInWithPassword({ email, password });
  return error || !data.user ? null : data.user.id;
}

export async function deleteAccount(_prev: DeleteAccountState, form: FormData): Promise<DeleteAccountState> {
  const { supabase, user, amr } = await requireSessionUser(PATH);
  const rate = limiters.accountDelete.check("account-delete:" + user.id);
  if (!rate.ok) return { ok: false, message: "Demasiados intentos seguidos. Espera un minuto." };
  if (!phraseMatches(form.get("frase"))) return { ok: false, errors: { frase: "Escribe exactamente BORRAR MI CUENTA para confirmar." } };
  const re = await verifyReauth({ mfa: supabase.auth.mfa, checkPassword, now: () => new Date() }, user, { code: form.get("codigo"), password: form.get("contrasena") }, amr);
  if (!re.ok) return { ok: false, errors: { reauth: re.message } };
  const db = createServiceClient();
  if (!db) return { ok: false, message: "El borrado de cuenta no está disponible ahora mismo. Escríbenos desde Contacto y lo gestionamos." };

  const result = await runErasure(realErasurePorts(db, stripe()), user.id);
  if (!result.ok) return { ok: false, message: ERASURE_MESSAGES[result.code] };
  // La cuenta ya no existe: se limpian las cookies de sesión de este navegador (sin llamar a un usuario que ya no está).
  await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
  redirect("/acceso/?cuenta=borrada");
}

export type CancelErasureState = { ok: boolean; message?: string };

/**
 * Anula un borrado de cuenta interrumpido mientras el acceso aún NO se ha bloqueado (antes de ese punto la persona sigue dentro, así
 * que basta la sesión: es deshacer, no destruir). Una suscripción que Stripe ya hubiera cancelado no se reactiva.
 */
export async function cancelAccountErasure(_prev: CancelErasureState, _form: FormData): Promise<CancelErasureState> {
  const { user } = await requireSessionUser(PATH);
  const rate = limiters.accountDelete.check("account-erase-cancel:" + user.id);
  if (!rate.ok) return { ok: false, message: "Demasiados intentos seguidos. Espera un minuto." };
  const db = createServiceClient();
  if (!db) return { ok: false, message: "No está disponible ahora mismo. Escríbenos desde Contacto y lo gestionamos." };
  const outcome = await cancelErasure(realErasurePorts(db, null), user.id);
  revalidatePath(PATH);
  switch (outcome) {
    case "canceled":
      return { ok: true, message: "Hemos anulado el borrado: tu cuenta sigue como estaba. Si tu suscripción ya se había cancelado, no se reactiva: puedes contratarla de nuevo desde Plan." };
    case "none":
      return { ok: true, message: "No hay ningún borrado en curso." };
    case "too_late":
      return { ok: false, message: "Tu acceso ya está bloqueado y el borrado no se puede anular. Escríbenos desde Contacto si necesitas ayuda." };
    default:
      return { ok: false, message: "No hemos podido anular el borrado. Inténtalo de nuevo en unos minutos." };
  }
}
