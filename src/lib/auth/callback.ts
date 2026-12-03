/**
 * Lógica del retorno de Supabase Auth (`/auth/callback/`): canje del código PKCE (OAuth de Google y enlaces de correo),
 * destino validado, segundo factor y alta nueva. Devuelve la ruta interna a la que redirigir; la ruta (route.ts) solo
 * la convierte en respuesta sin caché. Sin Next: se prueba con un doble de Supabase.
 */
import { mfaChallengeUrl } from "@/lib/mfa-gate";
import { safeNext } from "@/lib/safe-next";
import type { SessionMfaState } from "@/lib/supabase/mfa-session";

export interface ProfileProbe {
  onboarding_step: string | null;
}

export interface CallbackSupabase {
  auth: { exchangeCodeForSession(code: string): Promise<{ error: { message: string } | null }> };
  from(table: "profiles"): {
    select(cols: string): { eq(col: string, v: string): { maybeSingle(): PromiseLike<{ data: ProfileProbe | null; error?: unknown }> } };
  };
}

export interface CallbackDeps {
  /** Cliente de sesión del servidor; null si Supabase no está configurado. */
  supabase: CallbackSupabase | null;
  /** Usuario y aal del JWT verificado (sessionMfaState). */
  sessionState(): Promise<Pick<SessionMfaState, "user" | "blocked"> | null>;
}

export interface CallbackParams {
  code: string | null;
  next: string | null;
  /** Parámetros `error` y `error_code` que añade Supabase si el proveedor falló o el usuario canceló. */
  error: string | null;
  errorCode: string | null;
}

export const DEFAULT_NEXT = "/app/";
const ONBOARDING = "/app/bienvenida/";

/** Solo la entrada «normal» a la app se desvía a la bienvenida; cualquier otro destino (p. ej. /app/nueva-contrasena/ de una recuperación) se respeta. */
const isAppHome = (p: string) => p === "/app" || p === DEFAULT_NEXT || p === ONBOARDING;

export async function resolveAuthCallback(p: CallbackParams, deps: CallbackDeps): Promise<string> {
  const next = safeNext(p.next, DEFAULT_NEXT);
  // «Cancelado» solo cuando el proveedor dice access_denied sin más código; cualquier otro error es un fallo.
  if (p.error) return /^access_denied$/i.test(p.error) && !p.errorCode ? "/acceso/?error=google_cancelado" : "/acceso/?error=google";
  if (!p.code || !deps.supabase) return "/acceso/?error=enlace";

  let exchange: { error: { message: string } | null };
  try {
    exchange = await deps.supabase.auth.exchangeCodeForSession(p.code);
  } catch {
    return "/acceso/?error=enlace";
  }
  if (exchange.error) return "/acceso/?error=enlace";

  return landAfterSession(next, { supabase: deps.supabase, sessionState: deps.sessionState });
}

/**
 * Destino tras crear la sesión (canje del código aquí o verifyOtp en /auth/confirm/): segundo factor, incorporación y `next`
 * (ya validado con safeNext).
 */
export async function landAfterSession(next: string, deps: { supabase: Pick<CallbackSupabase, "from">; sessionState: CallbackDeps["sessionState"] }): Promise<string> {
  const state = await deps.sessionState();
  // Sin usuario verificable tras el canje o la verificación, no se da por iniciada la sesión.
  if (!state) return "/acceso/?error=enlace";

  // Con un factor TOTP verificado la sesión nace en aal1: falta el desafío antes de ir al destino. La RLS exige aal2
  // para leer el perfil, así que ni se consulta (quien tiene 2FA ya tiene cuenta; /app/ lo llevará a la bienvenida si falta).
  if (state.blocked) return mfaChallengeUrl(next);

  if (!isAppHome(next)) return next;
  // Perfil: lo crea el trigger de alta (también para Google). Sin perfil o sin terminar la incorporación → bienvenida.
  const { data: profile } = await deps.supabase.from("profiles").select("onboarding_step").eq("id", state.user.id).maybeSingle();
  return !profile || profile.onboarding_step !== "done" ? ONBOARDING : next;
}
