import "server-only";
import { z } from "zod";
import { PartialLimitsSchema, parseLimits, type PartialLimits } from "@/server/billing/entitlements";
import type { AdminContext } from "./guard";

/**
 * Planes y excepciones para el backoffice. Cada operación llama a una función SQL que solo puede ejecutar service_role
 * (migración 20261201001200) y que escribe la fila de admin_audit_log en la misma transacción. Reciben el AdminContext:
 * no se pueden usar sin haber superado requireAdmin().
 */
const PlanConfigRow = z.object({
  plan_id: z.string(),
  monthly_cents: z.number().nullable(),
  yearly_cents: z.number().nullable(),
  limits: z.unknown(),
  updated_at: z.string(),
  founder_monthly_cents: z.number().nullish(),
  founder_yearly_cents: z.number().nullish(),
  founder_until: z.string().nullish(),
});
export interface PlanConfigView {
  plan_id: string;
  monthly_cents: number | null;
  yearly_cents: number | null;
  limits: PartialLimits;
  updated_at: string;
  founder_monthly_cents: number | null;
  founder_yearly_cents: number | null;
  founder_until: string | null;
}

const OverrideRow = z.object({
  user_id: z.string(),
  email: z.string().nullable(),
  plan_override: z.string().nullable(),
  limits: z.unknown(),
  founder: z.boolean(),
  locked_monthly_cents: z.number().nullable(),
  locked_yearly_cents: z.number().nullable(),
  note: z.string().nullable(),
  expires_at: z.string().nullable(),
  updated_at: z.string(),
});
export interface OverrideView {
  user_id: string;
  email: string | null;
  plan_override: string | null;
  limits: PartialLimits;
  founder: boolean;
  locked_monthly_cents: number | null;
  locked_yearly_cents: number | null;
  note: string | null;
  expires_at: string | null;
  updated_at: string;
}

export async function listPlanConfig(admin: AdminContext): Promise<PlanConfigView[]> {
  const { data, error } = await admin.db.rpc("admin_list_plan_config");
  if (error) throw new Error("No se pudo leer la configuración de planes");
  return z.array(PlanConfigRow).parse(data ?? []).map((r) => ({ ...r, limits: parseLimits(r.limits), founder_monthly_cents: r.founder_monthly_cents ?? null, founder_yearly_cents: r.founder_yearly_cents ?? null, founder_until: r.founder_until ?? null }));
}

export async function setPlanConfig(admin: AdminContext, input: { plan: string; monthlyCents: number | null; yearlyCents: number | null; limits: PartialLimits }): Promise<{ ok: boolean }> {
  const limits = PartialLimitsSchema.safeParse(input.limits);
  if (!limits.success) return { ok: false };
  const { error } = await admin.db.rpc("admin_set_plan_config", {
    p_admin: admin.user.id,
    p_admin_email: admin.user.email,
    p_plan: input.plan,
    p_monthly_cents: input.monthlyCents,
    p_yearly_cents: input.yearlyCents,
    p_limits: limits.data,
  });
  return { ok: !error };
}

export async function resetPlanConfig(admin: AdminContext, plan: string): Promise<{ ok: boolean }> {
  const { error } = await admin.db.rpc("admin_reset_plan_config", { p_admin: admin.user.id, p_admin_email: admin.user.email, p_plan: plan });
  return { ok: !error };
}

export async function getEnforcement(admin: AdminContext): Promise<boolean> {
  const { data, error } = await admin.db.rpc("admin_get_billing_enforcement");
  if (error) throw new Error("No se pudo leer el interruptor de límites");
  return data === true;
}

export async function setEnforcement(admin: AdminContext, enabled: boolean): Promise<{ ok: boolean }> {
  const { error } = await admin.db.rpc("admin_set_billing_enforcement", { p_admin: admin.user.id, p_admin_email: admin.user.email, p_enabled: enabled });
  return { ok: !error };
}

export async function listOverrides(admin: AdminContext): Promise<OverrideView[]> {
  const { data, error } = await admin.db.rpc("admin_list_user_overrides", { p_limit: 200 });
  if (error) throw new Error("No se pudieron leer las excepciones");
  return z.array(OverrideRow).parse(data ?? []).map((r) => ({ ...r, limits: parseLimits(r.limits) }));
}

export interface OverrideInput {
  email: string;
  planOverride: string | null;
  limits: PartialLimits;
  founder: boolean;
  lockedMonthlyCents: number | null;
  lockedYearlyCents: number | null;
  note: string | null;
  expiresAt: string | null;
}

export async function setOverride(admin: AdminContext, input: OverrideInput): Promise<{ ok: boolean; notFound?: boolean }> {
  const limits = PartialLimitsSchema.safeParse(input.limits);
  if (!limits.success) return { ok: false };
  const { error } = await admin.db.rpc("admin_set_user_override", {
    p_admin: admin.user.id,
    p_admin_email: admin.user.email,
    p_user_email: input.email,
    p_plan_override: input.planOverride,
    p_limits: limits.data,
    p_founder: input.founder,
    p_locked_monthly: input.lockedMonthlyCents,
    p_locked_yearly: input.lockedYearlyCents,
    p_note: input.note,
    p_expires: input.expiresAt,
  });
  if (error) return { ok: false, notFound: /usuario no encontrado/.test(error.message) };
  return { ok: true };
}

export async function deleteOverride(admin: AdminContext, userId: string): Promise<{ ok: boolean }> {
  const { error } = await admin.db.rpc("admin_delete_user_override", { p_admin: admin.user.id, p_admin_email: admin.user.email, p_user: userId });
  return { ok: !error };
}

/** Precio de fundador y fecha límite de la oferta de un plan (no toca el precio ni los límites). Cualquier precio vacío = sin oferta en ese periodo. */
export async function setPlanFounder(admin: AdminContext, input: { plan: string; monthlyCents: number | null; yearlyCents: number | null; until: string | null }): Promise<{ ok: boolean }> {
  const { error } = await admin.db.rpc("admin_set_plan_founder", {
    p_admin: admin.user.id,
    p_admin_email: admin.user.email,
    p_plan: input.plan,
    p_monthly_cents: input.monthlyCents,
    p_yearly_cents: input.yearlyCents,
    p_until: input.until,
  });
  return { ok: !error };
}

const PackRow = z.object({
  id: z.string(),
  label: z.string(),
  metric: z.string(),
  quantity: z.number(),
  price_cents: z.number(),
  validity_days: z.number().nullable(),
  active: z.boolean(),
  updated_at: z.string(),
});
export type AddonPackView = z.infer<typeof PackRow>;

export async function listAddonPackRows(admin: AdminContext): Promise<AddonPackView[]> {
  const { data, error } = await admin.db.rpc("admin_list_addon_packs");
  if (error) throw new Error("No se pudieron leer los paquetes");
  return z.array(PackRow).parse(data ?? []);
}

export interface AddonPackInput {
  id: string;
  label: string;
  quantity: number;
  priceCents: number;
  validityDays: number | null;
  active: boolean;
}

export async function setAddonPack(admin: AdminContext, input: AddonPackInput): Promise<{ ok: boolean }> {
  const { error } = await admin.db.rpc("admin_set_addon_pack", {
    p_admin: admin.user.id,
    p_admin_email: admin.user.email,
    p_id: input.id,
    p_label: input.label,
    p_quantity: input.quantity,
    p_price_cents: input.priceCents,
    p_validity_days: input.validityDays,
    p_active: input.active,
  });
  return { ok: !error };
}

const PurchaseRow = z.object({
  id: z.string(),
  user_id: z.string(),
  email: z.string().nullable(),
  pack_id: z.string(),
  quantity: z.number(),
  remaining: z.number(),
  purchased_at: z.string(),
  expires_at: z.string().nullable(),
  status: z.string(),
});
export type AddonPurchaseView = z.infer<typeof PurchaseRow>;

export async function listAddonPurchases(admin: AdminContext): Promise<AddonPurchaseView[]> {
  const { data, error } = await admin.db.rpc("admin_list_addon_purchases", { p_limit: 100 });
  if (error) throw new Error("No se pudieron leer las compras de paquetes");
  return z.array(PurchaseRow).parse(data ?? []);
}
