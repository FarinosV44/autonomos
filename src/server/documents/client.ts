import "server-only";
import { documentAiConfigured } from "./config";

/**
 * Cliente de Anthropic para la lectura de documentos (SDK oficial `@anthropic-ai/sdk`, Messages API sin beta).
 * Se carga en tiempo de ejecución con import() no analizado por el empaquetador, como el del asistente: sin clave o
 * con la función apagada no se carga nada. La clave sale SOLO de ANTHROPIC_API_KEY y nunca se registra ni se devuelve.
 */
const SDK_MODULE = "@anthropic-ai/sdk";

export interface MediaBlock {
  type: "image" | "document";
  source: { type: "base64"; media_type: "image/jpeg" | "application/pdf"; data: string };
}

/** Petición de lectura (Messages API). Sin herramientas, sin `thinking`, sin `temperature`: ver config.ts. */
export interface ExtractionRequest {
  model: string;
  max_tokens: number;
  system: Array<{ type: "text"; text: string; cache_control?: { type: "ephemeral" } }>;
  messages: Array<{ role: "user"; content: Array<MediaBlock | { type: "text"; text: string }> }>;
  output_config: { effort: "low" | "medium"; format: { type: "json_schema"; schema: Record<string, unknown> } };
}

export interface ExtractionResponse {
  model?: string;
  stop_reason: string | null;
  content: Array<{ type: string; text?: string }>;
  usage?: { input_tokens?: number | null; output_tokens?: number | null; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null } | null;
}

export interface DocumentModelClient {
  create(request: ExtractionRequest, options?: { signal?: AbortSignal }): Promise<ExtractionResponse>;
}

interface SdkClient {
  messages: { create(body: ExtractionRequest, options?: { signal?: AbortSignal }): Promise<ExtractionResponse> };
}
type SdkConstructor = new (options: { apiKey: string; maxRetries?: number; timeout?: number }) => SdkClient;

let loading: Promise<DocumentModelClient | null> | null = null;

async function load(): Promise<DocumentModelClient | null> {
  const mod: { default?: SdkConstructor; Anthropic?: SdkConstructor } = await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ SDK_MODULE);
  const Anthropic = mod.default ?? mod.Anthropic;
  if (!Anthropic) return null;
  const sdk = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY!.trim(), maxRetries: 2, timeout: 120_000 });
  return { create: (request, options) => sdk.messages.create(request, { signal: options?.signal }) };
}

/** Cliente listo, o null si la función está apagada, falta la clave o el SDK no se puede cargar. */
export function getDocumentModelClient(): Promise<DocumentModelClient | null> {
  if (!documentAiConfigured()) return Promise.resolve(null);
  loading ??= load().catch(() => {
    loading = null;
    return null;
  });
  return loading;
}
