/**
 * Reglas puras del segundo factor en el SERVIDOR (sin Next ni Supabase; se prueban con vitest).
 * El aal y el amr salen del JWT verificado (getClaims), nunca de una cookie ni de getSession sin verificar.
 */
export interface FactorLike {
  factor_type: string;
  status: string;
  created_at?: string;
}

export interface AmrEntry {
  method: string;
  timestamp: number;
}

export const hasVerifiedTotp = (factors: readonly FactorLike[] | null | undefined): boolean => (factors ?? []).some((f) => f.factor_type === "totp" && f.status === "verified");

/** Con un factor verificado, solo vale una sesión aal2: la comprobación del navegador no basta. */
export function mfaBlocked(factors: readonly FactorLike[] | null | undefined, aal: string | null | undefined): boolean {
  return hasVerifiedTotp(factors) && aal !== "aal2";
}

/** Segundos desde el último TOTP superado en esta sesión, o null si el JWT no lo indica (amr sin marcas de tiempo). */
export function totpAgeSeconds(amr: unknown, nowSec: number): number | null {
  if (!Array.isArray(amr)) return null;
  let last: number | null = null;
  for (const e of amr) {
    if (e && typeof e === "object" && typeof (e as AmrEntry).timestamp === "number" && /^(mfa\/)?totp$/.test(String((e as AmrEntry).method))) {
      const ts = (e as AmrEntry).timestamp;
      if (last === null || ts > last) last = ts;
    }
  }
  return last === null ? null : nowSec - last;
}

/** ¿El TOTP se superó hace como mucho `maxAgeS`? (una marca en el futuro lejano no cuenta). */
export function totpFresh(amr: unknown, nowSec: number, maxAgeS: number): boolean {
  const age = totpAgeSeconds(amr, nowSec);
  return age !== null && age >= -60 && age <= maxAgeS;
}

/** URL del desafío con el destino codificado (el destino se vuelve a validar con safeNext en el servidor). */
export function mfaChallengeUrl(next: string): string {
  return `/acceso/mfa/?next=${encodeURIComponent(next)}`;
}
