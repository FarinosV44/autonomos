import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { mfaChallengeUrl, totpFresh } from "@/lib/mfa-gate";
import { sessionMfaState } from "@/lib/supabase/mfa-session";
import { createServiceClient, createSessionClient } from "@/lib/supabase/server";
import { ADMIN_STRONG_AUTH_MAX_AGE_S, decideAdminAccess, mfaRequired, parseAdminEmails, type AdminAccessFacts, type AdminDenyReason } from "./access";
import { BACKUP_COOKIE, verifyBackupCookie } from "./backup";

/**
 * Puerta del backoffice. Toda página, layout y handler de /admin la llama en el SERVIDOR
 * (el layout y la página se renderizan en paralelo: la comprobación va en ambos).
 *
 * Quien no es admin —anónimo, cliente, personal sin rol admin, sin Supabase— recibe
 * `notFound()`: la misma 404 que cualquier ruta inexistente, sin pista de que /admin existe.
 * Solo a quien YA es admin verificado (rol, correo, lista, factor previo al rol) y le falta el segundo factor reciente
 * se le redirige a /acceso/mfa/ (no revela nada a un no-admin).
 * El aal y el amr salen de getClaims() (JWT verificado), nunca del cookie sin verificar.
 * El cliente de service_role solo se crea DESPUÉS de superar la comprobación y nunca sale del servidor.
 */
export interface AdminContext {
  user: { id: string; email: string | null };
  /** Cliente con service_role: lecturas transversales. Solo servidor, solo tras la comprobación. */
  db: SupabaseClient;
}

interface Gathered {
  facts: AdminAccessFacts;
  /** Solo si hay sesión. */
  user: { id: string; email: string | null } | null;
}

/** Reúne los hechos (sesión, staff, claims verificadas, factores, cookie de emergencia) una vez por petición. */
const gather = cache(async function gather(): Promise<Gathered | null> {
  const session = await createSessionClient();
  if (!session) return null;
  const state = await sessionMfaState(session);
  const nowSec = Math.floor(Date.now() / 1000);
  const allowEmails = parseAdminEmails(process.env.ADMIN_EMAILS);
  const requireMfa = mfaRequired(process.env);
  if (!state) return { user: null, facts: { user: null, staff: null, aal: null, totpFresh: false, verifiedFactorDates: [], backupCookieValid: false, allowEmails, requireMfa } };

  // RLS (staff_self): un usuario solo ve su propia fila (y staff no lleva la política restrictiva de MFA).
  const { data: staff } = await session.from("staff").select("role, active, created_at").eq("user_id", state.user.id).maybeSingle();
  const store = await cookies();
  const facts: AdminAccessFacts = {
    user: { id: state.user.id, email: state.user.email ?? null, emailConfirmed: Boolean(state.user.email_confirmed_at) },
    staff: staff ? { role: String(staff.role), active: staff.active === true, createdAt: typeof staff.created_at === "string" ? staff.created_at : null } : null,
    aal: state.aal,
    totpFresh: totpFresh(state.amr, nowSec, ADMIN_STRONG_AUTH_MAX_AGE_S),
    verifiedFactorDates: (state.user.factors ?? []).filter((f) => f.factor_type === "totp" && f.status === "verified").map((f) => f.created_at),
    backupCookieValid: verifyBackupCookie(store.get(BACKUP_COOKIE)?.value, state.user.id, process.env, nowSec),
    allowEmails,
    requireMfa,
  };
  return { user: { id: state.user.id, email: state.user.email ?? null }, facts };
});

/** Resultado de la comprobación, sin efectos: o el contexto de admin o el motivo de la denegación. */
type Resolution = { ok: true; ctx: AdminContext } | { ok: false; reason: AdminDenyReason };

const resolveAdmin = cache(async function resolveAdmin(): Promise<Resolution> {
  const refuse = (reason: AdminDenyReason): Resolution => {
    // Solo el motivo (sin datos personales) para poder diagnosticar un acceso legítimo denegado.
    if (reason !== "anonymous" && reason !== "no-config") console.warn(`[admin] acceso denegado: ${reason}`);
    return { ok: false, reason };
  };
  const g = await gather();
  if (!g) return refuse("no-config");
  const decision = decideAdminAccess(g.facts);
  if (!decision.ok) return refuse(decision.reason);
  const db = createServiceClient();
  if (!db || !g.user) return refuse("no-service-client");
  return { ok: true, ctx: { user: g.user, db } };
});

/**
 * Contexto de admin, o: 404 (no admin), o redirección al desafío del segundo factor (admin verificado al que le
 * falta un segundo factor reciente).
 */
export async function requireAdmin(): Promise<AdminContext> {
  const r = await resolveAdmin();
  if (r.ok) return r.ctx;
  if (r.reason === "mfa-required") redirect(mfaChallengeUrl("/admin/"));
  notFound();
}

/**
 * ¿Es esta sesión un staff admin activo que solo necesita el segundo factor? (único caso en que se ofrece la contraseña
 * de emergencia). Devuelve el usuario o null. No crea el cliente de servicio.
 */
export async function adminPendingStrongAuth(): Promise<{ id: string; email: string | null } | null> {
  const g = await gather();
  if (!g?.user) return null;
  const d = decideAdminAccess({ ...g.facts, backupCookieValid: false });
  return !d.ok && d.reason === "mfa-required" ? g.user : null;
}

/**
 * Metadatos de una página del backoffice. Los metadatos se resuelven aunque la página acabe en 404 y viajan en su
 * HTML y su flujo RSC: a un no-admin se le devuelven vacíos para que la 404 sea la de cualquier ruta (título
 * «Página no encontrada»), sin «Backoffice» ni nada propio. (Lanzar notFound() aquí quitaría el título de la 404 y la
 * haría distinta.)
 */
export const adminMetadata = (title: string) => async (): Promise<Metadata> => {
  const r = await resolveAdmin();
  return r.ok ? { title: `${title} · Backoffice` } : {};
};

/** Metadatos del layout: solo noindex, y solo para admins (ver adminMetadata). */
export async function adminLayoutMetadata(): Promise<Metadata> {
  const r = await resolveAdmin();
  return r.ok ? { robots: { index: false, follow: false } } : {};
}
