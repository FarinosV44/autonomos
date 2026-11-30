import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { createServiceClient, createSessionClient } from "@/lib/supabase/server";
import { decideAdminAccess, mfaRequired, parseAdminEmails, type AdminDenyReason } from "./access";

/**
 * Puerta del backoffice. Toda página, layout y handler de /admin la llama en el SERVIDOR
 * (el layout y la página se renderizan en paralelo: la comprobación va en ambos).
 *
 * Quien no es admin —anónimo, cliente, personal sin rol admin, sin MFA, sin Supabase— recibe
 * `notFound()`: la misma 404 que cualquier ruta inexistente, sin pista de que /admin existe.
 * El cliente de service_role solo se crea DESPUÉS de superar la comprobación y nunca sale del servidor.
 */
export interface AdminContext {
  user: { id: string; email: string | null };
  /** Cliente con service_role: lecturas transversales. Solo servidor, solo tras la comprobación. */
  db: SupabaseClient;
}

/** Resultado de la comprobación, sin efectos: o el contexto de admin o el motivo de la denegación. */
type Resolution = { ok: true; ctx: AdminContext } | { ok: false; reason: AdminDenyReason };

/** Comprueba el acceso UNA vez por petición (cache). Nunca llama a notFound() ni crea service_role antes de tiempo. */
const resolveAdmin = cache(async function resolveAdmin(): Promise<Resolution> {
  const refuse = (reason: AdminDenyReason): Resolution => {
    // Solo el motivo (sin datos personales) para poder diagnosticar un acceso legítimo denegado.
    if (reason !== "anonymous" && reason !== "no-config") console.warn(`[admin] acceso denegado: ${reason}`);
    return { ok: false, reason };
  };
  const session = await createSessionClient();
  if (!session) return refuse("no-config");

  const { data } = await session.auth.getUser();
  const authUser = data.user;
  if (!authUser) return refuse("anonymous");

  // RLS (staff_self): un usuario solo ve su propia fila.
  const { data: staff } = await session.from("staff").select("role, active").eq("user_id", authUser.id).maybeSingle();
  const { data: aalData } = await session.auth.mfa.getAuthenticatorAssuranceLevel();

  const decision = decideAdminAccess({
    user: { id: authUser.id, email: authUser.email ?? null, emailConfirmed: Boolean(authUser.email_confirmed_at) },
    staff: staff ? { role: String(staff.role), active: staff.active === true } : null,
    aal: aalData?.currentLevel ?? null,
    allowEmails: parseAdminEmails(process.env.ADMIN_EMAILS),
    requireMfa: mfaRequired(process.env),
  });
  if (!decision.ok) return refuse(decision.reason);

  const db = createServiceClient();
  if (!db) return refuse("no-service-client");
  return { ok: true, ctx: { user: { id: authUser.id, email: authUser.email ?? null }, db } };
});

/** Contexto de admin o notFound(): la puerta de páginas, layout y handlers. */
export async function requireAdmin(): Promise<AdminContext> {
  const r = await resolveAdmin();
  if (!r.ok) notFound();
  return r.ctx;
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
