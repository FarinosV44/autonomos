import "server-only";
import { z } from "zod";
import type { AdminContext } from "./guard";
import type { KeyCursor, SubscriptionStatus } from "./query";

/**
 * Lecturas transversales del backoffice. Cada una llama a una función SQL que solo puede ejecutar
 * service_role (migración 20261201000000) y valida la respuesta con zod: lo que no cuadra falla en
 * voz alta en lugar de pintarse a medias. Reciben el AdminContext, así que no se pueden usar sin
 * haber superado requireAdmin().
 */
const num = z.coerce.number();

const Overview = z.object({
  users_total: num,
  signups_7d: num,
  signups_30d: num,
  users_by_plan: z.record(z.string(), num),
  subscriptions_by_status: z.array(z.object({ plan: z.string(), status: z.string(), n: num })),
  invoices_total: num,
  invoices_confirmed: num,
  documents_total: num,
});
export type Overview = z.infer<typeof Overview>;

const UserRow = z.object({
  id: z.string(),
  email: z.string().nullable(),
  full_name: z.string().nullable(),
  created_at: z.string(),
  last_sign_in_at: z.string().nullable(),
  plan: z.string(),
  status: z.string(),
  invoices: num,
});
export type UserRow = z.infer<typeof UserRow>;

const SubscriptionJson = z
  .object({
    plan: z.string(),
    status: z.string(),
    current_period_end: z.string().nullable(),
    cancel_at_period_end: z.boolean(),
    stripe_customer_id: z.string().nullable(),
    updated_at: z.string(),
  })
  .nullable();

const UserDetail = z
  .object({
    id: z.string(),
    email: z.string().nullable(),
    email_confirmed_at: z.string().nullable(),
    last_sign_in_at: z.string().nullable(),
    created_at: z.string(),
    full_name: z.string().nullable(),
    entity_type: z.string(),
    region: z.string().nullable(),
    onboarding_step: z.string(),
    marketing_consent_at: z.string().nullable(),
    privacy_accepted_at: z.string().nullable(),
    privacy_policy_version: z.string().nullable(),
    subscription: SubscriptionJson,
    invoices_total: num,
    invoices_confirmed: num,
    invoices_draft: num,
    documents_total: num,
    api_keys_active: num,
    ai_connections_active: num,
  })
  .nullable();
export type UserDetail = NonNullable<z.infer<typeof UserDetail>>;

const SubscriptionRow = z.object({
  user_id: z.string(),
  email: z.string().nullable(),
  plan: z.string(),
  status: z.string(),
  current_period_end: z.string().nullable(),
  cancel_at_period_end: z.boolean(),
  has_stripe: z.boolean(),
  updated_at: z.string(),
});
export type SubscriptionRow = z.infer<typeof SubscriptionRow>;

export function fail(what: string): never {
  throw new Error(`No se pudo leer ${what}`);
}

export async function getOverview(admin: AdminContext): Promise<Overview> {
  const { data, error } = await admin.db.rpc("admin_overview");
  if (error) return fail("el resumen");
  return Overview.parse(data);
}

export interface PageOf<T> {
  rows: T[];
  /** Cursor de la última fila de la página si hay más; null si es la última. */
  next: KeyCursor | null;
}

/** Pagina pidiendo una fila de más para saber si hay página siguiente sin contar. */
export function paginate<T>(all: T[], limit: number, cursorOf: (row: T) => KeyCursor): PageOf<T> {
  const more = all.length > limit;
  const rows = more ? all.slice(0, limit) : all;
  return { rows, next: more ? cursorOf(rows[rows.length - 1]) : null };
}

export interface UsersFilter {
  q: string;
  plan: string | null;
  after: KeyCursor | null;
  limit: number;
}

export async function listUsers(admin: AdminContext, f: UsersFilter): Promise<PageOf<UserRow>> {
  const { data, error } = await admin.db.rpc("admin_list_users", {
    p_search: f.q || null,
    p_plan: f.plan,
    p_after_created: f.after?.ts ?? null,
    p_after_id: f.after?.id ?? null,
    p_limit: f.limit + 1,
  });
  if (error) return fail("los usuarios");
  return paginate(z.array(UserRow).parse(data ?? []), f.limit, (r) => ({ ts: r.created_at, id: r.id }));
}

/** Todas las filas de un filtro (para exportar), con tope duro. Devuelve también si se truncó. */
export async function listAllUsers(admin: AdminContext, f: Omit<UsersFilter, "after" | "limit">, max: number): Promise<{ rows: UserRow[]; truncated: boolean }> {
  const rows: UserRow[] = [];
  let after: KeyCursor | null = null;
  for (;;) {
    const page = await listUsers(admin, { ...f, after, limit: 200 });
    rows.push(...page.rows);
    if (!page.next) return { rows, truncated: false };
    if (rows.length >= max) return { rows: rows.slice(0, max), truncated: true };
    after = page.next;
  }
}

export async function getUserDetail(admin: AdminContext, id: string): Promise<UserDetail | null> {
  const { data, error } = await admin.db.rpc("admin_user_detail", { p_id: id });
  if (error) return fail("el usuario");
  return UserDetail.parse(data);
}

export interface SubscriptionsFilter {
  status: SubscriptionStatus | null;
  plan: string | null;
  after: KeyCursor | null;
  limit: number;
}

export async function listSubscriptions(admin: AdminContext, f: SubscriptionsFilter): Promise<PageOf<SubscriptionRow>> {
  const { data, error } = await admin.db.rpc("admin_list_subscriptions", {
    p_status: f.status,
    p_plan: f.plan,
    p_after_updated: f.after?.ts ?? null,
    p_after_id: f.after?.id ?? null,
    p_limit: f.limit + 1,
  });
  if (error) return fail("las suscripciones");
  return paginate(z.array(SubscriptionRow).parse(data ?? []), f.limit, (r) => ({ ts: r.updated_at, id: r.user_id }));
}
