import "server-only";

/**
 * Tipos mínimos de la Messages API (beta) que usa el asistente. El cliente real es el SDK oficial
 * `@anthropic-ai/sdk` (src/server/assistant/client.ts), que se carga en tiempo de ejecución; estos tipos describen
 * solo la parte que tocamos y permiten probar todo con un cliente simulado.
 */

export type Effort = "low" | "medium";

export interface CacheControl {
  type: "ephemeral";
}

export interface TextBlockParam {
  type: "text";
  text: string;
  cache_control?: CacheControl;
}

export interface ToolResultBlockParam {
  type: "tool_result";
  tool_use_id: string;
  content: string;
  is_error?: boolean;
}

/** Bloque de contenido de una respuesta (text, thinking, redacted_thinking, tool_use, fallback…). */
export interface ContentBlock {
  type: string;
  [key: string]: unknown;
}

export interface ToolUseBlock extends ContentBlock {
  type: "tool_use";
  id: string;
  name: string;
  input: unknown;
}

export interface MessageParam {
  /** «system» en mitad de la conversación: canal del operador (modelos que lo admiten, como claude-opus-5-5). */
  role: "user" | "assistant" | "system";
  content: string | ReadonlyArray<TextBlockParam | ToolResultBlockParam | ContentBlock>;
}

export interface JsonSchemaObject {
  type: "object";
  properties: Record<string, unknown>;
  required: string[];
  additionalProperties: false;
}

export interface ToolDefinition {
  name: string;
  description: string;
  strict: true;
  input_schema: JsonSchemaObject;
}

export interface AssistantRequest {
  model: string;
  max_tokens: number;
  betas: readonly string[];
  fallbacks: "default";
  output_config: { effort: Effort };
  /** Caché automática del final de la conversación (se mueve sola turno a turno). */
  cache_control: CacheControl;
  system: readonly TextBlockParam[];
  tools: readonly ToolDefinition[];
  messages: readonly MessageParam[];
}

export interface UsageIteration {
  type?: string;
  input_tokens?: number | null;
  output_tokens?: number | null;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
}

export interface Usage {
  input_tokens?: number | null;
  output_tokens?: number | null;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
  /** Un elemento por intento (incluidos los de un modelo de respaldo): fuente de verdad para la facturación. */
  iterations?: UsageIteration[] | null;
}

export interface ApiMessage {
  id: string;
  model: string;
  content: ContentBlock[];
  stop_reason: string | null;
  stop_details?: { category?: string | null } | null;
  usage: Usage;
}

export interface StreamEvent {
  type: string;
  index?: number;
  delta?: { type: string; text?: string };
  content_block?: ContentBlock;
  /** message_start: modelo y consumo inicial (entrada y caché). */
  message?: { model?: string; usage?: Usage | null };
  /** message_delta: contadores acumulados de la llamada. */
  usage?: Usage | null;
}

export interface ModelStream extends AsyncIterable<StreamEvent> {
  finalMessage(): Promise<ApiMessage>;
  abort(): void;
}

export interface ModelClient {
  stream(request: AssistantRequest, options: { signal?: AbortSignal }): ModelStream;
}
