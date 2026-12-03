import "server-only";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { redirect } from "next/navigation";
import { mfaChallengeUrl } from "@/lib/mfa-gate";
import { createSessionClient } from "@/lib/supabase/server";
import { sessionMfaState } from "@/lib/supabase/mfa-session";

/**
 * Usuario de la sesión para el área privada (/app): sin sesión → /acceso/; con segundo factor verificado y sesión
 * aún aal1 → /acceso/mfa/ (el proxy ya lo hace; esto cubre layout, acciones y cualquier ruta que lo salte).
 */
export async function requireSessionUser(next: string): Promise<{ supabase: SupabaseClient; user: User; amr: unknown; sessionId: string | null }> {
  const supabase = await createSessionClient();
  if (!supabase) redirect("/acceso/");
  const state = await sessionMfaState(supabase);
  if (!state) redirect(`/acceso/?next=${encodeURIComponent(next)}`);
  if (state.blocked) redirect(mfaChallengeUrl(next));
  return { supabase, user: state.user, amr: state.amr, sessionId: state.sessionId ?? null };
}

export const ACCEPT_TERMS_PATH = "/aceptar-condiciones/";

/**
 * Quien entra sin haber aceptado las condiciones (p. ej. un alta con Google) pasa por /aceptar-condiciones/ antes de ver
 * nada de /app. Solo se redirige si el perfil existe y no consta la aceptación: sin perfil, la bienvenida lo resuelve y
 * no se crea un bucle.
 */
export async function requirePrivacyAccepted(supabase: SupabaseClient, userId: string): Promise<void> {
  const { data } = await supabase.from("profiles").select("privacy_accepted_at").eq("id", userId).maybeSingle();
  if (data && !data.privacy_accepted_at) redirect(ACCEPT_TERMS_PATH);
}
