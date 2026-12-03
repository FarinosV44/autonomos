import { lastPrimaryAuth, sessionAuthTimes } from "@/server/privacy/reauth";
import type { LoginMethod } from "./templates";

/**
 * Reglas (puras) de cuándo toca cada correo de cuenta. Todo se decide con datos verificados en el servidor: el usuario de
 * Supabase Auth (getUser) y las claims del JWT verificado (getClaims: session_id y amr), nunca con lo que diga el cliente.
 * Contraseña cambiada y 2FA desactivada no pasan por aquí: los avisa la propia acción del servidor que hace el cambio
 * (src/server/email/security-ops.ts), solo si sale bien.
 */

/** Plazo para considerar «recién iniciada» una sesión (un despliegue no debe avisar de sesiones antiguas). */
export const LOGIN_FRESH_MS = 15 * 60 * 1000;
/** Como mucho un aviso de inicio de sesión por titular en esta ventana. */
export const LOGIN_ALERT_WINDOW_S = 10 * 60;
/** La bienvenida solo se envía a cuentas creadas hace menos de esto (no a las que ya existían al activar los correos). */
export const WELCOME_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
/** Un factor TOTP solo se avisa como «activado» si Auth lo refleja como reciente. */
export const CHANGE_FRESH_MS = 15 * 60 * 1000;

export interface AuthUserLike {
  id: string;
  email?: string | null;
  created_at?: string;
  updated_at?: string;
  app_metadata?: { provider?: string | null } | null;
  user_metadata?: Record<string, unknown> | null;
  factors?: ReadonlyArray<{ id: string; factor_type?: string; status?: string; created_at?: string; updated_at?: string }> | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isUuid = (s: unknown): s is string => typeof s === "string" && UUID.test(s);

function methodOf(m: string, user: AuthUserLike): LoginMethod {
  if (m === "password") return "password";
  if (m === "oauth") return user.app_metadata?.provider === "google" ? "google" : "oauth";
  if (m === "otp" || m === "magiclink" || m === "email/signup" || m === "invite" || m === "email_change") return "email_link";
  if (m === "recovery") return "recovery";
  return "other";
}

/**
 * Inicio de sesión que avisar: la última autenticación PRIMARIA del amr (contraseña, Google, enlace; un TOTP posterior no
 * cuenta, como en src/server/privacy/reauth.ts), solo si es de los últimos 15 minutos. Null si no hay sesión identificable o
 * es antigua.
 */
export function loginEvent(sessionId: unknown, amr: unknown, user: AuthUserLike, now: Date): { sessionId: string; method: LoginMethod; at: Date } | null {
  if (!isUuid(sessionId)) return null;
  const times = sessionAuthTimes(amr);
  if (!times || now.getTime() - times.lastAt > LOGIN_FRESH_MS) return null;
  const last = lastPrimaryAuth(amr);
  if (!last) return null;
  return { sessionId, method: methodOf(last.method, user), at: new Date(times.lastAt) };
}

const within = (iso: string | undefined, ms: number, now: Date) => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) && now.getTime() - t <= ms && t - now.getTime() <= 5 * 60 * 1000;
};

export function welcomeEligible(user: AuthUserLike, now: Date): boolean {
  return within(user.created_at, WELCOME_MAX_AGE_MS, now);
}

/** Nombre para el saludo: el de los metadatos (Google lo da como full_name o name), si existe. */
export function displayName(user: AuthUserLike): string | null {
  const m = user.user_metadata ?? {};
  const n = typeof m.full_name === "string" ? m.full_name : typeof m.name === "string" ? m.name : null;
  return n?.trim() ? n.trim() : null;
}

/** Factores TOTP verificados del titular según Auth. */
export const verifiedTotps = (user: AuthUserLike) => (user.factors ?? []).filter((f) => f.factor_type === "totp" && f.status === "verified");

/**
 * 2FA activada: hay un factor TOTP verificado creado o actualizado hace menos de 15 minutos (lo dice Auth; no se puede
 * provocar sin activarlo de verdad). Clave: el id del factor.
 */
export function mfaEnabledChange(user: AuthUserLike, now: Date): { dedupeKey: string } | null {
  const fresh = verifiedTotps(user).find((f) => within(f.updated_at, CHANGE_FRESH_MS, now) || within(f.created_at, CHANGE_FRESH_MS, now));
  return fresh ? { dedupeKey: `mfa_enabled:${fresh.id}` } : null;
}
