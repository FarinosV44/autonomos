import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * STUB de integración (fase 2-B). La implementación real (subida y cifrado del certificado, comprobación del NIF y alta de la
 * cadena con verified_at) es de la unidad paralela de certificado y remisión: al integrar, este archivo se sustituye ENTERO por
 * el suyo. Aquí solo existe el contrato acordado para que la emisión compile; responde siempre «none», de modo que la pantalla
 * de emisión queda bloqueada hasta tener la implementación real.
 */
export interface CertificateStatus {
  state: "none" | "valid" | "expired" | "mismatch";
  nif?: string;
  holder?: string;
  notAfter?: string;
}

export async function getCertificateStatus(_supabase: SupabaseClient, _userId: string): Promise<CertificateStatus> {
  return { state: "none" };
}
