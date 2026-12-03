/**
 * `/auth/confirm/`: el enlace de NUESTROS correos de acceso (confirmar alta, crear contraseña nueva) lleva `token_hash`,
 * `type` y `next`. La página NO verifica nada al cargar (los analizadores de enlaces del correo, p. ej. Safe Links, no gastan el
 * enlace, y nadie puede iniciar sesión a otro con solo hacerle abrir una URL): muestra un botón y, al pulsarlo, el NAVEGADOR
 * llama a `supabase.auth.verifyOtp({ type, token_hash })` (cliente de @supabase/ssr: la sesión queda en cookies). Así el
 * límite de Supabase para /verify (30 cada 5 min por IP) cuenta por la IP de cada persona, no la del servidor.
 * Documentación: https://supabase.com/docs/guides/auth/passwords (canje con token_hash) y
 * https://supabase.com/docs/reference/javascript/auth-verifyotp. Sin React: se prueba con un doble.
 */
import { mfaChallengeUrl } from "@/lib/mfa-gate";
import { needsMfaChallenge } from "@/lib/mfa";
import { safeNext } from "@/lib/safe-next";

/** Tipos que aceptamos en el enlace (cualquier otro se rechaza sin llamar a Supabase). */
export const CONFIRM_TYPES = ["signup", "recovery"] as const;
export type ConfirmType = (typeof CONFIRM_TYPES)[number];

export const isConfirmType = (t: unknown): t is ConfirmType => typeof t === "string" && (CONFIRM_TYPES as readonly string[]).includes(t);

/** Destino por defecto si el enlace no trae `next` (o no es interno). */
const DEFAULT_NEXT: Record<ConfirmType, string> = { signup: "/app/bienvenida/", recovery: "/app/nueva-contrasena/" };

/** El hash que devuelve Supabase (hex; con prefijo pkce_ en el flujo PKCE). Solo caracteres de URL seguros y longitud acotada. */
const TOKEN_HASH = /^[A-Za-z0-9_-]{16,256}$/;

export type ParsedConfirm = { ok: true; type: ConfirmType; tokenHash: string; next: string } | { ok: false };

export function parseConfirmParams(p: { tokenHash: string | null | undefined; type: string | null | undefined; next: string | null | undefined }): ParsedConfirm {
  if (!isConfirmType(p.type) || !p.tokenHash || !TOKEN_HASH.test(p.tokenHash)) return { ok: false };
  return { ok: true, type: p.type, tokenHash: p.tokenHash, next: safeNext(p.next, DEFAULT_NEXT[p.type]) };
}

/** Lo que usamos del cliente de Supabase del navegador. */
export interface BrowserConfirmAuth {
  verifyOtp(p: { type: ConfirmType; token_hash: string }): Promise<{ error: { message: string; code?: string } | null }>;
  mfa: { getAuthenticatorAssuranceLevel(): Promise<{ data: { currentLevel: string | null; nextLevel: string | null } | null; error: unknown }> };
}

export const LINK_EXPIRED = "El enlace ha caducado o ya se ha usado. Pide uno nuevo.";
const UNAVAILABLE = "El acceso no está disponible en este entorno.";

/** Verifica (al pulsar el botón) y devuelve a dónde ir: el desafío del segundo factor si falta, o `next`. */
export async function confirmInBrowser(auth: BrowserConfirmAuth | null, p: Extract<ParsedConfirm, { ok: true }>): Promise<{ ok: true; to: string } | { ok: false; message: string }> {
  if (!auth) return { ok: false, message: UNAVAILABLE };
  try {
    const { error } = await auth.verifyOtp({ type: p.type, token_hash: p.tokenHash });
    if (error) return { ok: false, message: LINK_EXPIRED };
  } catch {
    return { ok: false, message: LINK_EXPIRED };
  }
  // Con un factor TOTP verificado la sesión nace en aal1: falta el desafío antes de ir al destino (el servidor lo exige igual).
  let aal: { currentLevel: string | null; nextLevel: string | null } | null = null;
  try {
    aal = (await auth.mfa.getAuthenticatorAssuranceLevel()).data;
  } catch {
    aal = null;
  }
  return { ok: true, to: needsMfaChallenge(aal) ? mfaChallengeUrl(p.next) : p.next };
}
