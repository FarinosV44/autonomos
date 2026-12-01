import "server-only";
import { costMicroUsd, ZERO_USAGE, type TokenUsage } from "@/lib/documents/cost";
import { parseModelJson, type Extraction } from "@/lib/documents/extraction";
import { escalationReason, validateExtraction, type Validation, type ValidationContext } from "@/lib/documents/validate";
import type { DocumentModelClient, ExtractionResponse } from "./client";
import { ESCALATION_EFFORT, ESCALATION_MAX_TOKENS, ESCALATION_MODEL, EXTRACTION_MODEL, PRIMARY_EFFORT, PRIMARY_MAX_TOKENS } from "./config";
import { buildExtractionRequest, type PreparedMedia } from "./prompt";

/** Una llamada al modelo, para el registro de consumo (sin contenido del documento). */
export interface AttemptLog {
  model: string;
  effort: "low" | "medium";
  usage: TokenUsage;
  costMicroUsd: number;
  stopReason: string | null;
  status: "ok" | "invalid" | "refusal" | "error";
  /** Por qué se repitió con el modelo mayor (solo en la primera llamada cuando hubo escalado). */
  escalationReason: string | null;
  httpStatus: number | null;
}

export type ExtractOutcome =
  | { ok: true; extraction: Extraction; validation: Validation; model: string; escalated: boolean; attempts: AttemptLog[] }
  | { ok: false; reason: "model_unavailable" | "invalid_output" | "refusal" | "daily_limit"; attempts: AttemptLog[] };

const n = (v: number | null | undefined) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
function usageOf(r: ExtractionResponse): TokenUsage {
  const u = r.usage;
  if (!u) return { ...ZERO_USAGE };
  return { input_tokens: n(u.input_tokens), output_tokens: n(u.output_tokens), cache_read_input_tokens: n(u.cache_read_input_tokens), cache_creation_input_tokens: n(u.cache_creation_input_tokens) };
}

export function apiErrorStatus(err: unknown): number | null {
  if (err && typeof err === "object" && "status" in err && typeof (err as { status: unknown }).status === "number") return (err as { status: number }).status;
  return null;
}

type Attempt =
  | { kind: "parsed"; extraction: Extraction; validation: Validation; log: AttemptLog }
  | { kind: "failed"; reason: "invalid_output" | "refusal"; log: AttemptLog }
  | { kind: "error"; log: AttemptLog };

async function attempt(client: DocumentModelClient, model: string, effort: "low" | "medium", maxTokens: number, media: PreparedMedia, ctx: ValidationContext, signal?: AbortSignal): Promise<Attempt> {
  const base = { model, effort, escalationReason: null };
  let res: ExtractionResponse;
  try {
    res = await client.create(buildExtractionRequest(model, effort, maxTokens, media), { signal });
  } catch (err) {
    // Un error del API (o de red) no se factura: consumo cero.
    return { kind: "error", log: { ...base, usage: { ...ZERO_USAGE }, costMicroUsd: 0, stopReason: null, status: "error", httpStatus: apiErrorStatus(err) } };
  }
  const usage = usageOf(res);
  const servedBy = typeof res.model === "string" && res.model ? res.model : model;
  const log = { ...base, model: servedBy, usage, costMicroUsd: costMicroUsd(servedBy, usage), stopReason: res.stop_reason ?? null, httpStatus: null };
  if (res.stop_reason === "refusal") return { kind: "failed", reason: "refusal", log: { ...log, status: "refusal" } };
  // Cortada por max_tokens: el JSON puede parecer válido y estar incompleto. Nunca se usa.
  if (res.stop_reason === "max_tokens") return { kind: "failed", reason: "invalid_output", log: { ...log, status: "invalid" } };
  const text = res.content
    .filter((b) => b.type === "text" && typeof b.text === "string")
    .map((b) => b.text)
    .join("");
  const parsed = parseModelJson(text);
  if (!parsed.ok) return { kind: "failed", reason: "invalid_output", log: { ...log, status: "invalid" } };
  return { kind: "parsed", extraction: parsed.extraction, validation: validateExtraction(parsed.extraction, ctx), log: { ...log, status: "ok" } };
}

/**
 * Lectura con escalado: primero el modelo económico (Haiku); si la salida no vale (esquema, rechazo, cortada) o la
 * validación determinista falla o la confianza es baja, se repite UNA vez con el modelo mayor (Opus). Un error del
 * API en la primera llamada NO escala (sería pagar el modelo caro por una caída): el documento queda para reintentar.
 * Se registran todas las llamadas.
 */
export async function extractDocument(
  client: DocumentModelClient,
  media: PreparedMedia,
  ctx: ValidationContext,
  signal?: AbortSignal,
  /** Reserva cada llamada en el tope diario del usuario; si no queda, no se llama. */
  beforeCall: (model: string) => Promise<boolean> = async () => true,
): Promise<ExtractOutcome> {
  if (!(await beforeCall(EXTRACTION_MODEL))) return { ok: false, reason: "daily_limit", attempts: [] };
  const first = await attempt(client, EXTRACTION_MODEL, PRIMARY_EFFORT, PRIMARY_MAX_TOKENS, media, ctx, signal);
  if (first.kind === "error") return { ok: false, reason: "model_unavailable", attempts: [first.log] };
  const reason = first.kind === "failed" ? first.reason : escalationReason(first.extraction, first.validation);
  if (first.kind === "parsed" && reason === null) return { ok: true, extraction: first.extraction, validation: first.validation, model: first.log.model, escalated: false, attempts: [first.log] };

  const firstLog: AttemptLog = { ...first.log, escalationReason: reason };
  if (!(await beforeCall(ESCALATION_MODEL))) {
    // Sin margen diario para repetir: se queda la primera lectura si es utilizable (para revisar).
    if (first.kind === "parsed") return { ok: true, extraction: first.extraction, validation: first.validation, model: first.log.model, escalated: false, attempts: [{ ...firstLog, escalationReason: "daily_limit" }] };
    return { ok: false, reason: "daily_limit", attempts: [firstLog] };
  }
  const second = await attempt(client, ESCALATION_MODEL, ESCALATION_EFFORT, ESCALATION_MAX_TOKENS, media, ctx, signal);
  const attempts = [firstLog, second.log];
  if (second.kind === "parsed") return { ok: true, extraction: second.extraction, validation: second.validation, model: second.log.model, escalated: true, attempts };
  // El modelo mayor no ha dado nada válido: si la primera lectura era utilizable, se queda esa (para revisar).
  if (first.kind === "parsed") return { ok: true, extraction: first.extraction, validation: first.validation, model: first.log.model, escalated: true, attempts };
  if (second.kind === "error") return { ok: false, reason: "model_unavailable", attempts };
  return { ok: false, reason: second.reason === "refusal" && first.reason === "refusal" ? "refusal" : "invalid_output", attempts };
}
