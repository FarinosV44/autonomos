"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { adminStep, toPrincipal, type MembershipRow } from "@/lib/admin/principal";
import { createServiceClient, createSessionClient } from "@/lib/supabase/server";

/**
 * Back-office authentication actions (#79). Errors are generic on purpose (no account enumeration).
 * Supabase Auth hashes passwords, rate-limits attempts and issues the aal2 session after TOTP.
 */
export type FormState = { error?: string };

const credentials = z.object({ email: z.email().max(254), password: z.string().min(1).max(200) });
const totpCode = z.string().regex(/^\d{6}$/);

async function staffPrincipal(
  supabase: NonNullable<Awaited<ReturnType<typeof createSessionClient>>>,
  userId: string,
) {
  const { data } = await supabase
    .from("memberships")
    .select("tenant_id, role, company_id, active")
    .eq("user_id", userId);
  // Would this account reach the panel (or, for a collaborator, its workspace, #106) once MFA is
  // done? Clients and unknown users never do.
  const p = toPrincipal(userId, "aal2", (data ?? []) as MembershipRow[]);
  return adminStep(p) === "ok" || p?.role === "external_collaborator" ? p : null;
}

async function audit(tenantId: string, actorId: string, action: string) {
  await createServiceClient()
    ?.from("audit_log")
    .insert({ tenant_id: tenantId, actor_id: actorId, action, entity: "auth" });
}

export async function signIn(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = credentials.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });
  if (!parsed.success) return { error: "Introduce un correo y una contraseña válidos." };
  const supabase = await createSessionClient();
  if (!supabase) return { error: "El acceso no está configurado." };
  const { data, error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error || !data.user) return { error: "Correo o contraseña incorrectos." };
  const principal = await staffPrincipal(supabase, data.user.id);
  if (!principal) {
    await supabase.auth.signOut();
    return { error: "Correo o contraseña incorrectos." };
  }
  await audit(principal.tenantId, principal.userId, "auth.password_ok");
  redirect("/admin/mfa/");
}

export type Enrollment = { factorId: string; qr: string; secret: string } | { error: string };

export async function startEnrollment(): Promise<Enrollment> {
  const supabase = await createSessionClient();
  const { data: user } = (await supabase?.auth.getUser()) ?? { data: { user: null } };
  if (!supabase || !user.user || !(await staffPrincipal(supabase, user.user.id)))
    return { error: "Sesión no válida." };
  const { data: factors } = await supabase.auth.mfa.listFactors();
  if (factors?.totp.some((f) => f.status === "verified"))
    return { error: "Ya tienes un autenticador configurado." };
  for (const f of factors?.all ?? [])
    if (f.status === "unverified") await supabase.auth.mfa.unenroll({ factorId: f.id });
  const { data, error } = await supabase.auth.mfa.enroll({
    factorType: "totp",
    friendlyName: "Autenticador",
  });
  if (error || !data) return { error: "No se pudo iniciar la configuración. Inténtalo de nuevo." };
  return { factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret };
}

export async function verifyMfa(_prev: FormState, formData: FormData): Promise<FormState> {
  const code = totpCode.safeParse(formData.get("code"));
  if (!code.success) return { error: "Introduce los 6 dígitos de tu aplicación de autenticación." };
  const supabase = await createSessionClient();
  const { data: user } = (await supabase?.auth.getUser()) ?? { data: { user: null } };
  if (!supabase || !user.user) redirect("/admin/acceso/");
  const principal = await staffPrincipal(supabase, user.user.id);
  if (!principal) redirect("/admin/sin-acceso/");
  const { data: factors } = await supabase.auth.mfa.listFactors();
  const requested = formData.get("factorId");
  const factor =
    factors?.totp.find((f) => f.status === "verified") ??
    factors?.all.find((f) => f.factor_type === "totp" && f.id === requested);
  if (!factor) return { error: "Primero configura tu aplicación de autenticación." };
  const { error } = await supabase.auth.mfa.challengeAndVerify({
    factorId: factor.id,
    code: code.data,
  });
  if (error) return { error: "Código incorrecto o caducado." };
  await audit(
    principal.tenantId,
    principal.userId,
    factor.status === "verified" ? "auth.mfa_ok" : "auth.mfa_enrolled",
  );
  redirect("/admin/");
}

export async function signOut(): Promise<void> {
  const supabase = await createSessionClient();
  await supabase?.auth.signOut();
  redirect("/admin/acceso/");
}
