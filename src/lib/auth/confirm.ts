/**
 * Lógica de `/auth/confirm/`: el enlace de NUESTROS correos de acceso (confirmar alta, crear contraseña nueva) lleva
 * `token_hash`, `type` y `next`. Se verifica con `supabase.auth.verifyOtp({ type, token_hash })` en el cliente de sesión
 * (cookies), que crea la sesión; después, el mismo destino que el retorno de Supabase (segundo factor, incorporación).
 * Documentación: https://supabase.com/docs/guides/auth/passwords (punto de canje «/auth/confirm») y
 * https://supabase.com/docs/reference/javascript/auth-verifyotp. Sin Next: se prueba con un doble de Supabase.
 */
import { safeNext } from "@/lib/safe-next";
import { landAfterSession, type CallbackDeps, type CallbackSupabase } from "./callback";

/** Tipos que aceptamos en el enlace (cualquier otro, p. ej. invite, email o sms, se rechaza sin llamar a Supabase). */
export const CONFIRM_TYPES = ["signup", "recovery", "email_change", "magiclink"] as const;
export type ConfirmType = (typeof CONFIRM_TYPES)[number];

export const isConfirmType = (t: unknown): t is ConfirmType => typeof t === "string" && (CONFIRM_TYPES as readonly string[]).includes(t);

/** Destino por defecto si el enlace no trae `next` (o no es interno). */
const DEFAULT_NEXT: Record<ConfirmType, string> = {
  signup: "/app/bienvenida/",
  recovery: "/app/nueva-contrasena/",
  email_change: "/app/",
  magiclink: "/app/",
};

/** El hash que devuelve Supabase (hex; con prefijo pkce_ en el flujo PKCE). Solo caracteres de URL seguros y longitud acotada. */
const TOKEN_HASH = /^[A-Za-z0-9_-]{16,256}$/;

export interface ConfirmSupabase extends Pick<CallbackSupabase, "from"> {
  auth: { verifyOtp(p: { type: ConfirmType; token_hash: string }): Promise<{ error: { message: string; code?: string } | null }> };
}

export interface ConfirmDeps {
  /** Cliente de sesión del servidor; null si Supabase no está configurado. */
  supabase: ConfirmSupabase | null;
  sessionState: CallbackDeps["sessionState"];
}

export interface ConfirmParams {
  tokenHash: string | null;
  type: string | null;
  next: string | null;
}

const LINK_ERROR = "/acceso/?error=enlace";

export async function resolveAuthConfirm(p: ConfirmParams, deps: ConfirmDeps): Promise<string> {
  if (!isConfirmType(p.type) || !p.tokenHash || !TOKEN_HASH.test(p.tokenHash) || !deps.supabase) return LINK_ERROR;
  const next = safeNext(p.next, DEFAULT_NEXT[p.type]);
  let verified: { error: unknown };
  try {
    verified = await deps.supabase.auth.verifyOtp({ type: p.type, token_hash: p.tokenHash });
  } catch {
    return LINK_ERROR;
  }
  // Caducado, ya usado o manipulado: el mismo mensaje («El enlace ha caducado o ya se ha usado…»).
  if (verified.error) return LINK_ERROR;
  return landAfterSession(next, { supabase: deps.supabase, sessionState: deps.sessionState });
}
