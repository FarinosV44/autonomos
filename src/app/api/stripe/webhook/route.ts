import type Stripe from "stripe";
import { createServiceClient } from "@/lib/supabase/server";
import { processStripeEvent } from "@/server/billing/events";
import { stripe } from "@/server/billing/stripe";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Único punto de entrada de Stripe (adaptado de patrimonIA). La firma es la única
 * autenticación; el cuerpo se lee como texto crudo para verificarla. Cada evento se reclama
 * en stripe_webhook_events (idempotente) antes de aplicar efectos; si falla queda `failed` y
 * lo reprocesan la conciliación periódica y el botón de /admin/suscripciones/ (src/server/billing/events.ts).
 */
const MAX_BODY = 512 * 1024;

export async function POST(req: Request) {
  const sig = req.headers.get("stripe-signature");
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  const s = stripe();
  const db = createServiceClient();
  if (!sig || !secret || !s || !db) return Response.json({ error: "Webhook no configurado" }, { status: 503 });

  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > MAX_BODY) return Response.json({ error: "Cuerpo demasiado grande" }, { status: 413 });
  const raw = await req.text();
  if (raw.length > MAX_BODY) return Response.json({ error: "Cuerpo demasiado grande" }, { status: 413 });

  let event: Stripe.Event;
  try {
    event = s.webhooks.constructEvent(raw, sig, secret);
  } catch {
    return Response.json({ error: "Firma inválida" }, { status: 400 });
  }

  const result = await processStripeEvent({ stripe: s, db }, event);
  switch (result.outcome) {
    case "processed":
      return Response.json({ received: true });
    case "duplicate":
      return Response.json({ received: true, duplicate: true });
    case "in_progress":
      return Response.json({ error: "Evento en curso" }, { status: 409 });
    case "claim_error":
      return Response.json({ error: "No se pudo registrar el evento" }, { status: 500 });
    default:
      return Response.json({ error: "Error procesando el evento" }, { status: 500 });
  }
}
