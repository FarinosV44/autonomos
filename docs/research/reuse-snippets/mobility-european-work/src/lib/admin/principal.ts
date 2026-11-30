import { can, requiresMfa, roles, type Principal, type Role } from "./permissions";

/**
 * Maps the VERIFIED session (user id from auth.getUser(), assurance level from the session) and the
 * user's membership rows to a Principal (#79). Nothing comes from user_metadata or client input.
 * Single tenant at launch (D-017): the first active membership wins.
 */
export type MembershipRow = {
  tenant_id: string;
  role: string;
  company_id: string | null;
  active: boolean;
  /** Owner-approved (D-054): a superadmin recovered with the emergency code may skip TOTP. */
  mfa_exempt?: boolean;
};

const isRole = (r: string): r is Role => (roles as readonly string[]).includes(r);

export function toPrincipal(
  userId: string,
  aal: string | null | undefined,
  memberships: readonly MembershipRow[],
  assignedCaseIds: readonly string[] = [],
): Principal | null {
  const m = memberships.find((x) => x.active && isRole(x.role));
  if (!m || !isRole(m.role)) return null;
  return {
    userId,
    tenantId: m.tenant_id,
    role: m.role,
    active: true,
    // D-054: only a superadmin can be exempted; RLS applies the same rule (app_private.aal2).
    mfaVerified: aal === "aal2" || (m.role === "superadmin" && m.mfa_exempt === true),
    companyId: m.company_id ?? undefined,
    assignedCaseIds,
  };
}

export type AdminStep = "login" | "mfa" | "forbidden" | "ok";

/** What an /admin request needs next. No principal = no usable account = back to login. */
export function adminStep(p: Principal | null): AdminStep {
  if (!p) return "login";
  if (requiresMfa(p.role) && !p.mfaVerified) return "mfa";
  return can(p, "admin.access", { tenantId: p.tenantId }) ? "ok" : "forbidden";
}
