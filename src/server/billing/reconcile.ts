import "server-only";
import { timingSafeEqual } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type Stripe from "stripe";
import { retrieveSubscription, retryPendingEvents, type BillingDeps, type RetryReport } from "./events";
import { expectedState, syncSubscription, type ExpectedState } from "./sync";

/**
 * Conciliación periódica entre Stripe (la fuente de verdad del cobro) y la tabla `subscriptions`. La corrige el webhook casi siempre;
 * esto es la red de seguridad cuando un evento se perdió, llegó roto o no se pudo procesar:
 *   1. Reprocesa los eventos fallidos o atascados (events.ts).
 *   2. Compara cada suscripción local con la de Stripe (plan, estado, fin de periodo, cancelación, periodo de cobro) y busca las
 *      que Stripe tiene vivas y aquí no constan.
 *   3. Con `repair`, las corrige con la misma sincronización del webhook; sin él, solo informa. Queda en
 *      billing_reconciliation_runs / billing_discrepancies para el informe del admin.
 * Lo dispara el cron (POST /api/stripe/reconcile) y el botón de /admin/suscripciones/.
 */
export class ReconcileBusyError extends Error {}

/** Cabecera `Authorization: Bearer <secreto>` del cron: comparación en tiempo constante; sin secreto (24+ caracteres) nadie pasa. */
export function cronAuthorised(header: string | null, secret: string | undefined): boolean {
  if (!secret || secret.length < 24) return false;
  const a = Buffer.from((header ?? "").replace(/^Bearer\s+/i, ""));
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

export type DiscrepancyKind = "state_mismatch" | "missing_local" | "orphan_local";

export interface Discrepancy {
  kind: DiscrepancyKind;
  userId: string;
  customerId: string;
  subscriptionId: string | null;
  /** Solo metadatos de facturación: campos que difieren y sus valores locales y de Stripe. Nunca importes ni datos personales. */
  detail: Record<string, unknown>;
}

export interface LocalRow {
  user_id: string;
  plan: string;
  status: string;
  stripe_customer_id: string;
  stripe_subscription_id: string | null;
  current_period_end: string | null;
  cancel_at_period_end: boolean;
  billing_interval: string | null;
}

const LIVE_STATUSES = new Set(["active", "trialing", "past_due", "incomplete", "unpaid", "paused"]);

/** Campos que difieren entre la fila local y el estado esperado de Stripe. Función pura. */
export function diffState(local: LocalRow, expected: ExpectedState): { field: string; local: unknown; stripe: unknown }[] {
  const out: { field: string; local: unknown; stripe: unknown }[] = [];
  const ts = (v: string | null) => (v ? new Date(v).getTime() : null);
  // Price no reconocido (plan null): no hay plan que comparar; se informa aparte (checkRow) y nunca se repara.
  if (expected.plan !== null && local.plan !== expected.plan) out.push({ field: "plan", local: local.plan, stripe: expected.plan });
  if (local.status !== expected.status) out.push({ field: "status", local: local.status, stripe: expected.status });
  if (local.stripe_subscription_id !== expected.stripe_subscription_id) out.push({ field: "subscription_id", local: local.stripe_subscription_id, stripe: expected.stripe_subscription_id });
  if (ts(local.current_period_end) !== ts(expected.current_period_end)) out.push({ field: "current_period_end", local: local.current_period_end, stripe: expected.current_period_end });
  if (local.cancel_at_period_end !== expected.cancel_at_period_end) out.push({ field: "cancel_at_period_end", local: local.cancel_at_period_end, stripe: expected.cancel_at_period_end });
  // El periodo de cobro se conoce desde la migración 20261201001500: una fila antigua sin él no se considera desajuste.
  if (local.billing_interval !== null && local.billing_interval !== expected.billing_interval) out.push({ field: "billing_interval", local: local.billing_interval, stripe: expected.billing_interval });
  return out;
}

const isMissing = (e: unknown) => (e as { code?: string; statusCode?: number })?.code === "resource_missing" || (e as { statusCode?: number })?.statusCode === 404;

export interface ReconcileOptions {
  trigger: "cron" | "admin";
  repair: boolean;
  adminId?: string;
  /** Tope de suscripciones por ejecución (las menos recientemente comprobadas primero). */
  maxRows?: number;
  retryEvents?: boolean;
}

export interface ReconcileReport {
  runId: string;
  status: "ok" | "discrepancies" | "error";
  checked: number;
  discrepancies: number;
  repaired: number;
  errors: number;
  events: RetryReport | null;
}

const COLUMNS = "user_id,plan,status,stripe_customer_id,stripe_subscription_id,current_period_end,cancel_at_period_end,billing_interval";

/** Comprueba una fila local frente a Stripe. Devuelve el desajuste (si lo hay) y la suscripción de Stripe con la que reparar. */
async function checkRow(deps: BillingDeps, row: LocalRow): Promise<{ found: Discrepancy | null; remote: Stripe.Subscription | null; unrecognized?: boolean }> {
  const { stripe: s } = deps;
  if (row.stripe_subscription_id) {
    let remote: Stripe.Subscription;
    try {
      remote = await retrieveSubscription(s, row.stripe_subscription_id);
    } catch (e) {
      if (!isMissing(e)) throw e;
      return {
        found: { kind: "orphan_local", userId: row.user_id, customerId: row.stripe_customer_id, subscriptionId: row.stripe_subscription_id, detail: { local_plan: row.plan, local_status: row.status } },
        remote: null,
      };
    }
    const expected = expectedState(remote);
    const diff = diffState(row, expected);
    // Suscripción viva con un Price que no reconocemos: se deja el plan como está y se avisa (no se «repara» a nada).
    if (expected.plan === null) {
      const price = remote.items.data[0]?.price;
      diff.push({ field: "unrecognized_price", local: row.plan, stripe: price ? { price: price.id, lookup_key: price.lookup_key ?? null } : null });
      return { found: { kind: "state_mismatch", userId: row.user_id, customerId: row.stripe_customer_id, subscriptionId: remote.id, detail: { fields: diff } }, remote, unrecognized: true };
    }
    if (diff.length === 0) return { found: null, remote };
    return { found: { kind: "state_mismatch", userId: row.user_id, customerId: row.stripe_customer_id, subscriptionId: remote.id, detail: { fields: diff } }, remote };
  }
  // Sin suscripción local: ¿tiene Stripe una viva para este cliente?
  const list = await s.subscriptions.list({ customer: row.stripe_customer_id, status: "all", limit: 5 });
  const live = list.data.find((x) => LIVE_STATUSES.has(x.status));
  if (!live) return { found: null, remote: null };
  const remote = await retrieveSubscription(s, live.id);
  return { found: { kind: "missing_local", userId: row.user_id, customerId: row.stripe_customer_id, subscriptionId: live.id, detail: { stripe_status: live.status, local_plan: row.plan, local_status: row.status } }, remote, unrecognized: expectedState(remote).plan === null };
}

export async function reconcileSubscriptions(deps: BillingDeps, opts: ReconcileOptions): Promise<ReconcileReport> {
  const { db } = deps;
  const now = (deps.now ?? (() => new Date()))();
  const maxRows = Math.min(Math.max(opts.maxRows ?? 300, 1), 1000);

  // Una ejecución abandonada (el proceso murió) no bloquea las siguientes.
  await db.from("billing_reconciliation_runs").update({ status: "error", finished_at: now.toISOString(), error: "abandonada" }).eq("status", "running").lt("started_at", new Date(now.getTime() - 10 * 60_000).toISOString());
  const { data: run, error: runErr } = await db
    .from("billing_reconciliation_runs")
    .insert({ trigger: opts.trigger, repair: opts.repair, admin_id: opts.adminId ?? null, started_at: now.toISOString() })
    .select("id")
    .single();
  if (runErr || !run) {
    if ((runErr as { code?: string } | null)?.code === "23505") throw new ReconcileBusyError("Ya hay una conciliación en curso");
    throw new Error("No se pudo iniciar la conciliación");
  }
  const runId = run.id as string;

  let events: RetryReport | null = null;
  let checked = 0;
  let repaired = 0;
  let errors = 0;
  const found: (Discrepancy & { repaired: boolean })[] = [];
  const checkedCustomers = new Set<string>();
  let fatal: string | null = null;

  try {
    if (opts.retryEvents !== false) events = await retryPendingEvents(deps, { limit: 50 });

    const { data: rows, error } = await db.from("subscriptions").select(COLUMNS).not("stripe_customer_id", "is", null).order("reconciled_at", { ascending: true, nullsFirst: true }).limit(maxRows);
    if (error) throw new Error("No se pudieron leer las suscripciones");

    const queue = [...((rows ?? []) as LocalRow[])];
    const worker = async () => {
      for (let row = queue.shift(); row; row = queue.shift()) {
        try {
          const r = await checkRow(deps, row);
          checked++;
          checkedCustomers.add(row.stripe_customer_id);
          let fixed = false;
          if (r.found && opts.repair && !r.unrecognized) {
            if (r.remote) await syncSubscription(db, r.remote, now);
            else await db.from("subscriptions").update({ plan: "free", status: "canceled", stripe_subscription_id: null, current_period_end: null, cancel_at_period_end: false, billing_interval: null, stripe_schedule_id: null, pending_plan: null, pending_interval: null, pending_change_at: null, reconciled_at: now.toISOString() }).eq("user_id", row.user_id);
            fixed = true;
            repaired++;
          } else if (!r.found) {
            await db.from("subscriptions").update({ reconciled_at: now.toISOString() }).eq("user_id", row.user_id);
          }
          if (r.found) found.push({ ...r.found, repaired: fixed });
        } catch (e) {
          errors++;
          console.error("[reconcile]", row.user_id.slice(0, 8), e instanceof Error ? e.message : e);
        }
      }
    };
    await Promise.all(Array.from({ length: 4 }, worker));
    await persistDiscrepancies(db, runId, found, checkedCustomers, now);
  } catch (e) {
    fatal = e instanceof Error ? e.message.slice(0, 400) : "error";
  }

  const open = found.filter((d) => !d.repaired).length;
  const status: ReconcileReport["status"] = fatal || (errors > 0 && checked === 0) ? "error" : open > 0 ? "discrepancies" : "ok";
  const note = fatal ?? (errors > 0 ? `${errors} suscripciones no se pudieron comprobar` : null);
  await db
    .from("billing_reconciliation_runs")
    .update({
      status,
      finished_at: (deps.now ?? (() => new Date()))().toISOString(),
      checked,
      discrepancies: found.length,
      repaired,
      events_retried: events?.retried ?? 0,
      events_failed: events?.failed ?? 0,
      error: note,
    })
    .eq("id", runId);
  return { runId, status, checked, discrepancies: found.length, repaired, errors, events };
}

/** Guarda el informe sin duplicar: un desajuste que sigue abierto se actualiza; uno que ya no aparece se da por resuelto. */
async function persistDiscrepancies(db: SupabaseClient, runId: string, found: (Discrepancy & { repaired: boolean })[], checkedCustomers: Set<string>, now: Date): Promise<void> {
  const { data: openRows } = await db.from("billing_discrepancies").select("id,stripe_customer_id,kind").eq("status", "open");
  const open = new Map<string, string>();
  for (const r of (openRows ?? []) as { id: string; stripe_customer_id: string | null; kind: string }[]) open.set(`${r.stripe_customer_id}|${r.kind}`, r.id);
  const seen = new Set<string>();
  for (const d of found) {
    const key = `${d.customerId}|${d.kind}`;
    seen.add(key);
    const existing = open.get(key);
    if (existing) {
      await db.from("billing_discrepancies").update(d.repaired ? { run_id: runId, detail: d.detail, status: "repaired", resolved_at: now.toISOString() } : { run_id: runId, detail: d.detail }).eq("id", existing);
    } else {
      await db.from("billing_discrepancies").insert({
        run_id: runId,
        user_id: d.userId,
        stripe_customer_id: d.customerId,
        stripe_subscription_id: d.subscriptionId,
        kind: d.kind,
        detail: d.detail,
        status: d.repaired ? "repaired" : "open",
        resolved_at: d.repaired ? now.toISOString() : null,
      });
    }
  }
  // Abiertos de clientes comprobados hoy que ya no difieren: se resolvieron solos (p. ej. llegó el webhook).
  for (const [key, id] of open) {
    const customer = key.split("|")[0];
    if (!seen.has(key) && checkedCustomers.has(customer)) await db.from("billing_discrepancies").update({ status: "repaired", resolved_at: now.toISOString() }).eq("id", id);
  }
}

export interface RunView {
  id: string;
  trigger: string;
  started_at: string;
  finished_at: string | null;
  status: string;
  checked: number;
  discrepancies: number;
  repaired: number;
  events_retried: number;
  events_failed: number;
  repair: boolean;
  error: string | null;
}

export interface FailedEventView {
  event_id: string;
  type: string;
  status: string;
  attempts: number;
  last_error: string | null;
  received_at: string;
  updated_at: string;
}

export interface DiscrepancyView {
  id: string;
  user_id: string | null;
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
  kind: string;
  detail: Record<string, unknown>;
  status: string;
  detected_at: string;
}

export interface BillingHealth {
  failedEvents: number;
  stuckEvents: number;
  openDiscrepancies: number;
  lastRun: RunView | null;
  events: FailedEventView[];
  discrepancies: DiscrepancyView[];
}

/** Estado de la facturación para el aviso y el informe del admin (solo lectura, service_role). Ante un fallo, sin datos. */
export async function loadBillingHealth(db: SupabaseClient, now: Date = new Date()): Promise<BillingHealth> {
  const stuckBefore = new Date(now.getTime() - 15 * 60_000).toISOString();
  const [failed, stuck, open, last, events, discrepancies] = await Promise.all([
    db.from("stripe_webhook_events").select("event_id", { count: "exact", head: true }).eq("status", "failed"),
    db.from("stripe_webhook_events").select("event_id", { count: "exact", head: true }).in("status", ["received", "processing"]).lt("updated_at", stuckBefore),
    db.from("billing_discrepancies").select("id", { count: "exact", head: true }).eq("status", "open"),
    db.from("billing_reconciliation_runs").select("id,trigger,started_at,finished_at,status,checked,discrepancies,repaired,events_retried,events_failed,repair,error").order("started_at", { ascending: false }).limit(1).maybeSingle(),
    db.from("stripe_webhook_events").select("event_id,type,status,attempts,last_error,received_at,updated_at").neq("status", "processed").order("updated_at", { ascending: false }).limit(25),
    db.from("billing_discrepancies").select("id,user_id,stripe_customer_id,stripe_subscription_id,kind,detail,status,detected_at").eq("status", "open").order("detected_at", { ascending: false }).limit(50),
  ]);
  return {
    failedEvents: failed.count ?? 0,
    stuckEvents: stuck.count ?? 0,
    openDiscrepancies: open.count ?? 0,
    lastRun: (last.data as RunView | null) ?? null,
    events: (events.data as FailedEventView[] | null) ?? [],
    discrepancies: (discrepancies.data as DiscrepancyView[] | null) ?? [],
  };
}
