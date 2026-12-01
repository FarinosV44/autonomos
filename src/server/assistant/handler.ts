import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { PlanId } from "@/content/pricing";
import { redactPersonalData } from "@/lib/assistant/redact";
import { sseEncode, USER_MESSAGE_MAX_CHARS, type AssistantStreamEvent } from "@/lib/assistant/shared";
import type { SessionMfaState } from "@/lib/supabase/mfa-session";
import { readJson } from "@/server/http";
import { apiErrorStatus } from "./client";
import { monthlyMessageLimit } from "./config";
import { buildRequest, pickEffort } from "./prompt";
import { runTurn } from "./run";
import { consumeQuota, conversationTitle, createConversation, getConversation, insertMessage, loadContext, loadHistory, logUsage, refundQuota } from "./store";
import { executeTool } from "./tools";
import type { ModelClient } from "./types";

/**
 * POST /api/asistente: un mensaje del usuario y la respuesta en streaming (text/event-stream).
 * Orden de las comprobaciones: mismo origen → sesión y segundo factor (401) → disponibilidad (503) → plan (403) →
 * límite por minuto (429) → cuerpo (400) → conversación propia (404) → cupo mensual atómico (429).
 * Todas las dependencias se inyectan para poder probar el flujo sin red ni base de datos.
 */

export interface AssistantDeps {
  sessionClient(): Promise<SupabaseClient | null>;
  mfaState(supabase: SupabaseClient): Promise<SessionMfaState | null>;
  serviceClient(): SupabaseClient | null;
  configured(): boolean;
  modelClient(): Promise<ModelClient | null>;
  featureAccess(supabase: SupabaseClient, userId: string): Promise<{ allowed: boolean; plan: PlanId }>;
  rateLimit(userId: string): { ok: boolean; headers: Record<string, string> };
  now(): Date;
}

const Body = z.object({ conversationId: z.uuid().optional(), message: z.string().trim().min(1).max(USER_MESSAGE_MAX_CHARS) }).strict();

const NO_STORE = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } as const;
const fail = (status: number, error: string, extra: Record<string, string> = {}) => Response.json({ error }, { status, headers: { ...NO_STORE, ...extra } });

export const UNAVAILABLE = "El asistente no está disponible ahora mismo. Puedes escribirnos desde la página de contacto.";
const API_ERROR = "El asistente no ha podido responder ahora mismo. Inténtalo de nuevo en unos minutos; no se ha descontado el mensaje.";

/** Solo peticiones del propio sitio: Origin igual al Host y, si el navegador lo indica, Sec-Fetch-Site same-origin. */
export function sameOrigin(req: Request): boolean {
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return false;
  const origin = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (!origin || !host) return false;
  try {
    return new URL(origin).host.toLowerCase() === host.split(",")[0].trim().toLowerCase();
  } catch {
    return false;
  }
}

export async function handleAssistantPost(req: Request, deps: AssistantDeps): Promise<Response> {
  const supabase = await deps.sessionClient();
  if (!supabase) return fail(401, "Inicia sesión para usar el asistente");
  const state = await deps.mfaState(supabase);
  if (!state) return fail(401, "Inicia sesión para usar el asistente");
  if (state.blocked) return fail(401, "Verifica tu segundo factor para usar el asistente");
  if (!sameOrigin(req) || !(req.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) return fail(403, "Petición no permitida");
  const userId = state.user.id;

  const service = deps.serviceClient();
  if (!deps.configured() || !service) return fail(503, UNAVAILABLE);
  const access = await deps.featureAccess(supabase, userId);
  if (!access.allowed) return fail(403, "El asistente no está incluido en tu plan");
  const rate = deps.rateLimit(userId);
  if (!rate.ok) return fail(429, "Demasiados mensajes seguidos; espera un minuto", rate.headers);

  const raw = await readJson(req, 16 * 1024);
  if (!raw.ok) return fail(400, raw.message);
  const body = Body.safeParse(raw.value);
  if (!body.success) return fail(400, `Escribe un mensaje de 1 a ${USER_MESSAGE_MAX_CHARS} caracteres`);

  let conversationId = body.data.conversationId ?? null;
  if (conversationId && !(await getConversation(supabase, userId, conversationId))) return fail(404, "Conversación no encontrada");
  const client = await deps.modelClient();
  if (!client) return fail(503, UNAVAILABLE);

  const limit = monthlyMessageLimit(access.plan);
  let remaining: number;
  try {
    remaining = await consumeQuota(service, userId, limit);
  } catch {
    return fail(503, UNAVAILABLE);
  }
  if (remaining < 0) return fail(429, `Has usado los ${limit} mensajes del asistente de este mes. Si lo necesitas, escríbenos desde la página de contacto.`);

  // Lo que se guarda y lo que se envía al modelo es lo mismo: el texto sin datos identificativos.
  const userText = redactPersonalData(body.data.message).text;
  const history = conversationId ? await loadHistory(supabase, conversationId) : [];
  try {
    conversationId ??= await createConversation(service, userId, conversationTitle(userText));
  } catch {
    await refundQuota(service, userId);
    return fail(503, UNAVAILABLE);
  }
  const convId = conversationId;
  await insertMessage(service, { conversationId: convId, ownerId: userId, role: "user", content: userText });

  const now = deps.now();
  const effort = pickEffort(userText);
  const request = buildRequest({ history, userText, context: await loadContext(supabase, userId, now), effort });
  const toolCtx = { supabase, userId, now };

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const enc = new TextEncoder();
      let open = true;
      const emit = (ev: AssistantStreamEvent) => {
        if (!open) return;
        try {
          controller.enqueue(enc.encode(sseEncode(ev)));
        } catch {
          open = false;
        }
      };
      emit({ type: "meta", conversationId: convId, remaining });
      try {
        const result = await runTurn({ client, request, runTool: (name, input) => executeTool(toolCtx, name, input), emit, signal: req.signal });
        const messageId = await insertMessage(service, { conversationId: convId, ownerId: userId, role: "assistant", content: result.text, sources: result.sources, status: result.status });
        await logUsage(service, { userId, conversationId: convId, model: result.model, effort, apiCalls: result.apiCalls, usage: result.usage, stopReason: result.stopReason, fallback: result.fallback, status: result.status }).catch(() => {});
        if (result.sources.length > 0) emit({ type: "sources", sources: result.sources });
        emit({ type: "done", status: result.status, text: result.text, messageId: messageId ?? undefined });
      } catch (err) {
        // Error del API o de red: no se guarda respuesta y se devuelve el mensaje del cupo.
        await refundQuota(service, userId).catch(() => {});
        await logUsage(service, { userId, conversationId: convId, model: request.model, effort, apiCalls: 0, usage: { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }, stopReason: apiErrorStatus(err) ? `http_${apiErrorStatus(err)}` : "network", fallback: false, status: "error" }).catch(() => {});
        emit({ type: "error", message: API_ERROR });
      } finally {
        open = false;
        try {
          controller.close();
        } catch {
          // ya cerrado (el navegador se fue)
        }
      }
    },
  });
  return new Response(stream, { headers: { ...NO_STORE, "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "private, no-store, no-transform", "X-Accel-Buffering": "no" } });
}
