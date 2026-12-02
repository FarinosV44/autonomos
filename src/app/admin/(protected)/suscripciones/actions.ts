"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { logAdmin } from "@/server/admin/audit";
import { sameOriginRequest } from "@/server/admin/backup";
import { requireAdmin } from "@/server/admin/guard";
import { billingDeps } from "@/server/billing/deps";
import { retryPendingEvents } from "@/server/billing/events";
import { ReconcileBusyError, reconcileSubscriptions } from "@/server/billing/reconcile";

/**
 * Acciones de /admin/suscripciones/ sobre Stripe: reprocesar eventos fallidos y conciliar. Cada una: origen propio, requireAdmin() en el
 * servidor (404 si no es admin), registro en admin_audit_log y solo service_role. Los eventos se releen de Stripe por su id (no se
 * guarda su contenido) y lo que se aplica es idempotente.
 */
async function assertSameOrigin(): Promise<void> {
  const h = await headers();
  if (!sameOriginRequest(h.get("origin"), h.get("x-forwarded-host") ?? h.get("host"))) notFound();
}

function back(query: string): never {
  revalidatePath("/admin/suscripciones/");
  redirect(`/admin/suscripciones/?${query}#conciliacion`);
}

const EVENT_ID = /^evt_[A-Za-z0-9_]{8,100}$/;

/** Reprocesa los eventos pendientes (todos, o uno por id), ignorando la espera y el tope de intentos automáticos. */
export async function retryEventsAction(form: FormData): Promise<void> {
  await assertSameOrigin();
  const admin = await requireAdmin();
  const raw = String(form.get("event_id") ?? "");
  if (raw !== "" && !EVENT_ID.test(raw)) notFound();
  const deps = billingDeps();
  if (!deps) back("r=sin-stripe");
  const report = await retryPendingEvents(deps, { force: true, ...(raw ? { eventId: raw } : {}) });
  await logAdmin(admin, "billing.events_retry", "/admin/suscripciones/", { targetId: raw || undefined, meta: { retried: report.retried, succeeded: report.succeeded, failed: report.failed, expired: report.expired } });
  back(`r=reprocesados&n=${report.retried}&ok=${report.succeeded}&ko=${report.failed + report.expired}`);
}

/** Concilia ahora: eventos pendientes y comparación de cada suscripción con Stripe. Con `repair` desmarcado solo informa. */
export async function reconcileAction(form: FormData): Promise<void> {
  await assertSameOrigin();
  const admin = await requireAdmin();
  const deps = billingDeps();
  if (!deps) back("r=sin-stripe");
  const repair = form.get("repair") === "on";
  try {
    const r = await reconcileSubscriptions(deps, { trigger: "admin", repair, adminId: admin.user.id });
    await logAdmin(admin, "billing.reconcile", "/admin/suscripciones/", { meta: { repair, checked: r.checked, discrepancies: r.discrepancies, repaired: r.repaired, errors: r.errors } });
    back(`r=conciliado&n=${r.checked}&d=${r.discrepancies}&fix=${r.repaired}&err=${r.errors}`);
  } catch (e) {
    if (e instanceof ReconcileBusyError) back("r=en-curso");
    // redirect() lanza una excepción especial: se deja pasar.
    if (e && typeof e === "object" && "digest" in e) throw e;
    console.error("[admin-reconcile]", e instanceof Error ? e.message : e);
    back("r=error");
  }
}
