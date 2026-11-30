/**
 * Limitador de ventana deslizante en memoria. Suficiente para un único proceso Node
 * (despliegue inicial en Hostinger). Con varias instancias debe sustituirse por el
 * limitador en Postgres (tabla rate_limits, ver docs/REUSE-AND-LICENSE-AUDIT.md).
 */
export interface RateLimitResult {
  ok: boolean;
  limit: number;
  remaining: number;
  resetSeconds: number;
}

export class RateLimiter {
  private hits = new Map<string, number[]>();
  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly maxKeys = 50_000,
  ) {}

  check(key: string, now = Date.now()): RateLimitResult {
    const from = now - this.windowMs;
    const list = (this.hits.get(key) ?? []).filter((t) => t > from);
    const ok = list.length < this.limit;
    if (ok) list.push(now);
    // Reinsertar mueve la clave al final: el Map queda en orden de uso (LRU).
    this.hits.delete(key);
    this.hits.set(key, list);
    if (this.hits.size > this.maxKeys) this.evict(now);
    const oldest = list[0] ?? now;
    return { ok, limit: this.limit, remaining: Math.max(0, this.limit - list.length), resetSeconds: Math.ceil((oldest + this.windowMs - now) / 1000) };
  }

  /** Borra claves caducadas desde las menos usadas y, si aún sobra, las más antiguas: tamaño acotado. */
  private evict(now: number) {
    const from = now - this.windowMs;
    const target = Math.floor(this.maxKeys * 0.9);
    for (const [k, v] of this.hits) {
      if (this.hits.size <= target) return;
      if (!v.some((t) => t > from)) this.hits.delete(k);
    }
    for (const k of this.hits.keys()) {
      if (this.hits.size <= target) return;
      this.hits.delete(k);
    }
  }

  get size() {
    return this.hits.size;
  }
}

export function rateLimitHeaders(r: RateLimitResult): Record<string, string> {
  return {
    "RateLimit-Limit": String(r.limit),
    "RateLimit-Remaining": String(r.remaining),
    "RateLimit-Reset": String(r.resetSeconds),
    ...(r.ok ? {} : { "Retry-After": String(r.resetSeconds) }),
  };
}
