import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isValidAlertDays, type DeadlineAlert } from "@/lib/alerts";

/** Alertas del usuario (cliente de SESIÓN: RLS + filtro owner_id). Una fila mal formada se descarta. */
export async function loadAlerts(supabase: SupabaseClient, userId: string): Promise<DeadlineAlert[]> {
  const { data, error } = await supabase.from("deadline_alerts").select("model,days_before").eq("owner_id", userId).limit(100).returns<DeadlineAlert[]>();
  // Sin la tabla (migración sin aplicar) o con un fallo, el panel sigue funcionando sin avisos.
  if (error || !data) return [];
  return data.filter((a) => /^\d{3}$/.test(a.model) && isValidAlertDays(a.days_before));
}
