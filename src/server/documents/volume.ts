import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { PRICING_APPROVED } from "@/content/pricing";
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
