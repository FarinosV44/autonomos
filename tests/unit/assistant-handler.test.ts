/**
 * POST /api/asistente: sesión y segundo factor (401), mismo origen (403), disponibilidad (503), plan (403),
 * límites (429), validación (400) y el flujo completo en streaming con cliente de Anthropic y Supabase simulados.
 */
import type { User } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { parseSseBuffer, type AssistantStreamEvent } from "@/lib/assistant/shared";
import { handleAssistantPost, sameOrigin, type AssistantDeps } from "@/server/assistant/handler";
import { getModelClient } from "@/server/assistant/client";
import { assistantConfigured, monthlyMessageLimit } from "@/server/assistant/config";
import type { ApiMessage, ModelClient } from "@/server/assistant/types";
import { fakeSupabase, type Responder } from "./assistant-fakes";

const USER = { id: "11111111-1111-4111-8111-111111111111", factors: [] } as unknown as User;
const CONV = "22222222-2222-4222-8222-222222222222";

function post(body: unknown, headers: Record<string, string> = {}) {
  return new Request("https://asesoriafiscaldigital.es/api/asistente", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "https://asesoriafiscaldigital.es", host: "asesoriafiscaldigital.es", "sec-fetch-site": "same-origin", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

function modelReplying(text: string): ModelClient & { calls: number } {
  const c = {
    calls: 0,
    stream() {
      c.calls++;
      const m: ApiMessage = { id: "m", model: "claude-opus-5-5", content: [{ type: "text", text }], stop_reason: "end_turn", usage: { input_tokens: 10, output_tokens: 5 } };
      return {
        async *[Symbol.asyncIterator]() {
          yield { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } };
        },
        finalMessage: async () => m,
        abort: () => {},
      };
    },
  };
  return c;
}

function deps(over: Partial<AssistantDeps> = {}, sessionRespond?: Responder, serviceRespond?: Responder) {
  const session = fakeSupabase(sessionRespond ?? ((c) => (c.table === "assistant_conversations" ? { data: { id: CONV, title: "t" } } : { data: c.table === "assistant_messages" ? [] : null })));
  const service = fakeSupabase(serviceRespond ?? ((c) => (c.op === "rpc" ? { data: 29 } : c.table === "assistant_conversations" && c.op === "insert" ? { data: { id: CONV } } : { data: { id: 7 } })));
  const model = modelReplying("Hola, soy el asistente.");
  const d: AssistantDeps = {
    sessionClient: async () => session.client,
    mfaState: async () => ({ user: USER, aal: "aal1", amr: [], blocked: false }),
    serviceClient: () => service.client,
    configured: () => true,
    modelClient: async () => model,
    featureAccess: async () => ({ allowed: true, plan: "free" }),
    rateLimit: () => ({ ok: true, headers: {} }),
    now: () => new Date("2026-11-15T10:00:00Z"),
    ...over,
  };
  return { d, session, service, model };
}

async function events(res: Response): Promise<AssistantStreamEvent[]> {
  return parseSseBuffer(await res.text()).events;
}

describe("acceso", () => {
  it("401 sin sesión, sin usuario o con el segundo factor pendiente (y no llama al modelo)", async () => {
    for (const over of [{ sessionClient: async () => null }, { mfaState: async () => null }, { mfaState: async () => ({ user: USER, aal: "aal1", amr: [], blocked: true }) }] as Partial<AssistantDeps>[]) {
      const { d, model } = deps(over);
      const res = await handleAssistantPost(post({ message: "hola" }), d);
      expect(res.status).toBe(401);
      expect(res.headers.get("cache-control")).toContain("no-store");
      expect(model.calls).toBe(0);
    }
  });

  it("403 desde otro origen o sin JSON (CSRF)", async () => {
    const { d } = deps();
    expect((await handleAssistantPost(post({ message: "hola" }, { origin: "https://malo.example", "sec-fetch-site": "cross-site" }), d)).status).toBe(403);
    expect((await handleAssistantPost(post("message=hola", { "content-type": "text/plain" }), d)).status).toBe(403);
    expect(sameOrigin(new Request("https://a.es/x", { headers: { host: "a.es" } }))).toBe(false);
  });

  it("503 sin clave de Anthropic o sin service_role; 403 sin plan; 429 por minuto", async () => {
    expect((await handleAssistantPost(post({ message: "hola" }), deps({ configured: () => false }).d)).status).toBe(503);
    expect((await handleAssistantPost(post({ message: "hola" }), deps({ serviceClient: () => null }).d)).status).toBe(503);
    expect((await handleAssistantPost(post({ message: "hola" }), deps({ modelClient: async () => null }).d)).status).toBe(503);
    expect((await handleAssistantPost(post({ message: "hola" }), deps({ featureAccess: async () => ({ allowed: false, plan: "free" }) }).d)).status).toBe(403);
    expect((await handleAssistantPost(post({ message: "hola" }), deps({ rateLimit: () => ({ ok: false, headers: { "Retry-After": "60" } }) }).d)).status).toBe(429);
  });

  it("400 con mensaje vacío, demasiado largo o campos de más; 404 con una conversación ajena", async () => {
    const { d } = deps();
    expect((await handleAssistantPost(post({ message: "  " }), d)).status).toBe(400);
    expect((await handleAssistantPost(post({ message: "x".repeat(4001) }), d)).status).toBe(400);
    expect((await handleAssistantPost(post({ message: "hola", userId: "otro" }), d)).status).toBe(400);
    const ajena = deps({}, () => ({ data: null }));
    expect((await handleAssistantPost(post({ message: "hola", conversationId: CONV }), ajena.d)).status).toBe(404);
  });

  it("429 con el cupo mensual agotado (sin llamar al modelo)", async () => {
    const { d, model } = deps({}, undefined, (c) => (c.op === "rpc" ? { data: -1 } : { data: null }));
    const res = await handleAssistantPost(post({ message: "hola" }), d);
    expect(res.status).toBe(429);
    expect(model.calls).toBe(0);
  });
});

describe("flujo completo", () => {
  it("consume el cupo con el límite del plan, guarda pregunta (sin datos identificativos) y respuesta, registra el consumo y transmite por SSE", async () => {
    const { d, service } = deps();
    const res = await handleAssistantPost(post({ message: "Mi DNI es 12345678Z, ¿qué es el IVA?" }), d);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const evs = await events(res);
    expect(evs[0]).toEqual({ type: "meta", conversationId: CONV, remaining: 29 });
    expect(evs).toContainEqual({ type: "text", delta: "Hola, soy el asistente." });
    expect(evs[evs.length - 1]).toMatchObject({ type: "done", status: "ok", text: "Hola, soy el asistente." });
    const rpc = service.calls.find((c) => c.op === "rpc")!;
    expect(rpc).toMatchObject({ table: "assistant_consume_message", payload: { p_user: USER.id, p_limit: monthlyMessageLimit("free") } });
    const inserts = service.calls.filter((c) => c.op === "insert");
    const saved = inserts.filter((c) => c.table === "assistant_messages").map((c) => c.payload as { role: string; content: string; owner_id: string });
    expect(saved.map((m) => m.role)).toEqual(["user", "assistant"]);
    expect(saved.every((m) => m.owner_id === USER.id)).toBe(true);
    expect(saved[0].content).not.toContain("12345678Z");
    const usage = inserts.find((c) => c.table === "assistant_usage")!.payload as Record<string, unknown>;
    expect(usage).toMatchObject({ user_id: USER.id, model: "claude-opus-5-5", input_tokens: 10, output_tokens: 5, status: "ok" });
    expect(Object.keys(usage)).not.toContain("content");
    const conv = inserts.find((c) => c.table === "assistant_conversations")!.payload as { title: string };
    expect(conv.title).not.toContain("12345678Z");
  });

  it("si el API falla, avisa por el flujo y devuelve el mensaje al cupo", async () => {
    const broken: ModelClient = {
      stream() {
        return {
          async *[Symbol.asyncIterator]() {
            throw Object.assign(new Error("x"), { status: 500 });
          },
          finalMessage: async () => {
            throw new Error("x");
          },
          abort: () => {},
        };
      },
    };
    const { d, service } = deps({ modelClient: async () => broken });
    const evs = await events(await handleAssistantPost(post({ message: "hola" }), d));
    expect(evs[evs.length - 1].type).toBe("error");
    expect(service.calls.some((c) => c.op === "rpc" && c.table === "assistant_refund_message")).toBe(true);
    expect(service.calls.filter((c) => c.table === "assistant_messages" && (c.payload as { role: string }).role === "assistant")).toHaveLength(0);
  });
});

describe("configuración", () => {
  it("disponible solo con ANTHROPIC_API_KEY y sin ASSISTANT_ENABLED=false; sin clave no carga el SDK", async () => {
    expect(assistantConfigured({})).toBe(false);
    expect(assistantConfigured({ ANTHROPIC_API_KEY: "  " })).toBe(false);
    expect(assistantConfigured({ ANTHROPIC_API_KEY: "k" })).toBe(true);
    expect(assistantConfigured({ ANTHROPIC_API_KEY: "k", ASSISTANT_ENABLED: "false" })).toBe(false);
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    expect(await getModelClient()).toBeNull();
    vi.unstubAllEnvs();
  });

  it("cupo: con los cobros cerrados, 30 al mes; con cobros, el del plan", () => {
    expect(monthlyMessageLimit("pro", false)).toBe(30);
    expect(monthlyMessageLimit("free", true)).toBe(10);
    expect(monthlyMessageLimit("digital", true)).toBe(150);
  });
});
