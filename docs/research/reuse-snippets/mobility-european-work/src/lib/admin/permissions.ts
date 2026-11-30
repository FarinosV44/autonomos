/**
 * Single permission layer for the admin panel and the client portal (issue #79, D-021).
 * Callers ask "may this principal perform ACTION on this RESOURCE?" — never "is this a superadmin?".
 * The same matrix is mirrored by Postgres RLS when the Supabase schema lands (#16); access is never
 * granted from client-side menus, user_metadata or stale JWT claims. Everything fails closed.
 */
export const staffRoles = [
  "superadmin",
  "responsible_lawyer",
  "case_manager",
  "admin_assistant",
] as const;
export const roles = [
  ...staffRoles,
  "external_collaborator",
  "client_admin",
  "client_contributor",
] as const;
export type Role = (typeof roles)[number];

export const actions = [
  "admin.access",
  "lead.read",
  "lead.manage",
  "company.read",
  "company.manage",
  "case.read",
  "case.manage",
  "case.transition",
  "gate.override",
  "legal.approve",
  "document.upload",
  "document.download",
  "document.review",
  "task.manage",
  "invoice.read",
  "invoice.manage",
  /** Tariff sheet (S16-08): read prices and margins, edit drafts, approve or publish. */
  "pricing.read",
  "pricing.manage",
  "pricing.approve",
  "user.invite",
  "role.manage",
  "partner.manage",
  "content.edit",
  "content.publish",
  "seo.read",
  "audit.read",
  "settings.manage",
] as const;
export type Action = (typeof actions)[number];

const matrix: Record<Role, readonly Action[]> = {
  superadmin: actions,
  responsible_lawyer: [
    "admin.access",
    "lead.read",
    "lead.manage",
    "company.read",
    "company.manage",
    "case.read",
    "case.manage",
    "case.transition",
    "gate.override",
    "legal.approve",
    "document.upload",
    "document.download",
    "document.review",
    "task.manage",
    "invoice.read",
    "pricing.read",
    "user.invite",
    "content.edit",
    "content.publish",
    "seo.read",
    "audit.read",
  ],
  case_manager: [
    "admin.access",
    "lead.read",
    "lead.manage",
    "company.read",
    "company.manage",
    "case.read",
    "case.manage",
    "case.transition",
    "document.upload",
    "document.download",
    "document.review",
    "task.manage",
    "invoice.read",
    "user.invite",
    "content.edit",
    "seo.read",
  ],
  admin_assistant: [
    "admin.access",
    "lead.read",
    "company.read",
    "case.read",
    "document.upload",
    "document.download",
    "task.manage",
    "invoice.read",
    "invoice.manage",
    "pricing.read",
    "pricing.manage",
  ],
  // Scoped to the cases assigned to them; never the whole tenant.
  external_collaborator: ["case.read", "document.upload", "document.download", "task.manage"],
  // Scoped to their own company.
  client_admin: [
    "case.read",
    "document.upload",
    "document.download",
    "invoice.read",
    "user.invite",
  ],
  client_contributor: ["case.read", "document.upload"],
};

/** Roles that must have a verified TOTP factor in the current session (D-021). */
const mfaRequired: ReadonlySet<Role> = new Set<Role>([...staffRoles, "external_collaborator"]);

export type Principal = {
  userId: string;
  tenantId: string;
  role: Role;
  active: boolean;
  /** The session's assurance level is aal2 (verified TOTP), read server-side. */
  mfaVerified: boolean;
  /** Client roles: the company they belong to. */
  companyId?: string;
  /** External collaborators: the only cases they may touch. */
  assignedCaseIds?: readonly string[];
};

export type Resource = { tenantId: string; companyId?: string; caseId?: string };

export class ForbiddenError extends Error {
  constructor(readonly action: Action) {
    super(`Forbidden: ${action}`);
    this.name = "ForbiddenError";
  }
}

export function requiresMfa(role: Role): boolean {
  return mfaRequired.has(role);
}

export function roleAllows(role: Role, action: Action): boolean {
  return matrix[role].includes(action);
}

export function can(principal: Principal, action: Action, resource: Resource): boolean {
  if (!principal.active || principal.tenantId !== resource.tenantId) return false;
  if (mfaRequired.has(principal.role) && !principal.mfaVerified) return false;
  if (!roleAllows(principal.role, action)) return false;

  switch (principal.role) {
    case "external_collaborator":
      return (
        resource.caseId !== undefined && (principal.assignedCaseIds ?? []).includes(resource.caseId)
      );
    case "client_admin":
    case "client_contributor":
      return principal.companyId !== undefined && resource.companyId === principal.companyId;
    default:
      return true;
  }
}

export function assertCan(principal: Principal, action: Action, resource: Resource): void {
  if (!can(principal, action, resource)) throw new ForbiddenError(action);
}

export type AdminSection = { id: string; label: string; href: string; requires: Action };

/** Admin sidebar, in display order. A section shows only when its action is allowed. */
export const adminSections: readonly AdminSection[] = [
  { id: "overview", label: "Resumen", href: "/admin/", requires: "admin.access" },
  { id: "crm", label: "CRM", href: "/admin/crm/", requires: "lead.read" },
  {
    id: "proposals",
    label: "Presupuestos",
    href: "/admin/presupuestos/",
    requires: "pricing.read",
  },
  { id: "companies", label: "Empresas", href: "/admin/empresas/", requires: "company.read" },
  { id: "cases", label: "Expedientes", href: "/admin/expedientes/", requires: "case.read" },
  {
    id: "documents",
    label: "Documentos",
    href: "/admin/documentos/",
    requires: "document.download",
  },
  { id: "tasks", label: "Tareas", href: "/admin/tareas/", requires: "task.manage" },
  { id: "seo", label: "SEO", href: "/admin/seo/", requires: "seo.read" },
  { id: "content", label: "Contenido", href: "/admin/contenido/", requires: "content.edit" },
  {
    id: "partners",
    label: "Colaboradores",
    href: "/admin/colaboradores/",
    requires: "partner.manage",
  },
  {
    id: "pricing",
    label: "Tarifas y presupuestos",
    href: "/admin/tarifas/",
    requires: "pricing.read",
  },
  {
    id: "funnel",
    label: "Embudo comercial",
    href: "/admin/embudo/",
    requires: "pricing.read",
  },
  { id: "finance", label: "Finanzas", href: "/admin/finanzas/", requires: "invoice.read" },
  { id: "settings", label: "Ajustes", href: "/admin/ajustes/", requires: "settings.manage" },
];

export function visibleSections(principal: Principal): AdminSection[] {
  const tenant = { tenantId: principal.tenantId };
  if (!can(principal, "admin.access", tenant)) return [];
  return adminSections.filter((s) => can(principal, s.requires, tenant));
}

export type RoleChangeAudit = {
  action: "role.change";
  actorId: string;
  targetUserId: string;
  tenantId: string;
  from: Role;
  to: Role;
  at: string;
};

/** Validates a role change and returns the audit entry to persist with it (never one without the other). */
export function changeRole(
  actor: Principal,
  target: { userId: string; tenantId: string; role: Role },
  to: Role,
  at: Date,
): RoleChangeAudit {
  if (actor.userId === target.userId) throw new ForbiddenError("role.manage");
  assertCan(actor, "role.manage", { tenantId: target.tenantId });
  return {
    action: "role.change",
    actorId: actor.userId,
    targetUserId: target.userId,
    tenantId: target.tenantId,
    from: target.role,
    to,
    at: at.toISOString(),
  };
}

export type MembershipChange = { active?: boolean; role?: Role };
export type MembershipChangeError = "self" | "forbidden" | "client-role" | "last-superadmin";

/**
 * Staff membership changes from the settings screen (#79). Client roles are managed from the client
 * portal, never here; nobody changes their own access; the firm always keeps an active superadmin.
 */
export function membershipChangeError(
  actor: Principal,
  target: { userId: string; tenantId: string; role: Role; active: boolean },
  change: MembershipChange,
  activeSuperadmins: number,
): MembershipChangeError | null {
  if (actor.userId === target.userId) return "self";
  if (!can(actor, "role.manage", { tenantId: target.tenantId })) return "forbidden";
  if (change.role && change.role.startsWith("client_")) return "client-role";
  const losesSuperadmin =
    target.role === "superadmin" &&
    target.active &&
    (change.active === false || (change.role !== undefined && change.role !== "superadmin"));
  if (losesSuperadmin && activeSuperadmins <= 1) return "last-superadmin";
  return null;
}
