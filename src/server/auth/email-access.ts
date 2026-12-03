import { PRIVACY_POLICY_VERSION } from "@/content/site";
import { validateEmail, validateNewPassword } from "@/lib/form-validation";
import { safeNext } from "@/lib/safe-next";
import { renderAccessEmail } from "@/server/email/auth-templates";
import type { DeliverRequest } from "@/server/email/deliver";
import { emailBaseUrl } from "@/server/email/layout";
import { defaultLog } from "@/server/email/resend";

/**
 * Correos de ACCESO (confirmar el alta y crear una contraseña nueva) con nuestra plantilla y por Resend, sin SMTP ni plantillas
 * en el panel de Supabase. Ver docs/EMAIL.md, apartado «Correos de acceso».
 *
 * - Modo Resend (hay RESEND_API_KEY y SUPABASE_SERVICE_ROLE_KEY): `auth.admin.generateLink` con service role crea el usuario
 *   (alta) o el token (recuperación) SIN enviar correo y devuelve `properties.hashed_token`; enviamos nuestro correo con el
 *   enlace propio `/auth/confirm/?token_hash=…&type=…&next=…` (ruta src/app/auth/confirm/route.ts, verifyOtp).
 *   Referencias: https://supabase.com/docs/reference/javascript/auth-admin-generatelink y el código de GoTrue
 *   (https://github.com/supabase/auth/blob/master/internal/api/mail.go: no envía correo; `email_exists` si el correo ya está
 *   confirmado; `user_not_found` en la recuperación de un correo desconocido).
 * - Modo Supabase (sin clave de Resend o sin clave de servicio): lo de siempre, pero desde el servidor con el cliente de sesión
 *   (PKCE: el verificador queda en una cookie del navegador): `signUp` / `resend` / `resetPasswordForEmail`, con su SMTP y sus
 *   plantillas, y el enlace de vuelta a /auth/callback/.
 *
 * No revela si un correo tiene cuenta: misma respuesta y tiempo mínimo igual (ACCESS_MIN_RESPONSE_MS) exista o no; el envío va
 * después de responder. Límites por IP y por correo antes de llamar a Supabase. Sin Next: se prueba con dobles.
 */
export const ACCESS_MIN_RESPONSE_MS = 1200;
export const SIGNUP_NEXT = "/app/bienvenida/";
export const RECOVERY_NEXT = "/app/nueva-contrasena/";
/** Tope diario por titular y tipo en email_log (además de los límites en memoria). */
export const ACCESS_DAILY_MAX = 10;
const PASSWORD_MAX = 200;

export const SIGNUP_METADATA = { privacy_accepted: true, privacy_policy_version: PRIVACY_POLICY_VERSION } as const;

export type AccessResult = { ok: true } | { ok: false; field?: "email" | "password" | "consent"; message: string };

type AuthError = { message: string; code?: string; status?: number } | null;

/** Lo que usamos de `auth.admin` (service role). El cliente real lo cumple de forma estructural. */
export interface AdminLinkApi {
  generateLink(
    p:
      | { type: "signup"; email: string; password: string; options: { data: Record<string, unknown>; redirectTo: string } }
      | { type: "recovery"; email: string; options: { redirectTo: string } },
  ): Promise<{ data: { properties: { hashed_token: string } | null; user: { id: string } | null } | null; error: AuthError }>;
}

/** Lo que usamos de `auth` en el cliente de sesión (modo Supabase). */
export interface SessionAuthApi {
  signUp(p: { email: string; password: string; options: { emailRedirectTo: string; data: Record<string, unknown> } }): Promise<{ error: AuthError }>;
  resend(p: { type: "signup"; email: string; options: { emailRedirectTo: string } }): Promise<{ error: AuthError }>;
  resetPasswordForEmail(email: string, options: { redirectTo: string }): Promise<{ error: AuthError }>;
}

export interface AccessDeps {
  /** auth.admin con service role: solo en modo Resend; null = modo Supabase. */
  admin: AdminLinkApi | null;
  /** auth del cliente de sesión; null si Supabase no está configurado. */
  session: SessionAuthApi | null;
  /** Programa el envío de nuestro correo DESPUÉS de responder (nunca lanza ni retrasa la respuesta). */
  queueEmail(req: DeliverRequest): void;
  /** Límite: true si se permite. scope "ip" (clave = IP) o "email" (clave = operación:correo en minúsculas). */
  allow(scope: "ip" | "email", key: string): boolean;
  ip: string;
  siteUrl: string;
  now(): number;
  sleep(ms: number): Promise<void>;
  newId?(): string;
  log?(event: string, data: Record<string, unknown>): void;
}

export const CONSENT_ERROR = "Para crear la cuenta tienes que aceptar las condiciones y la política de privacidad.";
const UNAVAILABLE: AccessResult = { ok: false, message: "El acceso no está disponible en este entorno." };
const TOO_MANY: AccessResult = { ok: false, message: "Demasiados intentos. Espera unos minutos." };
const FAILED: AccessResult = { ok: false, message: "No se ha podido completar. Inténtalo de nuevo." };
const OK: AccessResult = { ok: true };

/** Enlace de nuestros correos: /auth/confirm/ con el hash del token, el tipo y un destino interno (safeNext). */
export function confirmLink(siteUrl: string, tokenHash: string, type: "signup" | "recovery", next: string): string {
  const q = new URLSearchParams({ token_hash: tokenHash, type, next: safeNext(next) });
  return `${emailBaseUrl({ baseUrl: siteUrl })}/auth/confirm/?${q.toString()}`;
}

/** Vuelta de Supabase en el modo Supabase (y redirectTo de generateLink, que no usamos en el enlace). */
export function callbackLink(siteUrl: string, next: string): string {
  return `${emailBaseUrl({ baseUrl: siteUrl })}/auth/callback/?next=${encodeURIComponent(safeNext(next))}`;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const newUuid = () => globalThis.crypto.randomUUID();

async function padTo(deps: AccessDeps, started: number) {
  const wait = ACCESS_MIN_RESPONSE_MS - (deps.now() - started);
  if (wait > 0) await deps.sleep(wait);
}

function emailField(raw: unknown): { email: string } | AccessResult {
  if (typeof raw !== "string" || raw.length > 320) return { ok: false, field: "email", message: "Revisa el correo: debe tener el formato nombre@dominio.es." };
  const email = raw.trim();
  const err = validateEmail(email);
  return err ? { ok: false, field: "email", message: err } : { email };
}

function limited(deps: AccessDeps, op: "signup" | "recovery", email: string): boolean {
  // Las dos comprobaciones siempre (cada intento cuenta en ambas).
  const ip = deps.allow("ip", deps.ip);
  const address = deps.allow("email", `${op}:${email.toLowerCase()}`);
  return !ip || !address;
}

const isExisting = (e: NonNullable<AuthError>) => e.code === "email_exists" || e.code === "user_already_exists" || /already (been )?registered|already exists/i.test(e.message);
const isWeakPassword = (e: NonNullable<AuthError>) => e.code === "weak_password" || /password/i.test(e.message);
const isRateLimited = (e: NonNullable<AuthError>) => e.status === 429 || /rate.?limit|too many/i.test(`${e.code ?? ""} ${e.message}`);

/** Errores del modo Supabase (los mismos textos que mostraba el formulario). */
function translateSupabase(e: NonNullable<AuthError>, resend: boolean): AccessResult {
  if (isRateLimited(e)) return resend ? { ok: false, message: "Has pedido demasiados correos. Espera unos minutos antes de volver a intentarlo." } : TOO_MANY;
  if (resend) return { ok: false, message: "No se ha podido reenviar el correo. Inténtalo de nuevo en un momento." };
  if (/already registered/i.test(e.message)) return { ok: false, field: "email", message: "Ya existe una cuenta con ese correo. Prueba a entrar." };
  if (isWeakPassword(e)) return { ok: false, field: "password", message: "La contraseña no cumple los requisitos de seguridad." };
  return FAILED;
}

/**
 * Alta con correo y contraseña (y «Reenviar el correo» con `resend: true`). Entrada sin confiar en el cliente: { email,
 * password, consent: true, resend? }.
 */
export async function signUpWithEmailCore(deps: AccessDeps, raw: unknown): Promise<AccessResult> {
  const log = deps.log ?? defaultLog;
  if (!isObject(raw)) return FAILED;
  const e = emailField(raw.email);
  if (!("email" in e)) return e;
  const { email } = e;
  const password = raw.password;
  if (typeof password !== "string" || password.length > PASSWORD_MAX) return { ok: false, field: "password", message: "La contraseña no cumple los requisitos de seguridad." };
  const pwErr = validateNewPassword(password);
  if (pwErr) return { ok: false, field: "password", message: pwErr };
  if (raw.consent !== true) return { ok: false, field: "consent", message: CONSENT_ERROR };
  const resend = raw.resend === true;

  if (limited(deps, "signup", email)) return TOO_MANY;
  if (!deps.admin && !deps.session) return UNAVAILABLE;
  const started = deps.now();
  const redirect = callbackLink(deps.siteUrl, SIGNUP_NEXT);
  let result: AccessResult;

  if (deps.admin) {
    result = await (async (): Promise<AccessResult> => {
      let r: Awaited<ReturnType<AdminLinkApi["generateLink"]>>;
      try {
        // Correo nuevo: crea el usuario sin confirmar. Ya existente sin confirmar: token nuevo y metadatos actualizados.
        r = await deps.admin!.generateLink({ type: "signup", email, password, options: { data: { ...SIGNUP_METADATA }, redirectTo: redirect } });
      } catch {
        log("auth_access_error", { kind: "auth_signup", reason: "network" });
        return FAILED;
      }
      if (r.error) {
        // Ya confirmado: la misma respuesta que un alta nueva y ningún correo (no se revela que existe).
        if (isExisting(r.error)) {
          log("auth_access_existing", { kind: "auth_signup" });
          return OK;
        }
        log("auth_access_error", { kind: "auth_signup", code: String(r.error.code ?? "").slice(0, 40), httpStatus: r.error.status });
        if (isRateLimited(r.error)) return TOO_MANY;
        if (isWeakPassword(r.error)) return { ok: false, field: "password", message: "La contraseña no cumple los requisitos de seguridad." };
        return FAILED;
      }
      const hash = r.data?.properties?.hashed_token;
      const userId = r.data?.user?.id;
      if (!hash || !userId) {
        log("auth_access_error", { kind: "auth_signup", reason: "response" });
        return FAILED;
      }
      const url = confirmLink(deps.siteUrl, hash, "signup", SIGNUP_NEXT);
      deps.queueEmail({
        userId,
        kind: "auth_signup",
        dedupeKey: `auth_signup:${(deps.newId ?? newUuid)()}`,
        dailyMax: ACCESS_DAILY_MAX,
        to: email,
        render: () => renderAccessEmail("confirmation", { url, email }, { baseUrl: deps.siteUrl }),
      });
      return OK;
    })();
  } else {
    let error: AuthError;
    try {
      ({ error } = resend
        ? await deps.session!.resend({ type: "signup", email, options: { emailRedirectTo: redirect } })
        : await deps.session!.signUp({ email, password, options: { emailRedirectTo: redirect, data: { ...SIGNUP_METADATA } } }));
    } catch {
      error = { message: "network" };
    }
    result = error ? translateSupabase(error, resend) : OK;
  }
  await padTo(deps, started);
  return result;
}

/** «¿Has olvidado tu contraseña?»: respuesta idéntica exista o no la cuenta (y aunque Supabase falle). Entrada: { email }. */
export async function requestPasswordResetCore(deps: AccessDeps, raw: unknown): Promise<AccessResult> {
  const log = deps.log ?? defaultLog;
  const e = emailField(isObject(raw) ? raw.email : undefined);
  if (!("email" in e)) return e;
  const { email } = e;
  if (limited(deps, "recovery", email)) return TOO_MANY;
  if (!deps.admin && !deps.session) return UNAVAILABLE;
  const started = deps.now();
  const redirect = callbackLink(deps.siteUrl, RECOVERY_NEXT);

  if (deps.admin) {
    try {
      const r = await deps.admin.generateLink({ type: "recovery", email, options: { redirectTo: redirect } });
      const hash = r.data?.properties?.hashed_token;
      const userId = r.data?.user?.id;
      if (!r.error && hash && userId) {
        const url = confirmLink(deps.siteUrl, hash, "recovery", RECOVERY_NEXT);
        deps.queueEmail({
          userId,
          kind: "auth_recovery",
          dedupeKey: `auth_recovery:${(deps.newId ?? newUuid)()}`,
          dailyMax: ACCESS_DAILY_MAX,
          to: email,
          render: () => renderAccessEmail("recovery", { url, email }, { baseUrl: deps.siteUrl }),
        });
      } else if (r.error?.code !== "user_not_found") {
        log("auth_access_error", { kind: "auth_recovery", code: String(r.error?.code ?? "response").slice(0, 40), httpStatus: r.error?.status });
      }
    } catch {
      log("auth_access_error", { kind: "auth_recovery", reason: "network" });
    }
  } else {
    try {
      await deps.session!.resetPasswordForEmail(email, { redirectTo: redirect });
    } catch {
      // Igual que antes: la respuesta no depende del resultado.
    }
  }
  await padTo(deps, started);
  return OK;
}
