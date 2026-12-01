import "server-only";
import { getPlan, PRICING_APPROVED, type PlanId } from "@/content/pricing";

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
 * Tope de salida por llamada, igual con cualquier esfuerzo. El razonamiento cuenta dentro de max_tokens, así que se deja
 * margen holgado; es un tope de seguridad, no un objetivo (solo se factura lo generado). Siempre se llama con streaming,
 * así que no aplica la comprobación de 10 minutos que el SDK hace a las peticiones sin streaming.
 */
export const MAX_TOKENS = 16_000;

/** Llamadas al modelo por turno (cada uso de herramientas es una llamada más). */
export const MAX_TOOL_ITERATIONS = 5;

/** Historial que se reenvía: últimos mensajes y tope de caracteres (los más antiguos se descartan primero). */
export const HISTORY_MAX_MESSAGES = 12;
export const HISTORY_MAX_CHARS = 24_000;
/** Una respuesta antigua muy larga se recorta al reenviarla. */
export const HISTORY_MESSAGE_MAX_CHARS = 6_000;
/** El último mensaje del usuario siempre se envía; si se ha unido a otros sin respuesta, se recorta a este tope. */
export const HISTORY_LAST_USER_MAX_CHARS = 8_000;

/** Con los cobros cerrados no hay plan: cupo prudente por usuario y mes. */
export const DEFAULT_MONTHLY_MESSAGES = Number(process.env.ASSISTANT_DEFAULT_MONTHLY_MESSAGES ?? 30);

/** Mensajes por minuto y usuario (además del cupo mensual). */
export const ASSISTANT_PER_MINUTE = Number(process.env.RATE_LIMIT_ASSISTANT_PER_MIN ?? 6);

/**
 * El asistente solo funciona si se ha activado EXPRESAMENTE (ASSISTANT_ENABLED=true) y hay clave de Anthropic. Sin la
 * variable, o con cualquier otro valor, queda apagado aunque exista la clave.
 */
export function assistantConfigured(env: Record<string, string | undefined> = process.env): boolean {
  return env.ASSISTANT_ENABLED === "true" && Boolean(env.ANTHROPIC_API_KEY && env.ANTHROPIC_API_KEY.trim());
}

/**
 * Cupo mensual: con los cobros activos, el efectivo del usuario (`limit`: plan + ajustes de /admin/planes/ + su excepción, de
 * src/server/billing/entitlements.ts) y, si no se pasa, el del plan en el código; si no, el prudente por defecto.
 */
export function monthlyMessageLimit(plan: PlanId, enforced: boolean = PRICING_APPROVED, limit?: number): number {
  if (!enforced) return clampLimit(DEFAULT_MONTHLY_MESSAGES);
  return clampLimit(limit ?? getPlan(plan).limits.assistantMessagesPerMonth);
}

function clampLimit(n: number): number {
  return Number.isFinite(n) ? Math.max(0, Math.min(100_000, Math.floor(n))) : 0;
}
