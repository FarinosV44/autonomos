import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { PRICING_APPROVED } from "@/content/pricing";
import { rateLimitHeaders, type RateLimitResult } from "@cuadra/shared";
import { featureAccess } from "@/server/billing/features";

/**
 * Volumen de subida del usuario: ¿tiene la importación documental masiva (función `masiva`, plan Pro)? y ¿cuántos
 * documentos ha subido en las últimas 24 h? Es lo que decide el servidor para elegir el tope por minuto y por día
 * (UPLOAD_VOLUME en ./config.ts); el cliente no interviene. Los duplicados no crean fila y no cuentan. Con los cobros
 * cerrados (PRICING_APPROVED falso) `featureAccess` lo abre a todos, como el resto de funciones.
 */
export interface UploadVolume {
  bulk: boolean;
  usedLast24h: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export async function loadUploadVolume(supabase: SupabaseClient, userId: string, now: Date = new Date(), enforced: boolean = PRICING_APPROVED): Promise<UploadVolume> {
  const [access, recent] = await Promise.all([
    featureAccess(supabase, userId, "masiva", enforced),
    supabase
      .from("documents")
      .select("id", { count: "exact", head: true })
      .eq("owner_id", userId)
      .gte("created_at", new Date(now.getTime() - DAY_MS).toISOString()),
  ]);
  // Si no se puede contar, falla cerrado: la ruta responde 503 en lugar de dejar pasar sin tope diario.
  if (recent.error || recent.count === null) throw new Error("upload_volume_unavailable");
  return { bulk: access.allowed, usedLast24h: recent.count };
}

/**
 * Memoria breve (por proceso) de «este usuario tiene o no la importación masiva»: permite aplicar el tope estándar por
 * minuto ANTES de las consultas de plan y de recuento. Solo se guardan comprobaciones correctas (nunca un fallo), caduca
 * en 30 s (un cambio de plan se nota enseguida) y está acotada en tamaño. Reloj inyectable.
 */
export class BulkPlanCache {
  private entries = new Map<string, { bulk: boolean; until: number }>();
  constructor(
    private readonly ttlMs = 30_000,
    private readonly maxKeys = 5_000,
    private readonly clock: () => number = Date.now,
  ) {}

  get(userId: string): boolean | undefined {
    const e = this.entries.get(userId);
    if (!e) return undefined;
    if (e.until <= this.clock()) {
      this.entries.delete(userId);
      return undefined;
    }
    return e.bulk;
  }

  set(userId: string, bulk: boolean): void {
    this.entries.delete(userId);
    this.entries.set(userId, { bulk, until: this.clock() + this.ttlMs });
    if (this.entries.size > this.maxKeys) {
      // El Map conserva el orden de inserción: se descarta lo más antiguo.
      const oldest = this.entries.keys().next().value;
      if (oldest !== undefined) this.entries.delete(oldest);
    }
  }
}

/** Limitadores de subida por minuto (src/server/http.ts) en la forma que necesita el reparto por nivel. */
export interface UploadLimiters {
  documents: { check(key: string): RateLimitResult };
  documentsStandard: { check(key: string): RateLimitResult };
}

/**
 * Nivel → limitador: «any» es el tope general (clave documents:<id>); «standard», el de los planes sin importación masiva
 * (clave documents-standard:<id>). La ruta usa esta función; se prueba en tests/unit/document-volume.test.ts.
 */
export function uploadRateLimit(limiters: UploadLimiters, userId: string, tier: "any" | "standard"): { ok: boolean; headers: Record<string, string> } {
  const r = tier === "standard" ? limiters.documentsStandard.check("documents-standard:" + userId) : limiters.documents.check("documents:" + userId);
  return { ok: r.ok, headers: rateLimitHeaders(r) };
}
