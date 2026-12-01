"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { isValidAlertDays } from "@/lib/alerts";
import { madridIso } from "@/lib/madrid-date";
import { createSessionClient } from "@/lib/supabase/server";
import { sessionMfaState } from "@/lib/supabase/mfa-session";
import { relevantDeadlines, type ProfileRow } from "@/server/account";
import { featureAccess } from "@/server/billing/features";

export type AlertsState = { ok: boolean; message?: string };

/**
 * Guarda los avisos: un campo `alert_<modelo>` por modelo relevante para el perfil, con los días de
 * antelación o vacío para no avisar. Solo se aceptan modelos del calendario del propio usuario.
 */
export async function saveAlerts(_prev: AlertsState, form: FormData): Promise<AlertsState> {
  const supabase = await createSessionClient();
  if (!supabase) redirect("/acceso/");
  const state = await sessionMfaState(supabase);
  if (!state) redirect("/acceso/");
  if (state.blocked) redirect("/acceso/mfa/?next=%2Fapp%2Falertas%2F");
  const data = { user: state.user };
  const userId = data.user.id;
  if (!(await featureAccess(supabase, userId, "alertas")).allowed) return { ok: false, message: "Los avisos no están incluidos en tu plan." };

  const { data: profile } = await supabase.from("profiles").select("entity_type,irpf_regime,has_employees,rents_premises,intra_eu,vat_regime").eq("id", userId).single<ProfileRow>();
  if (!profile) return { ok: false, message: "No se ha podido cargar tu perfil." };
  const allowed = new Set(relevantDeadlines(profile, madridIso()).map((d) => d.model).filter((m) => /^\d{3}$/.test(m)));

  const upserts: Array<{ model: string; days_before: number }> = [];
  const removes: string[] = [];
  for (const model of allowed) {
    const raw = form.get(`alert_${model}`);
    if (raw === null) continue;
    if (raw === "") {
      removes.push(model);
      continue;
    }
    const days = Number(raw);
    if (!isValidAlertDays(days)) return { ok: false, message: "Elige una antelación válida." };
    upserts.push({ model, days_before: days });
  }
  if (upserts.length > 0) {
    // RPC con los privilegios del usuario: un upsert directo exigiría UPDATE sobre owner_id y model (ver la migración).
    const { error } = await supabase.rpc("save_deadline_alerts", { p_models: upserts.map((u) => u.model), p_days: upserts.map((u) => u.days_before) });
    if (error) return { ok: false, message: "No se han podido guardar los avisos. Inténtalo de nuevo." };
  }
  if (removes.length > 0) {
    const { error } = await supabase.from("deadline_alerts").delete().eq("owner_id", userId).in("model", removes);
    if (error) return { ok: false, message: "No se han podido guardar los avisos. Inténtalo de nuevo." };
  }
  revalidatePath("/app/");
  revalidatePath("/app/alertas/");
  return { ok: true, message: "Avisos guardados." };
}
