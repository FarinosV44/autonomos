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
export async function requireSessionUser(next: string): Promise<{ supabase: SupabaseClient; user: User }> {
  const supabase = await createSessionClient();
  if (!supabase) redirect("/acceso/");
  const state = await sessionMfaState(supabase);
  if (!state) redirect(`/acceso/?next=${encodeURIComponent(next)}`);
  if (state.blocked) redirect(mfaChallengeUrl(next));
  return { supabase, user: state.user };
}
