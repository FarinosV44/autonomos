import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type Stripe from "stripe";
import { IVA_PERCENT, priceBreakdown, type Plan, type PlanId } from "@/content/pricing";
import { madridIso, madridMonthStartIso } from "@/lib/madrid-date";
import { createServiceClient } from "@/lib/supabase/server";
import { assistantConfigured } from "@/server/assistant/config";
import { storageUsedBytes } from "./limits";
import type { UserEntitlements } from "./entitlements";
import { reprogramDowngrade } from "./plan-change";
import { pendingFromMetadata, pendingToMetadata, releaseScheduleOf, type SavedPending } from "./schedule";
import { stripe } from "./stripe";
import { auditBillingEvent, syncSubscription } from "./sync";

/**
 * «Plan y suscripción» (/app/plan/): lectura de la suscripción del usuario, próximo cobro, medidores de uso y las dos
 * operaciones que hacemos nosotros contra Stripe (cancelar al final del periodo y reactivar). Cambiar de plan, método de pago y
 * facturas pasan por el Portal de Stripe (checkout.ts); el cambio de plan lo hace plan-change.ts (con el importe con IVA delante).
 */
export interface SubscriptionRow {
  plan: PlanId;
  status: string;
  current_period_end: string | null;
  cancel_at_period_end: boolean;
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
  /** Cambio programado (bajada a fin de periodo): plan y periodo al que pasa y cuándo. */
  pending_plan?: PlanId | null;
  pending_interval?: "month" | "year" | null;
  pending_change_at?: string | null;
}

export async function loadSubscriptionRow(supabase: SupabaseClient, userId: string): Promise<SubscriptionRow | null> {
  const { data } = await supabase
    .from("subscriptions")
    .select("plan,status,current_period_end,cancel_at_period_end,stripe_customer_id,stripe_subscription_id,pending_plan,pending_interval,pending_change_at")
    .eq("user_id", userId)
    .maybeSingle<SubscriptionRow>();
  return data ?? null;
}

export interface NextCharge {
  /** Fecha ISO del próximo cobro (fin del periodo). */
  at: string | null;
  base: number;
  tax: number;
  total: number;
  /** Porcentaje de IVA aplicado si es una línea de IVA; null si no se conoce. */
  taxPercent: number | null;
  /** true = calculado por nosotros con el precio del plan, no confirmado por Stripe. */
  estimated: boolean;
  interval: "month" | "year" | null;
}

export interface StripePriceInfo {
  /** Céntimos, sin IVA (los Price de Stripe son con tax_behavior exclusive). */
  unitAmount: number;
  interval: "month" | "year" | null;
}

/** Precio y periodo REALES de la suscripción en Stripe. Sin Stripe o ante un fallo, null (no se inventa nada). */
export async function loadStripePrice(row: SubscriptionRow | null): Promise<StripePriceInfo | null> {
  const s = stripe();
  if (!s || !row?.stripe_subscription_id) return null;
  try {
    const price = (await s.subscriptions.retrieve(row.stripe_subscription_id)).items.data[0]?.price;
    if (!price || typeof price.unit_amount !== "number") return null;
    const interval = price.recurring?.interval;
    return { unitAmount: price.unit_amount, interval: interval === "month" ? "month" : interval === "year" ? "year" : null };
  } catch (e) {
    console.error("[stripe-price]", e instanceof Error ? e.message : e);
    return null;
  }
}

/**
 * Próximo cobro: la vista previa de la factura de Stripe (base, IVA y total reales). Si la vista previa falla, una estimación con el
 * PRECIO Y EL PERIODO de la suscripción en Stripe (nunca el del plan mensual), marcada como tal. Sin el precio de Stripe no se
 * estima nada. Sin suscripción viva, tampoco hay próximo cobro.
 */
export async function loadNextCharge(row: SubscriptionRow | null, price: StripePriceInfo | null): Promise<NextCharge | null> {
  if (!row || row.cancel_at_period_end || !(row.status === "active" || row.status === "trialing") || !price || price.unitAmount === 0) return null;
  const s = stripe();
  if (s && row.stripe_customer_id && row.stripe_subscription_id) {
    try {
      const preview = await s.invoices.createPreview({ customer: row.stripe_customer_id, subscription: row.stripe_subscription_id });
      const total = preview.total / 100;
      const base = (preview.total_excluding_tax ?? preview.total) / 100;
      return {
        at: row.current_period_end,
        base,
        tax: Math.round((total - base) * 100) / 100,
        total,
        taxPercent: base > 0 && total > base ? Math.round(((total - base) / base) * 1000) / 10 : null,
        estimated: false,
        interval: price.interval,
      };
    } catch (e) {
      console.error("[next-charge]", e instanceof Error ? e.message : e);
    }
  }
  const b = priceBreakdown(price.unitAmount / 100);
  return { at: row.current_period_end, base: b.net, tax: b.vat, total: b.total, taxPercent: IVA_PERCENT, estimated: true, interval: price.interval };
}

export type MeterId = "assistant" | "storage" | "operations" | "simulations";
export interface UsageMeter {
  id: MeterId;
  label: string;
  used: number;
  /** null = sin límite. */
  limit: number | null;
  unit: string;
  /** Texto formateado de lo usado y del límite. */
  detail: string;
}

const nf = new Intl.NumberFormat("es-ES");
const mb = (bytes: number) => Math.round((bytes / (1024 * 1024)) * 10) / 10;

/**
 * Medidores con contadores REALES: mensajes del asistente (usage_counters), almacenamiento (suma de documents), operaciones
 * manuales del mes y simulaciones guardadas. Los escaneos con IA no tienen medidor: la función no existe todavía.
 */
export async function loadUsage(supabase: SupabaseClient, userId: string, ent: UserEntitlements): Promise<UsageMeter[]> {
  const period = madridIso().slice(0, 7);
  const monthStart = madridMonthStartIso();
  const [assistantRes, storageBytes, opsRes, simsRes] = await Promise.all([
    assistantConfigured()
      ? supabase.from("usage_counters").select("value").eq("user_id", userId).eq("period", period).eq("metric", "assistant_messages").maybeSingle<{ value: number }>()
      : Promise.resolve(null),
    storageUsedBytes(supabase, userId),
    supabase.from("invoices").select("id", { count: "exact", head: true }).eq("owner_id", userId).gte("created_at", monthStart),
    supabase.from("simulations").select("id", { count: "exact", head: true }).eq("owner_id", userId),
  ]);
  const meters: UsageMeter[] = [];
  if (assistantRes) {
    const used = Number(assistantRes.data?.value ?? 0);
    const limit = ent.limits.assistantMessagesPerMonth;
    meters.push({ id: "assistant", label: "Consultas al asistente este mes", used, limit, unit: "mensajes", detail: `${nf.format(used)} de ${nf.format(limit)}` });
  }
  if (storageBytes !== null) {
    const used = mb(storageBytes);
    const limit = ent.limits.storageMb;
    meters.push({ id: "storage", label: "Almacenamiento", used, limit, unit: "MB", detail: `${nf.format(used)} MB de ${limit >= 1024 ? `${nf.format(limit / 1024)} GB` : `${nf.format(limit)} MB`}` });
  }
  if (opsRes.count !== null && !opsRes.error) {
    const used = opsRes.count;
    const limit = ent.limits.manualOperationsPerMonth;
    meters.push({ id: "operations", label: "Operaciones este mes", used, limit, unit: "operaciones", detail: limit === null ? `${nf.format(used)} (sin límite)` : `${nf.format(used)} de ${nf.format(limit)}` });
  }
  if (simsRes.count !== null && !simsRes.error) {
    const used = simsRes.count;
    const limit = ent.limits.savedSimulations;
    meters.push({ id: "simulations", label: "Simulaciones guardadas", used, limit, unit: "simulaciones", detail: limit === null ? `${nf.format(used)} (sin límite)` : `${nf.format(used)} de ${nf.format(limit)}` });
  }
  return meters;
}

export const CANCEL_REASONS = ["too_expensive", "low_volume", "missing_feature", "other_solution", "temporary", "technical", "other"] as const;
export type CancelReason = (typeof CANCEL_REASONS)[number];

export const CANCEL_REASON_LABEL: Record<CancelReason, string> = {
  too_expensive: "Es demasiado caro",
  low_volume: "Facturo poco y no lo aprovecho",
  missing_feature: "Me falta una función",
  other_solution: "Voy a usar otra solución",
  temporary: "Es una pausa: volveré",
  technical: "He tenido un problema técnico",
  other: "Otro motivo",
};

const STRIPE_FEEDBACK: Record<CancelReason, "too_expensive" | "unused" | "missing_features" | "switched_service" | "low_quality" | "other"> = {
  too_expensive: "too_expensive",
  low_volume: "unused",
  missing_feature: "missing_features",
  other_solution: "switched_service",
  temporary: "unused",
  technical: "low_quality",
  other: "other",
};

async function ownSubscriptionId(userId: string): Promise<string> {
  const db = createServiceClient();
  if (!db) throw new Error("Pagos no configurados");
  const { data } = await db.from("subscriptions").select("stripe_subscription_id").eq("user_id", userId).maybeSingle();
  if (!data?.stripe_subscription_id) throw new Error("Sin suscripción");
  return data.stripe_subscription_id as string;
}

export interface CancelResult {
  /** Había una bajada programada y se ha retirado (se vuelve a programar si reactiva). */
  droppedPending: boolean;
}

export interface ReactivateResult {
  /** restored: la bajada programada que tenía se ha vuelto a programar. lost: no se ha podido (sigue en su plan actual). null: no tenía. */
  pending: "restored" | "lost" | null;
}

const nowSec = () => Math.floor(Date.now() / 1000);

/**
 * Cancela AL FINAL del periodo pagado (nunca de golpe) y deja el motivo en Stripe y en el registro de auditoría (sin el texto libre).
 * Con una bajada programada, el calendario se libera antes (Stripe no deja cancelar una suscripción gobernada por un calendario); la bajada
 * se guarda en la metadata de la suscripción, en la misma llamada que cancela, para volver a programarla si reactiva, y si la cancelación
 * falla se vuelve a programar al momento.
 */
export async function cancelAtPeriodEnd(userId: string, reason: CancelReason, comment: string | null): Promise<CancelResult> {
  const s = stripe();
  const db = createServiceClient();
  if (!s || !db) throw new Error("Pagos no configurados");
  const id = await ownSubscriptionId(userId);
  const released = await releaseScheduleOf(s, id, nowSec());
  let updated: Stripe.Subscription;
  try {
    updated = await s.subscriptions.update(id, {
      cancel_at_period_end: true,
      cancellation_details: { feedback: STRIPE_FEEDBACK[reason], ...(comment ? { comment: comment.slice(0, 500) } : {}) },
      ...(released?.saved ? { metadata: pendingToMetadata(released.saved) } : {}),
    });
  } catch (e) {
    if (released?.saved) await restoreAfterFailedCancel(s, id, released.saved, released.id);
    throw e;
  }
  await syncSubscription(db, updated as Stripe.Subscription);
  await auditBillingEvent(db, "subscription.cancel_requested", userId, { reason, comment_chars: comment?.length ?? 0, pending_dropped: Boolean(released?.saved) });
  return { droppedPending: Boolean(released?.saved) };
}

async function restoreAfterFailedCancel(s: Stripe, id: string, saved: SavedPending, releasedId: string): Promise<void> {
  try {
    const fresh = await s.subscriptions.retrieve(id, { expand: ["schedule"] });
    if (fresh.schedule || fresh.cancel_at_period_end || fresh.cancel_at) return; // la cancelación llegó a hacerse, o ya hay otro calendario
    await reprogramDowngrade(s, fresh, saved, `cancel-restore-${releasedId}`);
  } catch (err) {
    console.error("[cancel:restore]", err instanceof Error ? err.message : err);
  }
}

/** Deshace la cancelación programada mientras el periodo pagado siga vigente y vuelve a programar la bajada que se retiró al cancelar. */
export async function reactivate(userId: string): Promise<ReactivateResult> {
  const s = stripe();
  const db = createServiceClient();
  if (!s || !db) throw new Error("Pagos no configurados");
  const id = await ownSubscriptionId(userId);
  const current = await s.subscriptions.retrieve(id);
  const saved = pendingFromMetadata(current.metadata);
  await releaseScheduleOf(s, id, nowSec());
  let updated = await s.subscriptions.update(id, { cancel_at_period_end: false, ...(saved ? { metadata: pendingToMetadata(null) } : {}) });
  let pending: ReactivateResult["pending"] = null;
  if (saved) {
    try {
      await reprogramDowngrade(s, updated, saved, `reactivate-${id}-${nowSec()}`);
      pending = "restored";
    } catch (e) {
      console.error("[reactivate:restore]", e instanceof Error ? e.message : e);
      pending = "lost";
    }
    updated = await s.subscriptions.retrieve(id, { expand: ["schedule"] });
  }
  await syncSubscription(db, updated as Stripe.Subscription);
  await auditBillingEvent(db, "subscription.reactivated", userId, { pending });
  return { pending };
}
