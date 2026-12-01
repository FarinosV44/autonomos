import "server-only";
import { sanitizeSources, type AssistantSource, type AssistantStatus, type AssistantStreamEvent } from "@/lib/assistant/shared";
import { SITE } from "@/content/site";
import { MAX_TOOL_ITERATIONS } from "./config";
import { TOOL_LABELS, type ToolOutcome } from "./tools";
import type { ApiMessage, AssistantRequest, ContentBlock, MessageParam, ModelClient, ToolResultBlockParam, ToolUseBlock, Usage } from "./types";

export const REFUSAL_MESSAGE =
  "No puedo ayudarte con esta consulta. Si es una duda fiscal de tu actividad, prueba a formularla de otra manera o pide que la revise un asesor.";
export const TRUNCATED_NOTE = "\n\n(Respuesta incompleta: la consulta necesitaba demasiados pasos. Pide que la revise un asesor o divídela en preguntas más concretas.)";
/** Respuesta final sin texto: nunca se guarda una fila vacía; se avisa al usuario y el turno queda como error. */
export const EMPTY_REPLY = "No he podido generar una respuesta a esta consulta. Prueba a formularla de otra manera o pide que la revise un asesor.";

export interface UsageTotals {
  input_tokens: number;
  output_tokens: number;
  cache_read_input_tokens: number;
  cache_creation_input_tokens: number;
}

export interface TurnResult {
  text: string;
  status: AssistantStatus;
  sources: AssistantSource[];
  usage: UsageTotals;
  model: string;
  fallback: boolean;
  apiCalls: number;
  stopReason: string | null;
}

/**
 * Error del API o de red a mitad de turno. Lleva lo ya consumido (`partial`: llamadas facturadas, tokens, modelo y el
 * texto recibido hasta el fallo) para que el llamador lo registre, no devuelva el cupo si hubo gasto y guarde lo parcial.
 */
export class TurnError extends Error {
  readonly original: unknown;
  readonly partial: TurnResult;
  constructor(original: unknown, partial: TurnResult) {
    super(original instanceof Error ? original.message : "Error del modelo");
    this.name = "TurnError";
    this.original = original;
    this.partial = partial;
  }
}

const n = (v: number | null | undefined) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);

/** Suma el consumo de una respuesta: usage.iterations (un elemento por intento, con respaldo) o, si no viene, el total. */
export function addUsage(acc: UsageTotals, usage: Usage | null | undefined): void {
  if (!usage) return;
  const parts = usage.iterations && usage.iterations.length > 0 ? usage.iterations : [usage];
  for (const p of parts) {
    acc.input_tokens += n(p.input_tokens);
    acc.output_tokens += n(p.output_tokens);
    acc.cache_read_input_tokens += n(p.cache_read_input_tokens);
    acc.cache_creation_input_tokens += n(p.cache_creation_input_tokens);
  }
}

/**
 * Consumo parcial de una llamada en streaming: message_start trae la entrada y message_delta los contadores acumulados.
 * Gana el último valor numérico de cada campo (así se puede registrar lo facturado aunque la llamada se corte).
 */
export function mergeUsage(base: Usage | undefined, next: Usage | null | undefined): Usage | undefined {
  if (!next) return base;
  const out: Usage = { ...(base ?? {}) };
  for (const key of ["input_tokens", "output_tokens", "cache_read_input_tokens", "cache_creation_input_tokens"] as const) {
    const v = next[key];
    if (typeof v === "number") out[key] = v;
  }
  if (Array.isArray(next.iterations) && next.iterations.length > 0) out.iterations = next.iterations;
  return out;
}

/** ¿Ha respondido un modelo de respaldo? Por el bloque `fallback` del contenido o por un intento `fallback_message`. */
export function usedFallback(message: Pick<ApiMessage, "content" | "usage">): boolean {
  if (message.content.some((b) => b.type === "fallback")) return true;
  return (message.usage?.iterations ?? []).some((it) => it?.type === "fallback_message");
}

const isToolUse = (b: ContentBlock): b is ToolUseBlock => b.type === "tool_use" && typeof b.id === "string" && typeof b.name === "string";
const textOf = (content: ContentBlock[]) => content.filter((b) => b.type === "text" && typeof b.text === "string").map((b) => b.text as string).join("");
const joinText = (a: string, b: string) => (a && b ? `${a}\n\n${b}` : a || b);

/**
 * Contenido de la respuesta que se devuelve al modelo en el bucle de herramientas. Sin respaldo, tal cual (los
 * bloques de razonamiento se devuelven sin tocar). Tras un respaldo a mitad de respuesta, antes del ÚLTIMO bloque
 * `fallback` solo se conserva el texto (fuera thinking, redacted_thinking, tool_use y tipos desconocidos), el bloque
 * `fallback` se queda en su sitio y lo posterior va íntegro (documentación de Anthropic, «Echoing fallback turns back»).
 */
export function echoContent(content: ContentBlock[]): ContentBlock[] {
  let last = -1;
  content.forEach((b, i) => {
    if (b.type === "fallback") last = i;
  });
  if (last < 0) return content;
  return content.filter((b, i) => i >= last || b.type === "text");
}

/** ¿La respuesta cita esta página (por ruta o por URL absoluta)? */
function cites(text: string, page: AssistantSource): boolean {
  return text.includes(page.url) || text.includes(`${SITE.url}${page.url}`);
}

export interface RunTurnOptions {
  client: ModelClient;
  request: AssistantRequest;
  runTool: (name: string, input: unknown) => Promise<ToolOutcome>;
  emit: (event: AssistantStreamEvent) => void;
  signal?: AbortSignal;
}

/**
 * Un turno completo: streaming de texto al navegador, bucle de herramientas (validadas y ejecutadas en servidor),
 * tratamiento de stop_reason (refusal, max_tokens, pause_turn) y consumo acumulado. Un error del API, de red o una
 * cancelación se propaga como TurnError con lo ya consumido; el llamador decide el mensaje y si devuelve el cupo.
 */
export async function runTurn(opts: RunTurnOptions): Promise<TurnResult> {
  const usage: UsageTotals = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
  const messages: MessageParam[] = [...opts.request.messages];
  const sources: AssistantSource[] = [];
  const pages: AssistantSource[] = [];
  let text = "";
  let model = opts.request.model;
  let fallback = false;
  let apiCalls = 0;
  let stopReason: string | null = null;

  const finish = (status: AssistantStatus, finalText: string): TurnResult => {
    // Un turno «ok» sin texto no deja una fila vacía: se responde con un aviso y queda como error (fuera del historial).
    const empty = status === "ok" && finalText.trim() === "";
    const shown = empty ? EMPTY_REPLY : finalText;
    const final: AssistantStatus = empty ? "error" : status;
    return {
      text: shown,
      status: final,
      sources: final === "refusal" || final === "error" ? [] : sanitizeSources([...sources, ...pages.filter((p) => cites(shown, p))], 8),
      usage,
      model,
      fallback,
      apiCalls,
      stopReason,
    };
  };

  for (let iteration = 0; iteration < MAX_TOOL_ITERATIONS; iteration++) {
    let streamed = "";
    let started = false;
    let callUsage: Usage | undefined;
    let message: ApiMessage;
    try {
      const stream = opts.client.stream({ ...opts.request, messages }, { signal: opts.signal });
      let separatorPending = text.length > 0;
      for await (const ev of stream) {
        if (ev.type === "message_start") {
          started = true;
          callUsage = mergeUsage(callUsage, ev.message?.usage);
          if (typeof ev.message?.model === "string" && ev.message.model) model = ev.message.model;
        }
        if (ev.type === "message_delta") callUsage = mergeUsage(callUsage, ev.usage);
        if (ev.type === "content_block_start" && ev.content_block?.type === "fallback") fallback = true;
        if (ev.type === "content_block_start" && ev.content_block?.type === "tool_use" && typeof ev.content_block.name === "string") {
          opts.emit({ type: "tool", name: ev.content_block.name, label: TOOL_LABELS[ev.content_block.name] ?? "Consultando" });
        }
        if (ev.type === "content_block_delta" && ev.delta?.type === "text_delta" && ev.delta.text) {
          if (separatorPending) {
            opts.emit({ type: "text", delta: "\n\n" });
            separatorPending = false;
          }
          streamed += ev.delta.text;
          opts.emit({ type: "text", delta: ev.delta.text });
        }
      }
      message = await stream.finalMessage();
    } catch (err) {
      // Una llamada que ya empezó (message_start) se factura: se registra su consumo parcial. El texto recibido hasta
      // aquí se devuelve en el error para guardarlo como respuesta truncada.
      if (started) {
        apiCalls += 1;
        addUsage(usage, callUsage);
      }
      throw new TurnError(err, finish("truncated", joinText(text, streamed)));
    }
    apiCalls += 1;
    addUsage(usage, message.usage);
    model = message.model || model;
    stopReason = message.stop_reason;
    if (usedFallback(message)) fallback = true;

    // Rechazo (de toda la cadena, con respaldo incluido): se descarta lo parcial y no se ejecuta ninguna herramienta.
    if (message.stop_reason === "refusal") {
      opts.emit({ type: "discard" });
      return finish("refusal", REFUSAL_MESSAGE);
    }

    const chunk = textOf(message.content);
    if (chunk) text = joinText(text, chunk);
    // Lo que se devuelve al modelo y lo que se ejecuta salen del MISMO contenido: tras un respaldo, los tool_use
    // anteriores al último bloque `fallback` se descartan y no se ejecutan.
    const echoed = echoContent(message.content);
    const toolUses = echoed.filter(isToolUse);

    if (message.stop_reason === "pause_turn") {
      messages.push({ role: "assistant", content: echoed });
      continue;
    }
    // Una entrada de herramienta cortada por max_tokens puede parecer válida: nunca se ejecuta.
    if (message.stop_reason === "max_tokens") return finish("truncated", text ? `${text}${TRUNCATED_NOTE}` : TRUNCATED_NOTE.trim());
    if (message.stop_reason !== "tool_use" || toolUses.length === 0) return finish("ok", text);

    if (iteration === MAX_TOOL_ITERATIONS - 1) break;
    messages.push({ role: "assistant", content: echoed });
    const results: ToolResultBlockParam[] = [];
    for (const call of toolUses) {
      const outcome = await opts.runTool(call.name, call.input);
      sources.push(...outcome.sources);
      pages.push(...outcome.pages);
      results.push({ type: "tool_result", tool_use_id: call.id, content: outcome.content, ...(outcome.isError ? { is_error: true } : {}) });
    }
    messages.push({ role: "user", content: results });
  }
  const note = TRUNCATED_NOTE.trim();
  opts.emit({ type: "text", delta: text ? `\n\n${note}` : note });
  return finish("truncated", text ? `${text}\n\n${note}` : note);
}
