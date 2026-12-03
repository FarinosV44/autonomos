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
 * Solo en el modo Resend (hay RESEND_API_KEY y SUPABASE_SERVICE_ROLE_KEY): `auth.admin.generateLink` con service role crea el
 * usuario (alta) o el token (recuperación) SIN enviar correo y devuelve `properties.hashed_token`; enviamos nuestro correo con
 * el enlace propio `/auth/confirm/?token_hash=…&type=…&next=…` (página que verifica desde el navegador al pulsar un botón).
 * Referencias: https://supabase.com/docs/reference/javascript/auth-admin-generatelink y el código de GoTrue
 * (https://github.com/supabase/auth/blob/master/internal/api/mail.go: no envía correo; `email_exists` si el correo ya está
 * confirmado; la contraseña solo se valida si el correo es nuevo; `user_not_found` en la recuperación de un correo desconocido).
 * Sin modo Resend, los formularios llaman a Supabase desde el navegador como siempre (límites de Supabase por IP del usuario) y
 * estas funciones responden «no disponible» sin llamar a nada.
 *
 * No revela si un correo tiene cuenta: misma respuesta y tiempo mínimo igual (ACCESS_MIN_RESPONSE_MS); el envío va después de
 * responder. Límites por IP (/48 en IPv6), por correo normalizado y un tope global que falla cerrado. Sin Next: se prueba con dobles.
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
  ): Promise<{
    data: { properties: { hashed_token: string } | null; user: { id: string; email_confirmed_at?: string | null; confirmed_at?: string | null; invited_at?: string | null } | null } | null;
    error: AuthError;
  }>;
  updateUserById(id: string, attrs: { password: string }): Promise<{ error: AuthError }>;
}

/**
 * Ámbitos de límite: "ip" (clave = IP o prefijo /48), "email" (operación:correo normalizado), "email_strict" (igual, más
 * estricto, cuando no hay IP fiable) y "global" (todos los envíos de acceso).
 */
export type LimitScope = "ip" | "email" | "email_strict" | "global";

export interface AccessDeps {
  /** auth.admin con service role: solo en modo Resend; null = sin modo Resend. */
  admin: AdminLinkApi | null;
  /** Programa el envío de nuestro correo DESPUÉS de responder (nunca lanza ni retrasa la respuesta). */
  queueEmail(req: DeliverRequest): void;
  /** Límite: true si se permite. */
  allow(scope: LimitScope, key: string): boolean;
  /** IP de clientIp (IPv6 ya agrupada en /64); "unknown" o "invalid" si no hay cabecera fiable. */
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

/** redirectTo de generateLink (no lo usamos en nuestro enlace; Supabase lo exige en la lista de redirecciones o usa el Site URL). */
export function callbackLink(siteUrl: string, next: string): string {
  return `${emailBaseUrl({ baseUrl: siteUrl })}/auth/callback/?next=${encodeURIComponent(safeNext(next))}`;
}

/** Clave de IP para el límite: IPv4 tal cual; IPv6 (ya en /64 por clientIp) agrupada en /48. */
export function ipLimitKey(ip: string): string {
  const m = /^([0-9a-f]{1,4}):([0-9a-f]{1,4}):([0-9a-f]{1,4})(?::[0-9a-f]{1,4})?::\/64$/i.exec(ip);
  return m ? `${m[1]}:${m[2]}:${m[3]}::/48`.toLowerCase() : ip;
}

/** Correo normalizado SOLO para la clave del límite: minúsculas, sin «+alias» y, en Gmail, sin puntos. */
export function limitEmailKey(email: string): string {
  const lower = email.trim().toLowerCase();
  const at = lower.lastIndexOf("@");
  if (at < 1) return lower;
  let local = lower.slice(0, at).split("+")[0] || lower.slice(0, at);
  let domain = lower.slice(at + 1);
  if (domain === "googlemail.com") domain = "gmail.com";
  if (domain === "gmail.com") local = local.replaceAll(".", "");
  return `${local}@${domain}`;
}

const UNTRUSTED_IPS = new Set(["unknown", "invalid"]);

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

/** IP y correo. Sin IP fiable no se usa una clave compartida por todos (bloquearía a todos), sino un límite por correo más estricto. */
function limited(deps: AccessDeps, op: "signup" | "recovery", email: string): boolean {
  const key = `${op}:${limitEmailKey(email)}`;
  if (UNTRUSTED_IPS.has(deps.ip)) {
    (deps.log ?? defaultLog)("auth_access_no_ip", { kind: op });
    return !deps.allow("email_strict", key);
  }
  // Las dos comprobaciones siempre (cada intento cuenta en ambas).
  const ip = deps.allow("ip", ipLimitKey(deps.ip));
  const address = deps.allow("email", key);
  return !ip || !address;
}

/** Tope global de envíos de acceso: si se supera, misma respuesta, sin llamar a Supabase y sin correo (falla cerrado). */
function overGlobal(deps: AccessDeps, kind: "auth_signup" | "auth_recovery"): boolean {
  if (deps.allow("global", "access")) return false;
  (deps.log ?? defaultLog)("auth_access_global_limit", { kind });
  return true;
}

const isExisting = (e: NonNullable<AuthError>) => e.code === "email_exists" || e.code === "user_already_exists" || /already (been )?registered|already exists/i.test(e.message);
/** Errores que GoTrue solo da con correos NUEVOS (valida la contraseña y los datos al crear): se tratan en silencio. */
const isNewOnlyValidation = (e: NonNullable<AuthError>) => e.code === "weak_password" || e.code === "validation_failed" || /password/i.test(e.message);
const isRateLimited = (e: NonNullable<AuthError>) => e.status === 429 || /rate.?limit|too many/i.test(`${e.code ?? ""} ${e.message}`);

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
  const admin = deps.admin;
  if (!admin) return UNAVAILABLE;
  if (limited(deps, "signup", email)) return TOO_MANY;
  const started = deps.now();

  const result = await (async (): Promise<AccessResult> => {
    if (overGlobal(deps, "auth_signup")) return OK;
    let r: Awaited<ReturnType<AdminLinkApi["generateLink"]>>;
    try {
      // Correo nuevo: crea el usuario sin confirmar. Ya existente sin confirmar: token nuevo y metadatos actualizados.
      r = await admin.generateLink({ type: "signup", email, password, options: { data: { ...SIGNUP_METADATA }, redirectTo: callbackLink(deps.siteUrl, SIGNUP_NEXT) } });
    } catch {
      log("auth_access_error", { kind: "auth_signup", reason: "network" });
      return FAILED;
    }
    if (r.error) {
      // Ya confirmado, o un rechazo que solo ocurre con correos nuevos: la misma respuesta que un alta, sin correo.
      if (isExisting(r.error) || isNewOnlyValidation(r.error)) {
        log("auth_access_silent", { kind: "auth_signup", code: String(r.error.code ?? "").slice(0, 40) });
        return OK;
      }
      log("auth_access_error", { kind: "auth_signup", code: String(r.error.code ?? "").slice(0, 40), httpStatus: r.error.status });
      return isRateLimited(r.error) ? TOO_MANY : FAILED;
    }
    const hash = r.data?.properties?.hashed_token;
    const user = r.data?.user;
    if (!hash || !user?.id) {
      log("auth_access_error", { kind: "auth_signup", reason: "response" });
      return FAILED;
    }
    // Pre-registro: si el correo ya tenía una cuenta SIN confirmar (quizá creada por otra persona), GoTrue no cambia su
    // contraseña; se fija la de este registro antes de enviar el enlace. Nunca se toca la de una cuenta confirmada.
    // Una invitación pendiente (invited_at) no se toca ni se le manda enlace de alta: su contraseña la fija quien fue invitado.
    if (user.invited_at) {
      log("auth_access_error", { kind: "auth_signup", reason: "invited" });
      return OK;
    }
    if (!user.email_confirmed_at && !user.confirmed_at) {
      let updated: { error: AuthError };
      try {
        updated = await admin.updateUserById(user.id, { password });
      } catch {
        updated = { error: { message: "network" } };
      }
      if (updated.error) {
        log("auth_access_error", { kind: "auth_signup", reason: "password_update" });
        // Mismo silencio que en generateLink: un error distinto delataría que la cuenta ya existía (p. ej. contraseña filtrada).
        return isNewOnlyValidation(updated.error) ? OK : FAILED;
      }
    }
    const url = confirmLink(deps.siteUrl, hash, "signup", SIGNUP_NEXT);
    deps.queueEmail({
      userId: user.id,
      kind: "auth_signup",
      dedupeKey: `auth_signup:${(deps.newId ?? newUuid)()}`,
      dailyMax: ACCESS_DAILY_MAX,
      to: email,
      render: () => renderAccessEmail("confirmation", { url, email }, { baseUrl: deps.siteUrl }),
    });
    return OK;
  })();
  await padTo(deps, started);
  return result;
}

/** «¿Has olvidado tu contraseña?»: respuesta idéntica exista o no la cuenta (y aunque Supabase falle). Entrada: { email }. */
export async function requestPasswordResetCore(deps: AccessDeps, raw: unknown): Promise<AccessResult> {
  const log = deps.log ?? defaultLog;
  const e = emailField(isObject(raw) ? raw.email : undefined);
  if (!("email" in e)) return e;
  const { email } = e;
  const admin = deps.admin;
  if (!admin) return UNAVAILABLE;
  if (limited(deps, "recovery", email)) return TOO_MANY;
  const started = deps.now();

  if (!overGlobal(deps, "auth_recovery")) {
    try {
      const r = await admin.generateLink({ type: "recovery", email, options: { redirectTo: callbackLink(deps.siteUrl, RECOVERY_NEXT) } });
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
  }
  await padTo(deps, started);
  return OK;
}
