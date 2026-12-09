import "server-only";

/**
 * Lectura de tickets y facturas con IA: configuración en UN solo sitio (ver docs/DOCUMENT-AI.md).
 *
 * Coste primero: cada documento se lee con claude-haiku-5-5 (0,10 $ / 0,50 $ por millón de tokens de entrada / salida
 * con prompts de hasta 100.000 tokens) con esfuerzo bajo. Solo si la validación determinista falla o la confianza es
 * baja se repite con claude-opus-5-5 (4 $ / 20 $), y se registran las dos llamadas. Ninguno de los dos modelos admite
 * `budget_tokens` ni parámetros de muestreo: no se envían; el razonamiento (adaptativo) se gradúa con `effort`.
 */
export const EXTRACTION_MODEL = "claude-haiku-5-5";
export const ESCALATION_MODEL = "claude-opus-5-5";
export const PRIMARY_EFFORT = "low" as const;
export const ESCALATION_EFFORT = "medium" as const;
/** El razonamiento cuenta dentro de max_tokens. Con 16.000 las peticiones sin streaming quedan lejos del límite del SDK. */
export const PRIMARY_MAX_TOKENS = 8_192;
export const ESCALATION_MAX_TOKENS = 16_000;

/** Límites de subida. */
export const MAX_FILE_BYTES = 15 * 1024 * 1024;
/** Un archivo por petición (el navegador los sube de uno en uno): acota la memoria de cada petición. */
export const MAX_FILES_PER_REQUEST = 1;
export const MAX_REQUEST_BYTES = 16 * 1024 * 1024;
/** Subidas procesándose a la vez en este proceso (todas las cuentas): por encima, 503 y reintentar. */
export const MAX_UPLOADS_IN_FLIGHT = 6;
export const MAX_PDF_PAGES = 10;

/** Preprocesado: lado largo máximo de la imagen que se envía (controla el coste en tokens de imagen). */
export const IMAGE_LONG_EDGE = 1568;
/**
 * Varianza del laplaciano (imagen normalizada, a 1000 px como mucho) por debajo de la cual avisamos de «foto borrosa».
 * Calibrada con imágenes sintéticas tipo ticket (nítida ≈ 4.900; desenfoque σ 3 ≈ 210; σ 4 ≈ 130; σ 6 ≈ 60); falta
 * calibrarla con fotos reales de móvil (ver docs/DOCUMENT-AI.md).
 */
export const BLUR_THRESHOLD = 100;

/** Un documento «procesando» más de 5 minutos se da por atascado y se puede reintentar. */
export const STALE_SECONDS = 300;
/** Intentos de lectura por documento, DE POR VIDA (reintentar no los reinicia). */
export const MAX_ATTEMPTS = 5;
/** Tope de tiempo de todo el trabajo de un documento: menor que la ventana de «atascado» (STALE_SECONDS). */
export const PROCESS_TIMEOUT_MS = 240_000;

const num = (v: string | undefined, d: number) => (v !== undefined && Number.isFinite(Number(v)) ? Number(v) : d);
/**
 * Volumen de subida por plan. «Masiva» es la importación documental masiva (función `masiva`, plan Pro): el servidor decide
 * por el PLAN del usuario, nunca por lo que diga el cliente. Por minuto (en memoria por proceso) y por día móvil de 24 h
 * (contando las filas de `documents` creadas, en base de datos), además del cupo de lecturas con IA.
 * Estándar: 10 al minuto y 30 al día (un lote pequeño de fotos). Masiva: 60 al minuto y 500 al día (lotes de 50).
 */
export const UPLOAD_VOLUME = {
  standard: { perMinute: num(process.env.RATE_LIMIT_DOCUMENTS_PER_MIN, 10), perDay: num(process.env.DOCUMENTS_UPLOADS_PER_DAY, 30) },
  bulk: { perMinute: num(process.env.RATE_LIMIT_DOCUMENTS_BULK_PER_MIN, 60), perDay: num(process.env.DOCUMENTS_BULK_UPLOADS_PER_DAY, 500) },
} as const;
/** Tope de subidas por minuto y usuario en cualquier plan (el del plan masivo): primer filtro, sin consultar nada. */
export const UPLOADS_PER_MINUTE = UPLOAD_VOLUME.bulk.perMinute;
/** Con los cobros cerrados no hay plan: cupo prudente por usuario y mes. */
export const DEFAULT_MONTHLY_DOCS = num(process.env.DOCUMENT_AI_DEFAULT_MONTHLY_DOCS, 20);
/** Cambio aproximado para estimar el coste en euros. */
export const USD_EUR = num(process.env.DOCUMENT_AI_USD_EUR, 0.9);

/**
 * La lectura solo funciona si se ha activado EXPRESAMENTE (DOCUMENT_AI_ENABLED=true) y hay clave de Anthropic. Sin la
 * variable, o con cualquier otro valor, queda apagada aunque exista la clave (falla cerrado).
 */
export function documentAiConfigured(env: Record<string, string | undefined> = process.env): boolean {
  return env.DOCUMENT_AI_ENABLED === "true" && Boolean(env.ANTHROPIC_API_KEY && env.ANTHROPIC_API_KEY.trim());
}

export const DOCUMENT_AI_UNAVAILABLE = "La lectura automática de tickets y facturas no está disponible ahora mismo. Puedes registrar el gasto a mano en «Ingresos y gastos».";

/** Topes DIARIOS por usuario, en la base de datos: llamadas al modelo y coste estimado (protegen ante abusos y bucles). */
export const DAILY_CALLS = num(process.env.DOCUMENT_AI_DAILY_CALLS, 60);
export const DAILY_COST_MICRO_USD = Math.round(num(process.env.DOCUMENT_AI_DAILY_COST_USD, 2) * 1_000_000);
/** Reintentos y reanudaciones por minuto y usuario. */
export const RETRIES_PER_MINUTE = num(process.env.RATE_LIMIT_DOCUMENTS_RETRY_PER_MIN, 10);
