import type { LoginMethod } from "./templates";

/**
 * Reglas (puras) de cuándo toca cada correo de cuenta. Todo se decide con datos verificados en el servidor: el usuario de
 * Supabase Auth (getUser) y las claims del JWT verificado (getClaims: session_id y amr), nunca con lo que diga el cliente.
 */

/** Plazo para considerar «recién iniciada» una sesión (un despliegue no debe avisar de sesiones antiguas). */
export const LOGIN_FRESH_MS = 15 * 60 * 1000;
/** Como mucho un aviso de inicio de sesión por titular en esta ventana. */
export const LOGIN_ALERT_WINDOW_S = 10 * 60;
/** La bienvenida solo se envía a cuentas creadas hace menos de esto (no a las que ya existían al activar los correos). */
export const WELCOME_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
/** Un cambio (contraseña, factor) solo se avisa si Auth lo refleja como reciente. */
export const CHANGE_FRESH_MS = 15 * 60 * 1000;
export const SECURITY_WINDOW_S = 5 * 60;

export interface AmrEntry {
  method: string;
  timestamp: number;
}

export interface AuthUserLike {
  id: string;
  email?: string | null;
  created_at?: string;
  updated_at?: string;
  app_metadata?: { provider?: string | null } | null;
  user_metadata?: Record<string, unknown> | null;
  factors?: ReadonlyArray<{ id: string; factor_type?: string; status?: string; created_at?: string; updated_at?: string }> | null;
}

const SECOND_FACTORS = new Set(["totp", "mfa/totp", "phone", "mfa/phone", "webauthn", "mfa/webauthn"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isUuid = (s: unknown): s is string => typeof s === "string" && UUID.test(s);

export function parseAmr(amr: unknown): AmrEntry[] {
  if (!Array.isArray(amr)) return [];
  return amr.flatMap((e) => {
    if (!e || typeof e !== "object") return [];
    const { method, timestamp } = e as { method?: unknown; timestamp?: unknown };
    return typeof method === "string" && typeof timestamp === "number" && Number.isFinite(timestamp) ? [{ method, timestamp }] : [];
  });
}

function methodOf(m: string, user: AuthUserLike): LoginMethod {
  if (m === "password") return "password";
  if (m === "oauth") return user.app_metadata?.provider === "google" ? "google" : "oauth";
  if (m === "otp" || m === "magiclink" || m === "email/signup" || m === "invite" || m === "email_change") return "email_link";
  if (m === "recovery") return "recovery";
  return "other";
}

/**
 * Inicio de sesión que avisar: el primer factor más reciente del amr, solo si la sesión es de los últimos 15 minutos.
 * Null si no hay sesión identificable o es antigua.
 */
export function loginEvent(sessionId: unknown, amr: unknown, user: AuthUserLike, now: Date): { sessionId: string; method: LoginMethod; at: Date } | null {
  if (typeof sessionId !== "string" || !UUID.test(sessionId)) return null;
  const entries = parseAmr(amr);
  if (!entries.length) return null;
  const latest = Math.max(...entries.map((e) => e.timestamp)) * 1000;
  if (now.getTime() - latest > LOGIN_FRESH_MS) return null;
  const first = entries.filter((e) => !SECOND_FACTORS.has(e.method)).sort((a, b) => b.timestamp - a.timestamp)[0];
  if (!first) return null;
  return { sessionId, method: methodOf(first.method, user), at: new Date(first.timestamp * 1000) };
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

/** ¿Auth refleja un cambio reciente del usuario? (updated_at cambia al cambiar la contraseña). */
export function recentlyUpdated(user: AuthUserLike, now: Date): boolean {
  return within(user.updated_at, CHANGE_FRESH_MS, now);
}

export type MfaChange = { kind: "mfa_enabled"; dedupeKey: string } | { kind: "mfa_disabled"; dedupeKey: string } | null;

/**
 * Qué cambio de verificación en dos pasos avisar, comprobado en el servidor:
 *  - activada: hay un factor TOTP verificado creado o actualizado hace menos de 15 minutos (clave: su id);
 *  - desactivada: no queda ningún factor TOTP verificado y la sesión SÍ pasó un segundo factor (amr con totp): solo así se
 *    puede retirar un factor. La clave es el id del factor retirado, que indica el cliente (validado como UUID).
 */
export function mfaChange(user: AuthUserLike, amr: unknown, removedFactorId: unknown, now: Date): MfaChange {
  const verified = (user.factors ?? []).filter((f) => f.factor_type === "totp" && f.status === "verified");
  if (verified.length) {
    const fresh = verified.find((f) => within(f.updated_at, CHANGE_FRESH_MS, now) || within(f.created_at, CHANGE_FRESH_MS, now));
    return fresh ? { kind: "mfa_enabled", dedupeKey: `mfa_enabled:${fresh.id}` } : null;
  }
  const hadSecondFactor = parseAmr(amr).some((e) => e.method === "totp" || e.method === "mfa/totp");
  if (!hadSecondFactor || !isUuid(removedFactorId)) return null;
  return { kind: "mfa_disabled", dedupeKey: `mfa_disabled:${removedFactorId.toLowerCase()}` };
}
