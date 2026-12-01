import "server-only";
import { getPlan, PRICING_APPROVED, type PlanId } from "@/content/pricing";
import type { Effort } from "./types";

/**
 * Configuración del asistente fiscal en UN solo sitio (ver docs/ASSISTANT.md).
 *
 * Modelo: claude-opus-5-5 (Opus actual, 4 $ / 20 $ por millón de tokens de entrada / salida; lectura de caché 0,20 $).
 * El razonamiento va siempre activado en este modelo: NO se envía `thinking` (ni disabled ni budget_tokens, ambos 400);
 * la profundidad se controla con output_config.effort.
 */
export const ASSISTANT_MODEL = "claude-opus-5-5";

/** Respaldo en servidor ante un rechazo de los clasificadores: el API reintenta en el modelo recomendado. */
export const FALLBACK_BETA = "server-side-fallback-2026-07-01";

/**
 * Tope de salida por llamada. El razonamiento cuenta dentro de max_tokens, así que se deja margen; es un tope de
 * seguridad, no un objetivo (solo se factura lo generado).
 */
export const MAX_TOKENS: Record<Effort, number> = { low: 4000, medium: 8000 };

/** Llamadas al modelo por turno (cada uso de herramientas es una llamada más). */
export const MAX_TOOL_ITERATIONS = 5;

/** Historial que se reenvía: últimos mensajes y tope de caracteres (los más antiguos se descartan primero). */
export const HISTORY_MAX_MESSAGES = 12;
export const HISTORY_MAX_CHARS = 24_000;
/** Una respuesta antigua muy larga se recorta al reenviarla. */
export const HISTORY_MESSAGE_MAX_CHARS = 6_000;

/** Con los cobros cerrados no hay plan: cupo prudente por usuario y mes. */
export const DEFAULT_MONTHLY_MESSAGES = Number(process.env.ASSISTANT_DEFAULT_MONTHLY_MESSAGES ?? 30);

/** Mensajes por minuto y usuario (además del cupo mensual). */
export const ASSISTANT_PER_MINUTE = Number(process.env.RATE_LIMIT_ASSISTANT_PER_MIN ?? 6);

/** El asistente funciona si hay clave de Anthropic y no se ha desactivado con ASSISTANT_ENABLED=false. */
export function assistantConfigured(env: Record<string, string | undefined> = process.env): boolean {
  return env.ASSISTANT_ENABLED !== "false" && Boolean(env.ANTHROPIC_API_KEY && env.ANTHROPIC_API_KEY.trim());
}

/** Cupo mensual: el del plan con los cobros activos; si no, el prudente por defecto. */
export function monthlyMessageLimit(plan: PlanId, enforced: boolean = PRICING_APPROVED): number {
  if (!enforced) return clampLimit(DEFAULT_MONTHLY_MESSAGES);
  return clampLimit(getPlan(plan).limits.assistantMessagesPerMonth);
}

function clampLimit(n: number): number {
  return Number.isFinite(n) ? Math.max(0, Math.min(100_000, Math.floor(n))) : 0;
}
