import { createServiceClient } from "@/lib/supabase/server";
import { cronAuthorised, ReconcileBusyError, reconcileSubscriptions } from "@/server/billing/reconcile";
import { stripe } from "@/server/billing/stripe";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Conciliación periódica con Stripe (cron externo, p. ej. cada hora): reprocesa los eventos fallidos, compara las suscripciones con
 * Stripe y corrige lo que difiere. Autenticada con `Authorization: Bearer <BILLING_CRON_SECRET>` (comparación en tiempo constante);
 * sin el secreto configurado (24 caracteres o más) la ruta responde 401 a todos. Sin cuerpo: no hay nada que el llamante pueda inyectar.
 * Con `?repair=0` solo informa (sin corregir).
 */
export async function POST(req: Request) {
  if (!cronAuthorised(req.headers.get("authorization"), process.env.BILLING_CRON_SECRET)) return Response.json({ error: "No autorizado" }, { status: 401 });
  const s = stripe();
  const db = createServiceClient();
  if (!s || !db) return Response.json({ error: "Pagos no configurados" }, { status: 503 });
  const repair = new URL(req.url).searchParams.get("repair") !== "0";
  try {
    const r = await reconcileSubscriptions({ stripe: s, db }, { trigger: "cron", repair });
    return Response.json({ ok: r.status !== "error", status: r.status, checked: r.checked, discrepancies: r.discrepancies, repaired: r.repaired, errors: r.errors, events: r.events });
  } catch (e) {
    if (e instanceof ReconcileBusyError) return Response.json({ error: "Conciliación en curso" }, { status: 409 });
    console.error("[reconcile]", e instanceof Error ? e.message : e);
    return Response.json({ error: "Error en la conciliación" }, { status: 500 });
  }
}
