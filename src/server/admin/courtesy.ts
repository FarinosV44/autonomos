import "server-only";
import { z } from "zod";
import { loadAddonPacks, type AddonPack } from "@/server/billing/addons";
import { parseLimits } from "@/server/billing/entitlements";
import { getUserDetail } from "./data";
import type { AdminContext } from "./guard";
import { isUuid } from "./query";
import { planGrant, planRevoke, parseReason, snapshot, type CourtesyError, type GrantRaw, type OverrideRecord, type RevokeRaw } from "./courtesy-form";
import { setOverride } from "./plans";

/**
 * Cortesías por usuario (escritura). Se llama SIEMPRE con el AdminContext que da `requireAdmin()` (sesión de admin activo con segundo
 * factor): sin él no hay `db` de service_role. Nada de aquí toca Stripe: ni cobra, ni crea ni cambia suscripciones; solo escribe
 * `user_plan_overrides` (por la función SQL `admin_set_user_override`, que audita en la misma transacción) y, para regalar un paquete, la
 * función `grant_addon_purchase` con una referencia `courtesy_<uuid>` en lugar de una sesión de Stripe.
 *
 * Cada cambio deja además una fila `user.courtesy_*` en `admin_audit_log` con el antes, el después, el plan, la fecha y el motivo.
 */
const OverrideSchema = z.object({
  user_id: z.string(),
  plan_override: z.string().nullable(),
  limits: z.record(z.string(), z.unknown()).nullable(),
  founder: z.boolean(),
  locked_monthly_cents: z.number().nullable(),
  locked_yearly_cents: z.number().nullable(),
  note: z.string().nullable(),
  expires_at: z.string().nullable(),
  updated_at: z.string(),
  updated_by: z.string().nullable(),
});

const COLUMNS = "user_id,plan_override,limits,founder,locked_monthly_cents,locked_yearly_cents,note,expires_at,updated_at,updated_by";

/** Fila de excepción de un usuario (con la nota y quién la editó: solo para el admin; el titular no las lee). */
export async function readOverride(admin: AdminContext, userId: string): Promise<OverrideRecord | null> {
  const { data, error } = await admin.db.from("user_plan_overrides").select(COLUMNS).eq("user_id", userId).maybeSingle();
  if (error) throw new Error("No se pudo leer la excepción del usuario");
  if (!data) return null;
  const r = OverrideSchema.parse(data);
  return { ...r, limits: r.limits ?? {} };
}

/** Excepciones de varios usuarios (para la lista), sin la nota. */
export async function readOverridesFor(admin: AdminContext, userIds: readonly string[]): Promise<Map<string, Pick<OverrideRecord, "plan_override" | "expires_at">>> {
  const out = new Map<string, Pick<OverrideRecord, "plan_override" | "expires_at">>();
  const ids = userIds.filter(isUuid);
  if (ids.length === 0) return out;
  const { data, error } = await admin.db.from("user_plan_overrides").select("user_id,plan_override,expires_at").in("user_id", ids);
  if (error) throw new Error("No se pudieron leer las excepciones");
  for (const r of z.array(z.object({ user_id: z.string(), plan_override: z.string().nullable(), expires_at: z.string().nullable() })).parse(data ?? [])) out.set(r.user_id, r);
  return out;
}

/** Correo de quien dio la cortesía (el admin que editó la fila por última vez), o null. */
export async function adminEmailOf(admin: AdminContext, adminId: string | null): Promise<string | null> {
  if (!adminId || !isUuid(adminId)) return null;
  try {
    const { data } = await admin.db.auth.admin.getUserById(adminId);
    return data.user?.email ?? null;
  } catch {
    return null;
  }
}

/** Fila de auditoría con detalle (antes/después/motivo). Devuelve false si no se pudo escribir. */
async function auditDetail(admin: AdminContext, action: string, userId: string, meta: Record<string, unknown>): Promise<boolean> {
  const { error } = await admin.db.from("admin_audit_log").insert({
    admin_id: admin.user.id,
    admin_email: admin.user.email?.slice(0, 320) ?? null,
    action,
    path: `/admin/usuarios/${userId}/`,
    target_id: userId,
    meta,
  });
  return !error;
}

export type CourtesyResult =
  | { ok: true; expiresAt: string | null; extended: boolean; auditDetail: boolean }
  | { ok: false; error: CourtesyError | "usuario" | "error" };

async function userEmail(admin: AdminContext, userId: string): Promise<string | null> {
  const u = await getUserDetail(admin, userId);
  return u?.email ?? null;
}

/** Concede o amplía una cortesía. Conserva los límites, el fundador y los precios fijados de la excepción. */
export async function grantCourtesy(admin: AdminContext, userId: string, raw: GrantRaw, now: Date = new Date()): Promise<CourtesyResult> {
  if (!isUuid(userId)) return { ok: false, error: "id" };
  const before = await readOverride(admin, userId);
  const p = planGrant(raw, before, now);
  if (!p.ok) return p;
  const email = await userEmail(admin, userId);
  if (!email) return { ok: false, error: "usuario" };
  const res = await setOverride(admin, {
    email,
    planOverride: p.plan,
    limits: parseLimits(before?.limits),
    founder: before?.founder ?? false,
    lockedMonthlyCents: before?.locked_monthly_cents ?? null,
    lockedYearlyCents: before?.locked_yearly_cents ?? null,
    note: p.reason,
    expiresAt: p.expiresAt,
  });
  if (!res.ok) return { ok: false, error: res.notFound ? "usuario" : "error" };
  const logged = await auditDetail(admin, "user.courtesy_grant", userId, {
    before: snapshot(before),
    after: { plan: p.plan, expires: p.expiresAt },
    extended: p.extended,
    reason: p.reason,
    stripe_touched: false,
  });
  return { ok: true, expiresAt: p.expiresAt, extended: p.extended, auditDetail: logged };
}

/** Retira la cortesía (plan_override a null) y conserva el resto de la excepción. */
export async function revokeCourtesy(admin: AdminContext, userId: string, raw: RevokeRaw, now: Date = new Date()): Promise<CourtesyResult> {
  if (!isUuid(userId)) return { ok: false, error: "id" };
  const before = await readOverride(admin, userId);
  const p = planRevoke(raw, before, now);
  if (!p.ok) return p;
  const email = await userEmail(admin, userId);
  if (!email || !before) return { ok: false, error: "usuario" };
  const res = await setOverride(admin, {
    email,
    planOverride: null,
    limits: parseLimits(before.limits),
    founder: before.founder,
    lockedMonthlyCents: before.locked_monthly_cents,
    lockedYearlyCents: before.locked_yearly_cents,
    note: p.note,
    expiresAt: p.expiresAt,
  });
  if (!res.ok) return { ok: false, error: res.notFound ? "usuario" : "error" };
  const logged = await auditDetail(admin, "user.courtesy_revoke", userId, {
    before: snapshot(before),
    after: { plan: null, expires: p.expiresAt, founder: before.founder },
    reason: p.reason,
    stripe_touched: false,
  });
  return { ok: true, expiresAt: p.expiresAt, extended: false, auditDetail: logged };
}

export interface GiftRaw {
  packId: string;
  reason: string;
  confirm: boolean;
  /** Referencia de idempotencia (uuid) que genera el formulario: reenviarlo dos veces no regala dos paquetes. */
  ref: string;
}

export type GiftResult = { ok: true; duplicate: boolean; pack: AddonPack } | { ok: false; error: "pack" | "motivo" | "confirmar" | "id" | "usuario" | "error" };

/** Prefijo de la «sesión» de los paquetes regalados: nunca es un id de Checkout de Stripe (`cs_…`). */
export const COURTESY_SESSION_PREFIX = "courtesy_";
export const isCourtesyPurchase = (session: string | null | undefined): boolean => Boolean(session && session.startsWith(COURTESY_SESSION_PREFIX));

/**
 * Regala un paquete de operaciones: sin Stripe, con motivo y marcado como cortesía. Primero se escribe la auditoría (si no se puede, no se regala
 * nada) y después se concede con `grant_addon_purchase`, que es idempotente por la referencia.
 */
export async function giftPack(admin: AdminContext, userId: string, raw: GiftRaw): Promise<GiftResult> {
  if (!isUuid(userId) || !isUuid(raw.ref)) return { ok: false, error: "id" };
  const reason = parseReason(raw.reason);
  if (!reason.ok) return { ok: false, error: "motivo" };
  if (!raw.confirm) return { ok: false, error: "confirmar" };
  const pack = (await loadAddonPacks(admin.db)).find((p) => p.id === raw.packId);
  if (!pack) return { ok: false, error: "pack" };
  if (!(await userEmail(admin, userId))) return { ok: false, error: "usuario" };
  const session = `${COURTESY_SESSION_PREFIX}${raw.ref.toLowerCase()}`;
  const meta = { pack: pack.id, quantity: pack.quantity, validity_days: pack.validityDays, ref: session, reason: reason.reason, stripe_touched: false };
  if (!(await auditDetail(admin, "user.courtesy_pack_gift", userId, meta))) return { ok: false, error: "error" };
  const { data, error } = await admin.db.rpc("grant_addon_purchase", { p_user: userId, p_pack: pack.id, p_session: session, p_payment_intent: null });
  if (error) {
    await auditDetail(admin, "user.courtesy_pack_failed", userId, { pack: pack.id, ref: session });
    return { ok: false, error: "error" };
  }
  return { ok: true, duplicate: data === null, pack };
}

export interface UserPurchase {
  id: string;
  pack_id: string;
  quantity: number;
  remaining: number;
  purchased_at: string;
  expires_at: string | null;
  status: string;
  courtesy: boolean;
}

/** Paquetes de un usuario, con la marca de cortesía. */
export async function listUserPurchases(admin: AdminContext, userId: string): Promise<UserPurchase[]> {
  const { data, error } = await admin.db
    .from("addon_purchases")
    .select("id,pack_id,quantity,remaining,purchased_at,expires_at,status,stripe_checkout_session_id")
    .eq("user_id", userId)
    .order("purchased_at", { ascending: false })
    .limit(20);
  if (error) throw new Error("No se pudieron leer los paquetes del usuario");
  const Row = z.object({ id: z.string(), pack_id: z.string(), quantity: z.number(), remaining: z.number(), purchased_at: z.string(), expires_at: z.string().nullable(), status: z.string(), stripe_checkout_session_id: z.string().nullable() });
  return z.array(Row).parse(data ?? []).map(({ stripe_checkout_session_id, ...r }) => ({ ...r, courtesy: isCourtesyPurchase(stripe_checkout_session_id) }));
}
