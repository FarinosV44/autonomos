/**
 * Bucle de un turno con un cliente de Anthropic SIMULADO (sin red): streaming, herramientas, rechazo con descarte,
 * truncado sin ejecutar herramientas, respaldo en servidor y consumo por intento.
 */
import { describe, expect, it, vi } from "vitest";
import { addUsage, echoContent, REFUSAL_MESSAGE, runTurn, type UsageTotals } from "@/server/assistant/run";
import { buildRequest } from "@/server/assistant/prompt";
import type { ApiMessage, AssistantRequest, ContentBlock, ModelClient, StreamEvent } from "@/server/assistant/types";
import type { AssistantStreamEvent } from "@/lib/assistant/shared";
import type { ToolOutcome } from "@/server/assistant/tools";

const ctx = { today: "2026-11-15", entityType: "autonomo", region: null, irpfRegime: "directa", hasEmployees: false, rentsPremises: false, intraEu: false, flatRateActive: false, activityStartYear: null };
const baseRequest = () => buildRequest({ history: [], userText: "¿Cuánto me sale el 303?", context: ctx, effort: "medium" });

function msg(content: ContentBlock[], stop_reason: string, usage: ApiMessage["usage"] = { input_tokens: 100, output_tokens: 50, cache_read_input_tokens: 1000, cache_creation_input_tokens: 0 }): ApiMessage {
  return { id: "msg", model: "claude-opus-5-5", content, stop_reason, usage };
}

/** Cliente falso: cada llamada a stream() consume la siguiente respuesta y emite sus textos como deltas. */
function fakeClient(responses: ApiMessage[]) {
  const requests: AssistantRequest[] = [];
  const client: ModelClient = {
    stream(request) {
      requests.push(JSON.parse(JSON.stringify(request)));
      const m = responses.shift();
      if (!m) throw new Error("sin más respuestas");
      const events: StreamEvent[] = m.content.flatMap((b, index): StreamEvent[] =>
        b.type === "text" ? [{ type: "content_block_start", index, content_block: { type: "text", text: "" } }, { type: "content_block_delta", index, delta: { type: "text_delta", text: b.text as string } }] : [{ type: "content_block_start", index, content_block: b }],
      );
      return {
        async *[Symbol.asyncIterator]() {
          for (const e of events) yield e;
        },
        finalMessage: async () => m,
        abort: () => {},
      };
    },
  };
  return { client, requests };
}

const okTool = (sources = [{ title: "Ley 37/1992 del IVA", url: "https://www.boe.es/buscar/act.php?id=BOE-A-1992-28740" }]): ToolOutcome => ({ content: "{\"resultado\":1680}", isError: false, sources, pages: [{ title: "Modelo 303", url: "/modelos/modelo-303/" }] });

function collect() {
  const events: AssistantStreamEvent[] = [];
  return { events, emit: (e: AssistantStreamEvent) => events.push(e) };
}

describe("runTurn", () => {
  it("respuesta directa: texto en streaming y estado ok", async () => {
    const { client } = fakeClient([msg([{ type: "thinking", thinking: "" }, { type: "text", text: "El IVA es un impuesto." }], "end_turn")]);
    const { events, emit } = collect();
    const r = await runTurn({ client, request: baseRequest(), runTool: vi.fn(), emit });
    expect(r).toMatchObject({ status: "ok", text: "El IVA es un impuesto.", apiCalls: 1 });
    expect(events).toContainEqual({ type: "text", delta: "El IVA es un impuesto." });
  });

  it("bucle de herramientas: ejecuta, devuelve el contenido (thinking incluido) y cita fuentes", async () => {
    const toolTurn = msg([{ type: "thinking", thinking: "", signature: "sig" }, { type: "tool_use", id: "t1", name: "calcular", input: { calculadora: "modelo-303", datos: "{}" } }], "tool_use");
    const { client, requests } = fakeClient([toolTurn, msg([{ type: "text", text: "Te sale a ingresar 1.680 €. Detalle en /modelos/modelo-303/." }], "end_turn")]);
    const runTool = vi.fn(async () => okTool());
    const { events, emit } = collect();
    const r = await runTurn({ client, request: baseRequest(), runTool, emit });
    expect(runTool).toHaveBeenCalledWith("calcular", { calculadora: "modelo-303", datos: "{}" });
    expect(events).toContainEqual({ type: "tool", name: "calcular", label: "Calculando con el motor fiscal" });
    const second = requests[1].messages;
    expect(second[second.length - 2]).toEqual({ role: "assistant", content: toolTurn.content });
    expect(second[second.length - 1]).toEqual({ role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "{\"resultado\":1680}" }] });
    // El esfuerzo y el prefijo no cambian entre llamadas del mismo turno (caché).
    expect(requests[1].output_config).toEqual(requests[0].output_config);
    expect(JSON.stringify(requests[1].system)).toBe(JSON.stringify(requests[0].system));
    expect(r.sources.map((s) => s.url)).toEqual(["https://www.boe.es/buscar/act.php?id=BOE-A-1992-28740", "/modelos/modelo-303/"]);
    expect(r.usage).toEqual({ input_tokens: 200, output_tokens: 100, cache_read_input_tokens: 2000, cache_creation_input_tokens: 0 });
  });

  it("una página propia que la respuesta no cita no se muestra como fuente", async () => {
    const { client } = fakeClient([msg([{ type: "tool_use", id: "t1", name: "buscar_contenido", input: {} }], "tool_use"), msg([{ type: "text", text: "Respuesta sin enlaces." }], "end_turn")]);
    const r = await runTurn({ client, request: baseRequest(), runTool: async () => okTool([]), emit: () => {} });
    expect(r.sources).toEqual([]);
  });

  it("rechazo: descarta lo parcial, no ejecuta herramientas y responde con un mensaje en español", async () => {
    const { client } = fakeClient([msg([{ type: "text", text: "Parcial…" }, { type: "tool_use", id: "t1", name: "calcular", input: {} }], "refusal")]);
    const runTool = vi.fn();
    const { events, emit } = collect();
    const r = await runTurn({ client, request: baseRequest(), runTool, emit });
    expect(runTool).not.toHaveBeenCalled();
    expect(events).toContainEqual({ type: "discard" });
    expect(r).toMatchObject({ status: "refusal", text: REFUSAL_MESSAGE, sources: [] });
  });

  it("max_tokens con una herramienta a medias: no se ejecuta y el turno queda truncado", async () => {
    const { client } = fakeClient([msg([{ type: "tool_use", id: "t1", name: "calcular", input: { calculadora: "vat" } }], "max_tokens")]);
    const runTool = vi.fn();
    const r = await runTurn({ client, request: baseRequest(), runTool, emit: () => {} });
    expect(runTool).not.toHaveBeenCalled();
    expect(r.status).toBe("truncated");
  });

  it("tope de llamadas por turno: no entra en bucle infinito", async () => {
    const loop = () => msg([{ type: "tool_use", id: "t", name: "calcular", input: {} }], "tool_use");
    const { client, requests } = fakeClient([loop(), loop(), loop(), loop(), loop(), loop()]);
    const r = await runTurn({ client, request: baseRequest(), runTool: async () => okTool(), emit: () => {} });
    expect(requests).toHaveLength(5);
    expect(r.status).toBe("truncated");
  });
});

describe("respaldo en servidor y consumo", () => {
  it("tras un respaldo a mitad de respuesta, antes del bloque fallback solo se devuelve el texto", () => {
    const content: ContentBlock[] = [
      { type: "thinking", thinking: "", signature: "a" },
      { type: "text", text: "Parcial " },
      { type: "tool_use", id: "x", name: "calcular", input: {} },
      { type: "fallback", from: { model: "claude-opus-5-5" }, to: { model: "claude-opus-5" } },
      { type: "thinking", thinking: "", signature: "b" },
      { type: "tool_use", id: "y", name: "calcular", input: {} },
    ];
    expect(echoContent(content).map((b) => b.type)).toEqual(["text", "fallback", "thinking", "tool_use"]);
    const plain: ContentBlock[] = [{ type: "thinking", thinking: "", signature: "a" }, { type: "text", text: "x" }];
    expect(echoContent(plain)).toBe(plain);
  });

  it("marca el respaldo y registra el modelo que respondió", async () => {
    const m = { ...msg([{ type: "fallback", from: { model: "claude-opus-5-5" }, to: { model: "claude-opus-5" } }, { type: "text", text: "Hola" }], "end_turn"), model: "claude-opus-5" };
    const { client } = fakeClient([m]);
    const r = await runTurn({ client, request: baseRequest(), runTool: vi.fn(), emit: () => {} });
    expect(r).toMatchObject({ fallback: true, model: "claude-opus-5", status: "ok" });
  });

  it("el consumo suma usage.iterations (cada intento) y si no vienen, el total", () => {
    const acc: UsageTotals = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
    addUsage(acc, { input_tokens: 5, output_tokens: 5, iterations: [{ type: "message", input_tokens: 10, output_tokens: 2 }, { type: "fallback_message", input_tokens: 20, output_tokens: 30, cache_read_input_tokens: 7 }] });
    addUsage(acc, { input_tokens: 1, output_tokens: 1, cache_creation_input_tokens: 3, cache_read_input_tokens: null });
    expect(acc).toEqual({ input_tokens: 31, output_tokens: 33, cache_read_input_tokens: 7, cache_creation_input_tokens: 3 });
  });

  it("un error del API se propaga al llamador (que devuelve el cupo)", async () => {
    const client: ModelClient = {
      stream() {
        return {
          async *[Symbol.asyncIterator]() {
            throw Object.assign(new Error("overloaded"), { status: 529 });
          },
          finalMessage: async () => msg([], "end_turn"),
          abort: () => {},
        };
      },
    };
    await expect(runTurn({ client, request: baseRequest(), runTool: vi.fn(), emit: () => {} })).rejects.toMatchObject({ status: 529 });
  });
});
