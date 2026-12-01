import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { sanitizeSources, type AssistantSource, type AssistantStatus } from "@/lib/assistant/shared";
import { madridIso } from "@/lib/madrid-date";
import type { AccountContext, StoredMessage } from "./prompt";
import type { Effort } from "./types";
import type { UsageTotals } from "./run";

/**
 * Acceso a datos del asistente. Lecturas con el cliente de SESIÓN (RLS por titular); altas con service_role solo
 * después de comprobar la sesión, y siempre con el titular de la sesión (nunca con un id que llegue en la petición).
 */

export interface ConversationSummary {
  id: string;
  title: string;
  updated_at: string;
}

export interface ShownMessage {
  id: number;
  role: "user" | "assistant";
  content: string;
  sources: AssistantSource[];
  status: AssistantStatus;
}

export async function listConversations(session: SupabaseClient, userId: string): Promise<ConversationSummary[]> {
  const { data } = await session
    .from("assistant_conversations")
    .select("id,title,updated_at")
    .eq("owner_id", userId)
    .order("updated_at", { ascending: false })
    .limit(50)
    .returns<ConversationSummary[]>();
  return data ?? [];
}

export async function getConversation(session: SupabaseClient, userId: string, id: string): Promise<{ id: string; title: string; effort: Effort } | null> {
  const { data } = await session
    .from("assistant_conversations")
    .select("id,title,effort")
    .eq("id", id)
    .eq("owner_id", userId)
    .maybeSingle<{ id: string; title: string; effort: string | null }>();
  if (!data) return null;
  return { id: data.id, title: data.title, effort: data.effort === "low" ? "low" : "medium" };
}

/** Consentimientos que exige el asistente: política de privacidad aceptada y aviso del asistente reconocido (en servidor). */
export async function loadConsents(session: SupabaseClient, userId: string): Promise<{ privacy: boolean; notice: boolean }> {
  const { data, error } = await session
    .from("profiles")
    .select("privacy_accepted_at,assistant_notice_accepted_at")
    .eq("id", userId)
    .maybeSingle<{ privacy_accepted_at: string | null; assistant_notice_accepted_at: string | null }>();
  if (error || !data) return { privacy: false, notice: false };
  return { privacy: Boolean(data.privacy_accepted_at), notice: Boolean(data.assistant_notice_accepted_at) };
}

/** Registra el reconocimiento del aviso con la sesión del usuario (la hora la pone la base de datos). */
export async function acceptNotice(session: SupabaseClient): Promise<boolean> {
  const { data, error } = await session.rpc("accept_assistant_notice");
  return !error && data === true;
}

/** Mensajes para mostrar (los 200 últimos, en orden). Las fuentes se vuelven a sanear al leerlas. */
export async function loadMessages(session: SupabaseClient, conversationId: string, limit = 200): Promise<ShownMessage[]> {
  const { data } = await session
    .from("assistant_messages")
    .select("id,role,content,sources,status")
    .eq("conversation_id", conversationId)
    .order("id", { ascending: false })
    .limit(limit)
    .returns<Array<{ id: number; role: "user" | "assistant"; content: string; sources: unknown; status: AssistantStatus }>>();
  return (data ?? []).reverse().map((m) => ({ ...m, sources: sanitizeSources(m.sources, 12) }));
}

export async function loadHistory(session: SupabaseClient, conversationId: string): Promise<StoredMessage[]> {
  return (await loadMessages(session, conversationId, 30)).filter((m) => m.status !== "error").map((m) => ({ role: m.role, content: m.content }));
}

/** Título de la conversación: primera línea del primer mensaje (ya sin datos identificativos), como mucho 80. */
export function conversationTitle(text: string): string {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > 80 ? `${line.slice(0, 79)}…` : line || "Consulta";
}

export async function createConversation(service: SupabaseClient, userId: string, title: string, effort: Effort): Promise<string> {
  const { data, error } = await service.from("assistant_conversations").insert({ owner_id: userId, title, effort }).select("id").single<{ id: string }>();
  if (error || !data) throw new Error("No se ha podido crear la conversación");
  return data.id;
}

export async function insertMessage(
  service: SupabaseClient,
  m: { conversationId: string; ownerId: string; role: "user" | "assistant"; content: string; sources?: AssistantSource[]; status?: AssistantStatus },
): Promise<number | null> {
  // Nunca una fila vacía (la tabla exige de 1 a 20.000 caracteres): el llamador ya sustituye el texto vacío por un aviso.
  if (m.content.trim() === "") return null;
  const { data, error } = await service
    .from("assistant_messages")
    .insert({ conversation_id: m.conversationId, owner_id: m.ownerId, role: m.role, content: m.content.slice(0, 20_000), sources: m.sources ?? [], status: m.status ?? "ok" })
    .select("id")
    .single<{ id: number }>();
  if (error || !data) return null;
  await service.from("assistant_conversations").update({ updated_at: new Date().toISOString() }).eq("id", m.conversationId).eq("owner_id", m.ownerId);
  return data.id;
}

/** Consume un mensaje del cupo mensual (atómico en la base de datos). Devuelve los restantes o -1 si no quedaban. */
export async function consumeQuota(service: SupabaseClient, userId: string, limit: number): Promise<number> {
  const { data, error } = await service.rpc("assistant_consume_message", { p_user: userId, p_limit: limit });
  if (error || typeof data !== "number") throw new Error("No se ha podido comprobar el cupo");
  return data;
}

export async function refundQuota(service: SupabaseClient, userId: string): Promise<void> {
  await service.rpc("assistant_refund_message", { p_user: userId });
}

/** Registro de consumo por respuesta (sin contenido). Un fallo aquí no rompe la respuesta al usuario. */
export async function logUsage(
  service: SupabaseClient,
  row: { userId: string; conversationId: string | null; model: string; effort: Effort; apiCalls: number; usage: UsageTotals; stopReason: string | null; fallback: boolean; status: AssistantStatus },
): Promise<void> {
  await service.from("assistant_usage").insert({
    user_id: row.userId,
    conversation_id: row.conversationId,
    model: row.model.slice(0, 80),
    effort: row.effort,
    api_calls: Math.min(20, row.apiCalls),
    ...row.usage,
    stop_reason: row.stopReason ? row.stopReason.slice(0, 40) : null,
    fallback: row.fallback,
    status: row.status,
  });
}

/** Contexto mínimo del perfil para el modelo (sin nombre, NIF, correo ni cifras). */
export async function loadContext(session: SupabaseClient, userId: string, now: Date): Promise<AccountContext> {
  const today = madridIso(now);
  const { data } = await session
    .from("profiles")
    .select("region,entity_type,irpf_regime,has_employees,rents_premises,intra_eu,activity_start_date,flat_rate_until")
    .eq("id", userId)
    .maybeSingle<{ region: string | null; entity_type: string | null; irpf_regime: string | null; has_employees: boolean; rents_premises: boolean; intra_eu: boolean; activity_start_date: string | null; flat_rate_until: string | null }>();
  return {
    today,
    entityType: data?.entity_type ?? null,
    region: data?.region ?? null,
    irpfRegime: data?.irpf_regime ?? null,
    hasEmployees: Boolean(data?.has_employees),
    rentsPremises: Boolean(data?.rents_premises),
    intraEu: Boolean(data?.intra_eu),
    flatRateActive: Boolean(data?.flat_rate_until && data.flat_rate_until >= today),
    activityStartYear: data?.activity_start_date ? Number(data.activity_start_date.slice(0, 4)) : null,
  };
}
