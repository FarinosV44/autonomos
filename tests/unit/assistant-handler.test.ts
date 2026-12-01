/**
 * POST /api/asistente: sesión y segundo factor (401), mismo origen (403), disponibilidad (503), plan (403),
 * límites (429), validación (400) y el flujo completo en streaming con cliente de Anthropic y Supabase simulados.
 */
import type { User } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { parseSseBuffer, type AssistantStreamEvent } from "@/lib/assistant/shared";
import { handleAssistantPost, NOTICE_REQUIRED, PRIVACY_REQUIRED, sameOrigin, type AssistantDeps } from "@/server/assistant/handler";
import { EMPTY_REPLY } from "@/server/assistant/run";
import { getModelClient } from "@/server/assistant/client";
import { assistantConfigured, monthlyMessageLimit } from "@/server/assistant/config";
import type { ApiMessage, AssistantRequest, ModelClient, StreamEvent } from "@/server/assistant/types";
import { fakeSupabase, type FakeCall, type Responder } from "./assistant-fakes";

const USER = { id: "11111111-1111-4111-8111-111111111111", factors: [] } as unknown as User;
const CONV = "22222222-2222-4222-8222-222222222222";
const CONSENTED = { privacy_accepted_at: "2026-11-30T10:00:00Z", assistant_notice_accepted_at: "2026-11-30T10:05:00Z" };

/** Sesión por defecto: perfil con los consentimientos y una conversación propia (esfuerzo guardado «low»). */
const sessionDefault: Responder = (c) => {
  if (c.table === "profiles") return { data: CONSENTED };
  if (c.table === "assistant_conversations") return { data: { id: CONV, title: "t", effort: "low" } };
  return { data: c.table === "assistant_messages" ? [] : null };
};

function post(body: unknown, headers: Record<string, string> = {}, signal?: AbortSignal) {
  return new Request("https://asesoriafiscaldigital.es/api/asistente", {
    method: "POST",
    signal,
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
  const session = fakeSupabase(sessionRespond ?? sessionDefault);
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
    const ajena = deps({}, (c) => (c.table === "profiles" ? { data: CONSENTED } : { data: null }));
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
  it("disponible solo con ASSISTANT_ENABLED=true Y clave; sin clave no carga el SDK", async () => {
    expect(assistantConfigured({})).toBe(false);
    expect(assistantConfigured({ ANTHROPIC_API_KEY: "k" })).toBe(false);
    expect(assistantConfigured({ ANTHROPIC_API_KEY: "k", ASSISTANT_ENABLED: "false" })).toBe(false);
    expect(assistantConfigured({ ANTHROPIC_API_KEY: "k", ASSISTANT_ENABLED: "1" })).toBe(false);
    expect(assistantConfigured({ ANTHROPIC_API_KEY: "  ", ASSISTANT_ENABLED: "true" })).toBe(false);
    expect(assistantConfigured({ ANTHROPIC_API_KEY: "k", ASSISTANT_ENABLED: "true" })).toBe(true);
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    expect(await getModelClient()).toBeNull();
    vi.unstubAllEnvs();
  });

  it("cupo: con los cobros cerrados, 30 al mes; con cobros, el del plan", () => {
    expect(monthlyMessageLimit("pro", false)).toBe(30);
    expect(monthlyMessageLimit("free", true)).toBe(10);
    expect(monthlyMessageLimit("digital", true)).toBe(100); // límites del plan: 10 / 100 / 500 / 500 (src/content/pricing.ts)
  });
});

/** Una llamada simulada: eventos del streaming y, al final, la respuesta completa o un error (que puede llegar a mitad).
 *  `before` se ejecuta justo antes de fallar (p. ej. para cancelar la petición). */
interface ScriptedCall {
  events: StreamEvent[];
  final?: ApiMessage;
  error?: unknown;
  before?: () => void;
}

function scripted(calls: ScriptedCall[]): ModelClient & { requests: AssistantRequest[] } {
  const requests: AssistantRequest[] = [];
  return {
    requests,
    stream(request) {
      requests.push(JSON.parse(JSON.stringify(request)));
      const call = calls.shift();
      if (!call) throw new Error("sin más llamadas");
      return {
        async *[Symbol.asyncIterator]() {
          for (const e of call.events) yield e;
          if (call.error) {
            call.before?.();
            throw call.error;
          }
        },
        finalMessage: async () => {
          if (!call.final) throw new Error("sin respuesta");
          return call.final;
        },
        abort: () => {},
      };
    },
  };
}

const started = (input: number): StreamEvent => ({ type: "message_start", message: { model: "claude-opus-5-5", usage: { input_tokens: input, output_tokens: 1, cache_read_input_tokens: 500 } } });
const delta = (text: string): StreamEvent => ({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text } });
const rpcCalls = (calls: FakeCall[], name: string) => calls.filter((c) => c.op === "rpc" && c.table === name);
const usageRow = (calls: FakeCall[]) => calls.find((c) => c.table === "assistant_usage" && c.op === "insert")?.payload as Record<string, unknown> | undefined;
const assistantRows = (calls: FakeCall[]) =>
  calls.filter((c) => c.table === "assistant_messages" && c.op === "insert").map((c) => c.payload as { role: string; content: string; status: string }).filter((m) => m.role === "assistant");

describe("consentimientos (en servidor)", () => {
  it("403 sin la política de privacidad aceptada o sin el aviso del asistente reconocido; no consume cupo ni llama al modelo", async () => {
    for (const profile of [{ ...CONSENTED, privacy_accepted_at: null }, { ...CONSENTED, assistant_notice_accepted_at: null }, null]) {
      const { d, service, model } = deps({}, (c) => (c.table === "profiles" ? { data: profile } : { data: null }));
      const res = await handleAssistantPost(post({ message: "hola" }), d);
      expect(res.status).toBe(403);
      const { error } = (await res.json()) as { error: string };
      expect(error).toBe(profile?.privacy_accepted_at ? NOTICE_REQUIRED : PRIVACY_REQUIRED);
      expect(model.calls).toBe(0);
      expect(service.calls).toHaveLength(0);
    }
  });
});

describe("errores a mitad de turno y cupo", () => {
  it("cancelación tras la primera llamada: NO devuelve el cupo, registra lo facturado y guarda lo parcial como truncado", async () => {
    const ac = new AbortController();
    const toolTurn: ApiMessage = {
      id: "m1",
      model: "claude-opus-5-5",
      content: [{ type: "text", text: "Voy a calcularlo." }, { type: "tool_use", id: "t1", name: "calendario", input: { cuantos: 3 } }],
      stop_reason: "tool_use",
      usage: { input_tokens: 100, output_tokens: 40, cache_read_input_tokens: 7000 },
    };
    const abortErr = Object.assign(new Error("Request was aborted."), { name: "AbortError" });
    const model = scripted([
      { events: [started(100), delta("Voy a calcularlo.")], final: toolTurn },
      { events: [started(300), delta("Según tus plazos")], error: abortErr, before: () => ac.abort() },
    ]);
    const { d, service } = deps({ modelClient: async () => model });
    const evs = await events(await handleAssistantPost(post({ message: "¿Cuándo vence el 303?" }, {}, ac.signal), d));
    expect(evs[evs.length - 1].type).toBe("error");
    expect(rpcCalls(service.calls, "assistant_refund_message")).toHaveLength(0);
    expect(usageRow(service.calls)).toMatchObject({ api_calls: 2, input_tokens: 400, status: "error", stop_reason: "aborted" });
    const saved = assistantRows(service.calls);
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ status: "truncated" });
    expect(saved[0].content).toContain("Voy a calcularlo.");
    expect(saved[0].content).toContain("Según tus plazos");
  });

  it("error del API después de empezar la llamada: tampoco devuelve el cupo (ya facturado)", async () => {
    const model = scripted([{ events: [started(120)], error: Object.assign(new Error("overloaded"), { status: 529 }) }]);
    const { d, service } = deps({ modelClient: async () => model });
    const evs = await events(await handleAssistantPost(post({ message: "hola" }), d));
    expect(evs[evs.length - 1]).toMatchObject({ type: "error" });
    expect(rpcCalls(service.calls, "assistant_refund_message")).toHaveLength(0);
    expect(usageRow(service.calls)).toMatchObject({ api_calls: 1, input_tokens: 120, stop_reason: "http_529", status: "error" });
    expect(assistantRows(service.calls)).toHaveLength(0);
  });

  it("respuesta final vacía: se guarda un aviso (nunca una fila vacía) con estado error", async () => {
    const empty: ApiMessage = { id: "m", model: "claude-opus-5-5", content: [{ type: "thinking", thinking: "" }], stop_reason: "end_turn", usage: { input_tokens: 10, output_tokens: 3 } };
    const { d, service } = deps({ modelClient: async () => scripted([{ events: [started(10)], final: empty }]) });
    const evs = await events(await handleAssistantPost(post({ message: "hola" }), d));
    expect(evs[evs.length - 1]).toMatchObject({ type: "done", status: "error", text: EMPTY_REPLY });
    expect(assistantRows(service.calls)).toEqual([expect.objectContaining({ content: EMPTY_REPLY, status: "error" })]);
  });
});

describe("esfuerzo por conversación", () => {
  const reply: ApiMessage = { id: "m", model: "claude-opus-5-5", content: [{ type: "text", text: "Vale." }], stop_reason: "end_turn", usage: { input_tokens: 1, output_tokens: 1 } };

  it("una conversación nueva guarda el esfuerzo de su primer mensaje", async () => {
    const model = scripted([{ events: [], final: reply }]);
    const { d, service } = deps({ modelClient: async () => model });
    await events(await handleAssistantPost(post({ message: "¿Cuánto pago de cuota si gano 2.000 € al mes?" }), d));
    expect(service.calls.find((c) => c.table === "assistant_conversations" && c.op === "insert")?.payload).toMatchObject({ effort: "medium" });
    expect(model.requests[0].output_config).toEqual({ effort: "medium" });
  });

  it("en una conversación existente se usa SIEMPRE el esfuerzo guardado (no cambia y no invalida la caché)", async () => {
    const model = scripted([{ events: [], final: reply }]);
    const { d } = deps({ modelClient: async () => model });
    await events(await handleAssistantPost(post({ message: "¿Cuánto me sale el 303 con 6.000 €?", conversationId: CONV }), d));
    expect(model.requests[0].output_config).toEqual({ effort: "low" });
  });
});
