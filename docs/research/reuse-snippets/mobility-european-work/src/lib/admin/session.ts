import "server-only";
import { redirect } from "next/navigation";
import { createSessionClient } from "@/lib/supabase/server";
import { assertCan, type Action, type Principal } from "./permissions";
import { liveAssignmentIds } from "@/lib/cases/partners";
import { adminStep, toPrincipal, type MembershipRow } from "./principal";

/**
 * Data access layer for /admin (#79). The user is verified with the Auth server (getUser), the
 * assurance level is read from the session, and the membership is read through RLS as that user.
 */
export type AdminSession =
  | { state: "unconfigured" }
  | { state: "anonymous" }
  | { state: "signed-in"; userId: string; email?: string; principal: Principal | null };

export async function getAdminSession(): Promise<AdminSession> {
  const supabase = await createSessionClient();
  if (!supabase) return { state: "unconfigured" };
  const { data: userData } = await supabase.auth.getUser();
  const user = userData.user;
  if (!user) return { state: "anonymous" };
  const [{ data: aal }, { data: rows }] = await Promise.all([
    supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
    supabase
      .from("memberships")
      .select("tenant_id, role, company_id, active, mfa_exempt")
      .eq("user_id", user.id),
  ]);
  const memberships = (rows ?? []) as MembershipRow[];
  // External collaborators (#106): only live (not expired, not revoked) assignments open a case.
  let assigned: string[] = [];
  if (memberships.some((m) => m.active && m.role === "external_collaborator")) {
    const { data: a } = await supabase
      .from("case_assignments")
      .select("case_id, expires_at, revoked_at")
      .eq("user_id", user.id);
    assigned = liveAssignmentIds(a ?? [], new Date());
  }
  const principal = toPrincipal(user.id, aal?.currentLevel, memberships, assigned);
  return { state: "signed-in", userId: user.id, email: user.email, principal };
}

/** Gate for every admin page and action: login → MFA → permission. Returns the principal. */
export async function requireAdmin(
  action: Action = "admin.access",
): Promise<{ principal: Principal; email?: string }> {
  const session = await getAdminSession();
  if (session.state === "unconfigured") redirect("/admin/no-configurado/");
  if (session.state === "anonymous") redirect("/admin/acceso/");
  const step = adminStep(session.principal);
  if (step === "login") redirect("/admin/acceso/");
  if (step === "mfa") redirect("/admin/mfa/");
  // External collaborators have their own workspace (#106 step 2), not the staff panel.
  if (step === "forbidden" && session.principal?.role === "external_collaborator")
    redirect("/admin/colaboracion/");
  if (step === "forbidden" || !session.principal) redirect("/admin/sin-acceso/");
  assertCan(session.principal, action, { tenantId: session.principal.tenantId });
  return { principal: session.principal, email: session.email };
}
