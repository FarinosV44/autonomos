import "server-only";
import { assistantConfigured } from "./config";
import type { ApiMessage, AssistantRequest, ModelClient, ModelStream, StreamEvent } from "./types";

/**
 * Cliente de Anthropic (SDK oficial `@anthropic-ai/sdk`, endpoint beta de mensajes por el respaldo en servidor).
 *
 * El SDK se carga en tiempo de ejecución con import() no analizado por el empaquetador: así el resto de la aplicación
 * compila y funciona aunque el paquete aún no esté instalado o no haya clave (el asistente queda «no disponible»).
 * La clave sale SOLO de ANTHROPIC_API_KEY y nunca se registra ni se devuelve.
 */
const SDK_MODULE = "@anthropic-ai/sdk";

interface SdkClient {
  beta: { messages: { stream(body: AssistantRequest, options?: { signal?: AbortSignal }): AsyncIterable<StreamEvent> & { finalMessage(): Promise<ApiMessage>; abort(): void } } };
}
type SdkConstructor = new (options: { apiKey: string; maxRetries?: number; timeout?: number }) => SdkClient;

let loading: Promise<ModelClient | null> | null = null;

async function load(): Promise<ModelClient | null> {
  const mod: { default?: SdkConstructor; Anthropic?: SdkConstructor } = await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ SDK_MODULE);
  const Anthropic = mod.default ?? mod.Anthropic;
  if (!Anthropic) return null;
  const sdk = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY!.trim(), maxRetries: 2, timeout: 120_000 });
  return {
    stream(request: AssistantRequest, options: { signal?: AbortSignal }): ModelStream {
      return sdk.beta.messages.stream(request, { signal: options.signal });
    },
  };
}

/** Cliente listo, o null si falta la clave, está desactivado o el SDK no se puede cargar. */
export function getModelClient(): Promise<ModelClient | null> {
  if (!assistantConfigured()) return Promise.resolve(null);
  loading ??= load().catch(() => {
    loading = null;
    return null;
  });
  return loading;
}

/** Estado HTTP de un error del SDK (APIError lleva `status`); null si no es un error del API. */
export function apiErrorStatus(err: unknown): number | null {
  if (err && typeof err === "object" && "status" in err && typeof (err as { status: unknown }).status === "number") return (err as { status: number }).status;
  return null;
}
