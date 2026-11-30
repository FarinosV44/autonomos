/**
 * Decisión de acceso al backoffice (/admin). Función PURA, sin Next ni Supabase, para poder probarla.
 * Quien llama (guard.ts) reúne los hechos; aquí solo se decide. Cualquier duda deniega.
 *
 * Una persona es administradora si, a la vez:
 *  1. tiene sesión y su correo está confirmado;
 *  2. tiene una fila ACTIVA en public.staff con role = 'admin' (el cliente no puede escribirla);
 *  3. si ADMIN_EMAILS está definida, su correo figura en esa lista (requisito adicional, nunca sustitutivo);
 *  4. su sesión es de nivel aal2 (MFA). Solo fuera de producción se puede relajar con ADMIN_REQUIRE_MFA=false.
 */
export type AdminDenyReason = "no-config" | "anonymous" | "unconfirmed" | "not-staff" | "inactive" | "not-admin-role" | "not-allowlisted" | "mfa-required" | "no-service-client";

export interface AdminAccessFacts {
  user: { id: string; email: string | null; emailConfirmed: boolean } | null;
  staff: { role: string; active: boolean } | null;
  /** Nivel de aseguramiento de la sesión ("aal1" | "aal2"), null si no se pudo leer. */
  aal: string | null;
  allowEmails: string[] | null;
  requireMfa: boolean;
}

export type AdminDecision = { ok: true } | { ok: false; reason: AdminDenyReason };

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
  if (f.requireMfa && f.aal !== "aal2") return { ok: false, reason: "mfa-required" };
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

/** MFA obligatorio. Solo se relaja fuera de producción y con ADMIN_REQUIRE_MFA=false explícito. */
export function mfaRequired(env: { ADMIN_REQUIRE_MFA?: string; SITE_ENV?: string; NODE_ENV?: string }): boolean {
  if (env.SITE_ENV === "production" || env.NODE_ENV === "production") return true;
  return env.ADMIN_REQUIRE_MFA?.trim().toLowerCase() !== "false";
}
