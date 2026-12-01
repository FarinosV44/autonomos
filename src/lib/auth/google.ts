/**
 * «Continuar con Google» sobre Supabase Auth (OAuth con PKCE). Sin React ni Next: se prueba con un doble.
 * El navegador redirige a Google y Google a Supabase (`<proyecto>.supabase.co/auth/v1/callback`); Supabase vuelve a
 * `/auth/callback/?code=...&next=...`, donde el servidor canjea el código por la sesión (src/lib/auth/callback.ts).
 */

/** El botón solo se muestra con NEXT_PUBLIC_AUTH_GOOGLE_ENABLED="true" (proveedor ya configurado en Supabase). */
export function googleAuthEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.NEXT_PUBLIC_AUTH_GOOGLE_ENABLED === "true";
}

/**
 * Cookie con la que el navegador avisa al callback de que, en /registro/, la persona marcó la casilla de aceptación
 * antes de pulsar «Continuar con Google». Solo es una marca de 10 min: el callback la usa para registrar la aceptación
 * de la política de privacidad en un perfil nuevo que todavía no la tiene (src/lib/auth/callback.ts).
 */
export const CONSENT_COOKIE = "afd_pc";
export const CONSENT_COOKIE_MAX_AGE_S = 600;

export function consentCookie(secure: boolean): string {
  return `${CONSENT_COOKIE}=1; Path=/; Max-Age=${CONSENT_COOKIE_MAX_AGE_S}; SameSite=Lax${secure ? "; Secure" : ""}`;
}

export function hasConsentCookie(cookieHeader: string | null | undefined): boolean {
  return (cookieHeader ?? "").split(";").some((c) => c.trim() === `${CONSENT_COOKIE}=1`);
}

/** URL a la que Supabase devuelve al usuario. `next` ya validado con safeNext. Debe estar en las URL de redirección permitidas. */
export function callbackUrl(origin: string, next: string): string {
  return `${origin}/auth/callback/?next=${encodeURIComponent(next)}`;
}

/** Lo mínimo que usamos de `supabase.auth` (el cliente real lo cumple de forma estructural). */
export interface OAuthApi {
  signInWithOAuth(p: {
    provider: "google";
    options: { redirectTo: string; queryParams?: Record<string, string> };
  }): Promise<{ error: { message: string } | null }>;
}

/**
 * Inicia el flujo: el cliente guarda el verificador PKCE en una cookie y redirige el navegador a Google.
 * Devuelve un mensaje en español si no se ha podido empezar (si sale bien, la página ya se está yendo).
 */
export async function startGoogleSignIn(auth: OAuthApi, origin: string, next: string): Promise<string | null> {
  const { error } = await auth.signInWithOAuth({
    provider: "google",
    // select_account: no entra en silencio con la última cuenta de Google del navegador.
    options: { redirectTo: callbackUrl(origin, next), queryParams: { prompt: "select_account" } },
  });
  return error ? "No hemos podido abrir Google. Inténtalo de nuevo o usa tu correo." : null;
}

/** Mensajes de /acceso/?error=... (códigos que escribe el callback). Un código desconocido no muestra nada. */
export const AUTH_ERRORS: Record<string, string> = {
  enlace: "El enlace ha caducado o ya se ha usado. Entra con tu correo o pide uno nuevo.",
  google: "No hemos podido iniciar sesión con Google. Inténtalo de nuevo o entra con tu correo.",
  google_cancelado: "Has cancelado el acceso con Google. Puedes volver a intentarlo o entrar con tu correo.",
};

export function authErrorMessage(code: string | null | undefined): string | null {
  return code && Object.hasOwn(AUTH_ERRORS, code) ? AUTH_ERRORS[code] : null;
}
