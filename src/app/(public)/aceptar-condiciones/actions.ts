"use server";

import { redirect } from "next/navigation";
import { PRIVACY_POLICY_VERSION } from "@/content/site";
import { queueWelcomeEmail } from "@/server/email/account-emails";
import { requireSessionUser } from "@/server/session";

export type AcceptState = { error: "consent" | "rejected" | null };

/**
 * Registra la aceptación de las condiciones del usuario con sesión (RPC accept_privacy_policy: la hora y el usuario
 * los pone la base de datos; solo la versión vigente y solo si aún no consta). Siempre se vuelve a comprobar en el servidor.
 */
export async function acceptTerms(_prev: AcceptState, formData: FormData): Promise<AcceptState> {
  if (formData.get("accepted") !== "1") return { error: "consent" };
  const { supabase, user } = await requireSessionUser("/aceptar-condiciones/");
  const { data, error } = await supabase.rpc("accept_privacy_policy", { p_version: PRIVACY_POLICY_VERSION });
  if (error) return { error: "rejected" };
  // Primera aceptación: bienvenida (una sola vez por titular; la clave única del registro de envíos lo garantiza).
  if (data === true) queueWelcomeEmail(user);
  if (data !== true) {
    // Falso también si ya constaba (doble envío): en ese caso, adelante.
    const { data: p } = await supabase.from("profiles").select("privacy_accepted_at").eq("id", user.id).maybeSingle();
    if (!p?.privacy_accepted_at) return { error: "rejected" };
  }
  redirect("/app/");
}
