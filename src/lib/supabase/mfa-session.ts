import type { SupabaseClient, User } from "@supabase/supabase-js";
import { mfaBlocked } from "@/lib/mfa-gate";

export interface SessionMfaState {
  user: User;
  /** aal del JWT VERIFICADO (getClaims), no el del cookie. */
  aal: string | null;
  amr: unknown;
  /** session_id del JWT verificado (cada inicio de sesión tiene uno nuevo; los refrescos lo conservan). */
  sessionId?: string | null;
  /** Tiene factor verificado y la sesión no es aal2: hay que pasar por /acceso/mfa/. */
  blocked: boolean;
}

/**
 * Usuario de la sesión (getUser, validado por Auth) más el aal/amr del JWT verificado con getClaims.
 * Null sin sesión. Lo usan el proxy, el layout, las acciones, las API privadas y la guarda de /admin.
 */
export async function sessionMfaState(supabase: SupabaseClient): Promise<SessionMfaState | null> {
  const { data } = await supabase.auth.getUser();
  if (!data.user) return null;
  const { data: c } = await supabase.auth.getClaims();
  // Si no se pueden verificar las claims, el aal queda en null: con factor verificado, bloqueado (falla cerrado).
  const aal = (c?.claims?.aal as string | undefined) ?? null;
  return { user: data.user, aal, amr: c?.claims?.amr, sessionId: typeof c?.claims?.session_id === "string" ? c.claims.session_id : null, blocked: mfaBlocked(data.user.factors, aal) };
}
