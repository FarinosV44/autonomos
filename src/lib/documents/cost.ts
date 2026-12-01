/**
 * Coste estimado de cada llamada de lectura, con los precios publicados por Anthropic (USD por millón de tokens,
 * https://platform.claude.com/docs/en/about-claude/pricing, consultado el 2026-12-01). Es una ESTIMACIÓN para el panel
 * de administración; la factura real es la de la consola de Anthropic.
 */
export interface TokenUsage {
  input_tokens: number;
  output_tokens: number;
  cache_read_input_tokens: number;
  cache_creation_input_tokens: number;
}

interface Rates {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

/** Haiku 5.5 tiene dos tarifas según la longitud del prompt (hasta 100.000 tokens y por encima). */
export const PRICES_USD_PER_MTOK: Record<string, { base: Rates; long?: { threshold: number; rates: Rates } }> = {
  "claude-haiku-5-5": {
    base: { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
    long: { threshold: 100_000, rates: { input: 0.5, output: 2.5, cacheRead: 0.05, cacheWrite: 0.625 } },
  },
  "claude-opus-5-5": { base: { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 } },
};

export const ZERO_USAGE: TokenUsage = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };

/** Coste en microdólares (millonésimas de dólar, entero). Un modelo desconocido se valora al precio del más caro. */
export function costMicroUsd(model: string, u: TokenUsage): number {
  const p = PRICES_USD_PER_MTOK[model] ?? PRICES_USD_PER_MTOK["claude-opus-5-5"];
  const prompt = u.input_tokens + u.cache_read_input_tokens + u.cache_creation_input_tokens;
  const r = p.long && prompt > p.long.threshold ? p.long.rates : p.base;
  // tokens × USD/MTok = microdólares.
  return Math.round(u.input_tokens * r.input + u.output_tokens * r.output + u.cache_read_input_tokens * r.cacheRead + u.cache_creation_input_tokens * r.cacheWrite);
}

/** Microdólares → microeuros con un cambio aproximado (variable DOCUMENT_AI_USD_EUR; por defecto 0,90). */
export function microUsdToMicroEur(microUsd: number, rate: number): number {
  const r = Number.isFinite(rate) && rate > 0 && rate < 5 ? rate : 0.9;
  return Math.round(microUsd * r);
}
