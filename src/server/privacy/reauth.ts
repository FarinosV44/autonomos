import type { User } from "@supabase/supabase-js";
import { normalizeTotp, translateMfaError, validateTotp, type MfaApi } from "@/lib/mfa";

/**
 * Confirmación reforzada del borrado de cuenta: una frase escrita Y reautenticación reciente (o segundo factor).
 *  - Con un factor TOTP verificado ANTERIOR a la autenticación de esta sesión: un código TOTP NUEVO, verificado ahora (no basta
 *    con que la sesión sea aal2). Un factor activado durante esta misma sesión no vale: lo ha podido activar quien tiene la sesión.
 *  - Si no, con contraseña: la contraseña, comprobada ahora con un cliente aparte (no toca la sesión).
 *  - Solo con proveedor externo (Google): que ESTA sesión se haya autenticado hace pocos minutos.
 * «Esta sesión» se mide con el amr del JWT verificado (método y marca de tiempo de cada autenticación de la sesión), no con
 * user.last_sign_in_at, que es de la cuenta y lo refresca cualquier otra sesión.
 */
export const DELETE_PHRASE = "BORRAR MI CUENTA";
export const RECENT_LOGIN_MINUTES = 10;

const squash = (s: string) => s.normalize("NFC").replace(/\s+/g, " ").trim().toUpperCase();

/** La frase debe escribirse tal cual (sin importar mayúsculas, espacios de más ni saltos). */
export function phraseMatches(input: unknown): boolean {
  return typeof input === "string" && input.length <= 100 && squash(input) === DELETE_PHRASE;
}

export type ReauthMethod = "totp" | "password" | "recent_login";

interface AmrEntry {
  method: string;
  /** Milisegundos desde 1970 (el JWT los lleva en segundos). */
  at: number;
}

/** Entradas válidas del claim amr del JWT: [{ method, timestamp }]. Lo que no se entiende se descarta. */
function parseAmr(amr: unknown): AmrEntry[] {
  if (!Array.isArray(amr)) return [];
  const out: AmrEntry[] = [];
  for (const e of amr) {
    const x = e as { method?: unknown; timestamp?: unknown } | null;
    if (x && typeof x.method === "string" && typeof x.timestamp === "number" && Number.isFinite(x.timestamp) && x.timestamp > 0) {
      out.push({ method: x.method, at: x.timestamp * 1000 });
    }
  }
  return out;
}

const isSecondFactor = (method: string) => method === "totp" || method.startsWith("mfa/");

/**
 * Cuándo se autenticó ESTA sesión: primera y última autenticación PRIMARIA (contraseña, Google, enlace). Los segundos factores
 * no cuentan: quien tiene la sesión puede activar un TOTP propio y verificarlo, y eso no demuestra nada sobre el titular.
 */
/** Última autenticación PRIMARIA de la sesión (método y milisegundos), p. ej. para el aviso de inicio de sesión. */
export function lastPrimaryAuth(amr: unknown): { method: string; at: number } | null {
  const primary = parseAmr(amr).filter((e) => !isSecondFactor(e.method));
  return primary.length ? primary.reduce((a, b) => (b.at > a.at ? b : a)) : null;
}

export function sessionAuthTimes(amr: unknown): { startedAt: number; lastAt: number } | null {
  const primary = parseAmr(amr).filter((e) => !isSecondFactor(e.method));
  if (primary.length === 0) return null;
  return { startedAt: Math.min(...primary.map((e) => e.at)), lastAt: Math.max(...primary.map((e) => e.at)) };
}

interface FactorLike {
  id?: string;
  factor_type?: string;
  status?: string;
  created_at?: string | null;
}

/** Factores TOTP verificados anteriores a la autenticación de esta sesión (sin amr o sin fecha de creación: ninguno). */
function preexistingTotps<F extends FactorLike>(factors: F[] | null | undefined, amr: unknown): F[] {
  const times = sessionAuthTimes(amr);
  if (!times) return [];
  return (factors ?? []).filter((f) => {
    if (f.factor_type !== "totp" || f.status !== "verified") return false;
    const created = typeof f.created_at === "string" ? Date.parse(f.created_at) : NaN;
    return Number.isFinite(created) && created < times.startedAt;
  });
}

export function reauthMethod(user: Pick<User, "factors" | "app_metadata">, amr: unknown): ReauthMethod {
  if (preexistingTotps(user.factors as FactorLike[] | undefined, amr).length > 0) return "totp";
  const providers = Array.isArray(user.app_metadata?.providers) ? (user.app_metadata.providers as unknown[]) : [];
  return providers.includes("email") ? "password" : "recent_login";
}

/** `at`: texto ISO o milisegundos. */
export function loginIsRecent(at: string | number | null | undefined, now: Date): boolean {
  if (at === null || at === undefined || at === "") return false;
  const t = typeof at === "number" ? at : Date.parse(at);
  if (!Number.isFinite(t)) return false;
  const age = now.getTime() - t;
  return age >= -60_000 && age <= RECENT_LOGIN_MINUTES * 60_000;
}

export interface ReauthDeps {
  mfa: Pick<MfaApi, "listFactors" | "challengeAndVerify">;
  /** Comprueba el correo y la contraseña con un cliente aparte y devuelve el id de usuario, o null si no son correctos. */
  checkPassword(email: string, password: string): Promise<string | null>;
  now(): Date;
}

export type ReauthResult = { ok: true } | { ok: false; message: string };

/** `amr`: el claim del JWT VERIFICADO de esta sesión (`sessionMfaState().amr`). */
export async function verifyReauth(deps: ReauthDeps, user: User, input: { code?: unknown; password?: unknown }, amr: unknown): Promise<ReauthResult> {
  const method = reauthMethod(user, amr);
  if (method === "totp") {
    const raw = typeof input.code === "string" ? input.code : "";
    const bad = validateTotp(raw);
    if (bad) return { ok: false, message: bad };
    const { data, error } = await deps.mfa.listFactors();
    const factor = error || !data ? null : (preexistingTotps(data.all, amr)[0] ?? null);
    if (!factor?.id) return { ok: false, message: "No hemos podido comprobar tu verificación en dos pasos. Inténtalo de nuevo." };
    const r = await deps.mfa.challengeAndVerify({ factorId: factor.id, code: normalizeTotp(raw) });
    return r.error ? { ok: false, message: translateMfaError(r.error.message) } : { ok: true };
  }
  if (method === "password") {
    const password = typeof input.password === "string" ? input.password : "";
    if (!password || password.length > 200 || !user.email) return { ok: false, message: "Escribe tu contraseña para confirmar." };
    const id = await deps.checkPassword(user.email, password);
    return id !== null && id === user.id ? { ok: true } : { ok: false, message: "La contraseña no es correcta." };
  }
  return loginIsRecent(sessionAuthTimes(amr)?.lastAt, deps.now())
    ? { ok: true }
    : { ok: false, message: `Por seguridad, vuelve a iniciar sesión (cierra la sesión y entra de nuevo) y repite el borrado en los ${RECENT_LOGIN_MINUTES} minutos siguientes.` };
}
