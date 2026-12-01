/**
 * Decisión de acceso al backoffice (/admin). Función PURA, sin Next ni Supabase, para poder probarla.
 * Quien llama (guard.ts) reúne los hechos; aquí solo se decide. Cualquier duda deniega.
 *
 * Una persona es administradora si, a la vez:
 *  1. tiene sesión y su correo está confirmado;
 *  2. tiene una fila ACTIVA en public.staff con role = 'admin' (el cliente no puede escribirla);
 *  3. si ADMIN_EMAILS está definida, su correo figura en esa lista (requisito adicional, nunca sustitutivo);
 *  4. (con MFA exigido) tenía ya un factor TOTP verificado ANTES de que se le concediera el rol: un factor
 *     inscrito después podría haberlo puesto un atacante con la contraseña;
 *  5. (con MFA exigido) segundo factor reciente: sesión aal2 con un TOTP superado hace ≤ 12 h, o una cookie
 *     válida de la contraseña de emergencia para ESE usuario (src/server/admin/backup.ts).
 */
export type AdminDenyReason = "no-config" | "anonymous" | "unconfirmed" | "not-staff" | "inactive" | "not-admin-role" | "not-allowlisted" | "mfa-bootstrap" | "mfa-required" | "no-service-client";

/** Vigencia máxima del segundo factor para /admin. */
export const ADMIN_STRONG_AUTH_MAX_AGE_S = 12 * 60 * 60;

export interface AdminAccessFacts {
  user: { id: string; email: string | null; emailConfirmed: boolean } | null;
  staff: { role: string; active: boolean; createdAt: string | null } | null;
  /** Nivel de aseguramiento del JWT verificado (getClaims): "aal1" | "aal2". */
  aal: string | null;
  /** ¿El último TOTP de esta sesión tiene ≤ 12 h? (amr del JWT verificado). */
  totpFresh: boolean;
  /** Fechas de alta de los factores TOTP VERIFICADOS del usuario. */
  verifiedFactorDates: string[];
  /** ¿Cookie de la contraseña de emergencia válida para este usuario? */
  backupCookieValid: boolean;
  allowEmails: string[] | null;
  requireMfa: boolean;
}

export type AdminDecision = { ok: true } | { ok: false; reason: AdminDenyReason };

/** ¿Hay un factor verificado dado de alta antes (o a la vez) que el rol de staff? */
export function factorPredatesRole(verifiedFactorDates: readonly string[], staffCreatedAt: string | null): boolean {
  const role = staffCreatedAt ? Date.parse(staffCreatedAt) : NaN;
  if (Number.isNaN(role)) return false;
  return verifiedFactorDates.some((d) => {
    const t = Date.parse(d);
    return !Number.isNaN(t) && t <= role;
  });
}

export function decideAdminAccess(f: AdminAccessFacts): AdminDecision {
  if (!f.user) return { ok: false, reason: "anonymous" };
  if (!f.user.emailConfirmed) return { ok: false, reason: "unconfirmed" };
  if (!f.staff) return { ok: false, reason: "not-staff" };
  if (f.staff.role !== "admin") return { ok: false, reason: "not-admin-role" };
  if (!f.staff.active) return { ok: false, reason: "inactive" };
  if (f.allowEmails !== null) {
    const email = f.user.email?.trim().toLowerCase();
    if (!email || !f.allowEmails.includes(email)) return { ok: false, reason: "not-allowlisted" };
  }
  if (f.requireMfa) {
    if (!factorPredatesRole(f.verifiedFactorDates, f.staff.createdAt)) return { ok: false, reason: "mfa-bootstrap" };
    const strong = (f.aal === "aal2" && f.totpFresh) || f.backupCookieValid;
    if (!strong) return { ok: false, reason: "mfa-required" };
  }
  return { ok: true };
}

/**
 * ADMIN_EMAILS="a@x.es, b@y.es" → lista en minúsculas. Sin definir o vacía → null (sin restricción adicional).
 * Si se define pero ningún elemento es un correo válido (p. ej. una errata), la lista queda VACÍA y nadie entra.
 */
export function parseAdminEmails(raw: string | undefined): string[] | null {
  if (raw === undefined || raw.trim() === "") return null;
  return raw
    .split(/[,;\s]+/)
    .map((e) => e.trim().toLowerCase())
    .filter((e) => /^[^@\s]+@[^@\s]+$/.test(e));
}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

/**
 * MFA obligatorio. Solo se relaja con ADMIN_REQUIRE_MFA=false si TODO esto es cierto: NODE_ENV es «development»,
 * SITE_ENV no es «production» y el Supabase configurado es local (localhost/127.0.0.1). Con un proyecto real no se
 * puede desactivar ni en desarrollo.
 */
export function mfaRequired(env: { ADMIN_REQUIRE_MFA?: string; SITE_ENV?: string; NODE_ENV?: string; NEXT_PUBLIC_SUPABASE_URL?: string }): boolean {
  if (env.ADMIN_REQUIRE_MFA?.trim().toLowerCase() !== "false") return true;
  if (env.NODE_ENV !== "development" || env.SITE_ENV === "production") return true;
  try {
    return !LOCAL_HOSTS.has(new URL(env.NEXT_PUBLIC_SUPABASE_URL ?? "").hostname);
  } catch {
    return true;
  }
}
