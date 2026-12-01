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
  privacy_accepted_at: string | null;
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
  /** El navegador marcó la casilla de aceptación en /registro/ (cookie afd_pc). */
  consentMarked: boolean;
  /** Registra la aceptación de la política en el perfil (servidor, service role). Un fallo no corta el acceso. */
  recordPrivacyConsent(userId: string): Promise<void>;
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

const isApp = (p: string) => p === "/app" || p.startsWith("/app/");

export async function resolveAuthCallback(p: CallbackParams, deps: CallbackDeps): Promise<string> {
  const next = safeNext(p.next, DEFAULT_NEXT);
  if (p.error) return /access_denied/i.test(`${p.error} ${p.errorCode ?? ""}`) ? "/acceso/?error=google_cancelado" : "/acceso/?error=google";
  if (!p.code || !deps.supabase) return "/acceso/?error=enlace";

  let exchange: { error: { message: string } | null };
  try {
    exchange = await deps.supabase.auth.exchangeCodeForSession(p.code);
  } catch {
    return "/acceso/?error=enlace";
  }
  if (exchange.error) return "/acceso/?error=enlace";

  const state = await deps.sessionState();
  // Sin usuario verificable tras el canje, no se da por iniciada la sesión.
  if (!state) return "/acceso/?error=enlace";

  // Con un factor TOTP verificado la sesión nace en aal1: falta el desafío antes de ir al destino. La RLS exige aal2
  // para leer el perfil, así que ni se consulta (quien tiene 2FA ya tiene cuenta; /app/ lo llevará a la bienvenida si falta).
  if (state.blocked) return mfaChallengeUrl(next);

  // Perfil: lo crea el trigger de alta (también para Google). Sin perfil o sin terminar la incorporación → bienvenida.
  const { data: profile } = await deps.supabase.from("profiles").select("onboarding_step, privacy_accepted_at").eq("id", state.user.id).maybeSingle();
  if (profile && !profile.privacy_accepted_at && deps.consentMarked) {
    try {
      await deps.recordPrivacyConsent(state.user.id);
    } catch {
      // No se bloquea el acceso; la aceptación queda sin registrar y se verá en el backoffice.
    }
  }
  return isApp(next) && (!profile || profile.onboarding_step !== "done") ? ONBOARDING : next;
}
