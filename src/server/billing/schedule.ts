import "server-only";
import type Stripe from "stripe";
import type { PlanId } from "@/content/pricing";

/**
 * Calendarios de suscripción (`subscription_schedule`) que usamos SOLO para programar una bajada de plan a fin de periodo
 * (plan-change.ts). Mientras una suscripción está gobernada por un calendario Stripe rechaza modificarla (cambio de Price,
 * `cancel_at_period_end`...), así que:
 *  - el calendario se libera en cuanto ya no hace falta: al empezar el tramo del plan nuevo (webhook, `releaseExhaustedSchedule`) y, como
 *    red de seguridad, antes de cancelar o reactivar (`releaseScheduleOf`);
 *  - si hay que liberarlo para subir de plan y el cobro falla, la bajada programada se restaura (`savedPendingOf` + plan-change.ts).
 */
export const scheduleIdOf = (ref: string | Stripe.SubscriptionSchedule | null | undefined): string | null => (typeof ref === "string" ? ref : (ref?.id ?? null));

/**
 * Libera el calendario de una suscripción, si lo tiene. La suscripción sigue con el tramo en el que estaba. Devuelve el id liberado y la
 * bajada que programaba (para volver a programarla si la operación que obligó a liberar falla o se deshace).
 */
export async function releaseScheduleOf(s: Stripe, subscriptionId: string, nowSec: number): Promise<{ id: string; saved: SavedPending | null } | null> {
  const sub = await s.subscriptions.retrieve(subscriptionId, { expand: ["schedule"] });
  const id = scheduleIdOf(sub.schedule);
  if (!id) return null;
  const schedule = typeof sub.schedule === "string" || !sub.schedule ? await s.subscriptionSchedules.retrieve(id) : sub.schedule;
  const saved = savedPendingOf(schedule, nowSec);
  await s.subscriptionSchedules.release(id);
  return { id, saved };
}

/**
 * La bajada programada que se retira al CANCELAR se guarda en la metadata de la suscripción (en la misma llamada que la cancela) para
 * volver a programarla si el cliente reactiva. Solo la escribimos nosotros. Un valor vacío borra la clave en Stripe.
 */
export function pendingToMetadata(saved: SavedPending | null): Record<string, string> {
  return { app_pending_plan: saved?.plan ?? "", app_pending_interval: saved?.interval ?? "", app_pending_price: saved?.priceId ?? "" };
}

export function pendingFromMetadata(meta: Record<string, string> | null | undefined): SavedPending | null {
  const plan = meta?.app_pending_plan;
  const interval = meta?.app_pending_interval;
  const priceId = meta?.app_pending_price;
  if ((plan !== "digital" && plan !== "pro" && plan !== "profesional") || (interval !== "month" && interval !== "year") || !priceId?.startsWith("price_")) return null;
  return { plan, interval, priceId, taxRates: [] };
}

/** Bajada programada de un calendario nuestro: lo necesario para volver a crearla. */
export interface SavedPending {
  priceId: string;
  plan: PlanId;
  interval: "month" | "year";
  taxRates: string[];
}

/** El tramo futuro con nuestra marca de un calendario (para restaurarlo si hay que liberarlo y la operación falla). Función pura. */
export function savedPendingOf(schedule: Pick<Stripe.SubscriptionSchedule, "phases">, nowSec: number): SavedPending | null {
  const next = (schedule.phases ?? []).find((p) => p.start_date > nowSec);
  const plan = next?.metadata?.app_plan as PlanId | undefined;
  const interval = next?.metadata?.app_interval;
  const item = next?.items?.[0];
  if (!next || !item || !plan || (interval !== "month" && interval !== "year")) return null;
  const priceId = typeof item.price === "string" ? item.price : item.price?.id;
  if (!priceId) return null;
  const taxRates = (item.tax_rates ?? []).map((t) => (typeof t === "string" ? t : t.id));
  return { priceId, plan, interval, taxRates };
}

/**
 * ¿Ya solo queda el tramo del plan nuevo (el cambio se aplicó) y el calendario sigue atando la suscripción? Lo está cuando es uno de
 * los nuestros (el tramo vigente lleva `app_plan`), está activo y no tiene tramos futuros. Función pura.
 */
export function isExhaustedOwnSchedule(schedule: Stripe.SubscriptionSchedule, nowSec: number): boolean {
  if (schedule.status !== "active") return false;
  const phases = schedule.phases ?? [];
  if (phases.some((p) => p.start_date > nowSec)) return false;
  const current = phases.find((p) => p.start_date <= nowSec && nowSec < p.end_date);
  return Boolean(current?.metadata?.app_plan);
}

/** Libera el calendario si ya no hace falta (ver `isExhaustedOwnSchedule`). `sub.schedule` debe venir expandido. true = se liberó. */
export async function releaseExhaustedSchedule(s: Stripe, sub: Stripe.Subscription, nowSec: number): Promise<boolean> {
  const sch = sub.schedule;
  if (!sch || typeof sch === "string" || !isExhaustedOwnSchedule(sch, nowSec)) return false;
  await s.subscriptionSchedules.release(sch.id);
  return true;
}
