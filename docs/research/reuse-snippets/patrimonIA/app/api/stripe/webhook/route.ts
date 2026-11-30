import { NextResponse } from "next/server";
import type Stripe from "stripe";
import { obtenerClienteStripe } from "@/lib/billing/stripe";
import { createServiceRoleClient } from "@/lib/supabase/serviceRole";
import {
  vincularClienteStripe,
  sincronizarSuscripcionDesdeStripe,
  marcarPagoFallido,
  obtenerFinPeriodoActualIso,
  fijarMetodoPagoPredeterminadoDesdeSetup,
} from "@/lib/billing/webhookSync";
import {
  reclamarEvento,
  marcarEventoProcesado,
  marcarEventoFallido,
} from "@/lib/billing/webhookLedger";
import { obtenerCorrelationId } from "@/lib/http/correlationId";
import { registrarEventoObservabilidad, clasificarError } from "@/lib/observability/log";

export const runtime = "nodejs";

// Issue #93 — único punto de entrada de Stripe hacia esta app. La firma
// (`stripe-signature`) es la ÚNICA autenticación: esta ruta nunca comprueba
// sesión de Supabase (Stripe no tiene ninguna) y escribe con el cliente
// service_role. El cuerpo se lee siempre como texto crudo — nunca
// `request.json()` — porque `constructEvent` verifica la firma sobre los
// bytes exactos que Stripe firmó.
//
// Issue #241 — antes de aplicar ningún efecto de negocio, el evento se
// registra y se reclama atómicamente en `stripe_webhook_events`
// (`lib/billing/webhookLedger.ts`): una entrega duplicada o concurrente no
// puede volver a ejecutar la lógica, y cada evento verificado es
// diagnosticable por su id y su estado. Los `webhookSync` de abajo no
// cambian.
export async function POST(request: Request) {
  const idCorrelacion = obtenerCorrelationId(request);
  const inicio = Date.now();
  const firma = request.headers.get("stripe-signature");
  const secreto = process.env.STRIPE_WEBHOOK_SECRET;
  if (!firma || !secreto) {
    return NextResponse.json({ error: "Webhook no configurado." }, { status: 503 });
  }

  const cuerpoCrudo = await request.text();
  let evento: Stripe.Event;
  try {
    const stripe = obtenerClienteStripe();
    evento = stripe.webhooks.constructEvent(cuerpoCrudo, firma, secreto);
  } catch (error) {
    // Firma inválida — NUNCA crea una fila en el registro.
    console.error("[stripe-webhook] firma inválida", error);
    return NextResponse.json({ error: "Firma inválida." }, { status: 400 });
  }

  const supabase = createServiceRoleClient();

  let decision: Awaited<ReturnType<typeof reclamarEvento>>;
  try {
    decision = await reclamarEvento(supabase, evento);
  } catch (error) {
    // No se pudo ni registrar el evento — 500 para que Stripe reintente.
    console.error("[stripe-webhook] registro del evento", error);
    return NextResponse.json({ error: "Error registrando el evento." }, { status: 500 });
  }

  if (decision === "ya_procesado") {
    // Entrega duplicada de un evento ya aplicado — 2xx sin efectos.
    return NextResponse.json({ received: true, duplicate: true }, { status: 200 });
  }
  if (decision === "en_curso") {
    // Otra entrega lo está procesando ahora mismo — 409 para que Stripe
    // reintente esta entrega más tarde (cuando ya esté 'processed' o
    // 'failed').
    return NextResponse.json({ error: "Evento en curso." }, { status: 409 });
  }

  try {
    switch (evento.type) {
      case "checkout.session.completed": {
        const sesion = evento.data.object as Stripe.Checkout.Session;
        if (sesion.mode === "subscription" && sesion.client_reference_id && typeof sesion.customer === "string") {
          await vincularClienteStripe(supabase, { userId: sesion.client_reference_id, customerId: sesion.customer });
        }
        // Issue #221 — "Añadir método de pago" (app/api/stripe/setup-payment-
        // method/route.ts) para un Pro concedido a mano sin cliente de
        // Stripe: modo "setup", nunca crea ni implica una suscripción.
        if (sesion.mode === "setup" && sesion.client_reference_id && typeof sesion.customer === "string") {
          await vincularClienteStripe(supabase, { userId: sesion.client_reference_id, customerId: sesion.customer });
          if (typeof sesion.setup_intent === "string") {
            const stripe = obtenerClienteStripe();
            await fijarMetodoPagoPredeterminadoDesdeSetup(stripe, { customerId: sesion.customer, setupIntentId: sesion.setup_intent });
          }
        }
        break;
      }
      // "alta, renovación, cancelación" (issue #93) — las tres son el mismo
      // objeto Subscription con un `status` distinto, así que comparten la
      // misma sincronización idempotente en vez de tres ramas separadas.
      case "customer.subscription.created":
      case "customer.subscription.updated":
      case "customer.subscription.deleted": {
        const suscripcion = evento.data.object as Stripe.Subscription;
        if (typeof suscripcion.customer === "string") {
          await sincronizarSuscripcionDesdeStripe(supabase, {
            id: suscripcion.id,
            customerId: suscripcion.customer,
            status: suscripcion.status,
            periodEndsAtIso: obtenerFinPeriodoActualIso(suscripcion.items.data.map((item) => item.current_period_end)),
            userId: typeof suscripcion.metadata?.supabase_user_id === "string" ? suscripcion.metadata.supabase_user_id : null,
          });
        }
        break;
      }
      case "invoice.payment_failed": {
        const factura = evento.data.object as Stripe.Invoice;
        if (typeof factura.customer === "string") {
          await marcarPagoFallido(supabase, { customerId: factura.customer });
        }
        break;
      }
      default:
        break;
    }
  } catch (error) {
    // Un fallo aquí (p. ej. la fila con ese `stripe_customer_id` todavía no
    // existe — evento fuera de orden) devuelve 500 a propósito: Stripe
    // reintenta los eventos sin 2xx. El registro queda en 'failed' y es
    // reclamable en el siguiente reintento.
    console.error("[stripe-webhook]", error);
    await marcarEventoFallido(supabase, evento.id, error);
    void registrarEventoObservabilidad(supabase, {
      correlationId: idCorrelacion,
      route: "/api/stripe/webhook",
      operation: "stripe_webhook_sync",
      outcome: "error",
      errorClass: clasificarError(error),
      durationMs: Date.now() - inicio,
      provider: "stripe",
      resourceId: evento.id,
    });
    return NextResponse.json({ error: "Error procesando el evento." }, { status: 500 });
  }

  try {
    await marcarEventoProcesado(supabase, evento.id);
  } catch (error) {
    // El efecto de negocio ya se aplicó (idempotente); solo falló marcar el
    // registro. 500 → Stripe reintenta → el efecto se repite sin daño y el
    // registro se corrige.
    console.error("[stripe-webhook] marcar procesado", error);
    return NextResponse.json({ error: "Error actualizando el registro del evento." }, { status: 500 });
  }

  void registrarEventoObservabilidad(supabase, {
    correlationId: idCorrelacion,
    route: "/api/stripe/webhook",
    operation: "stripe_webhook_sync",
    outcome: "ok",
    durationMs: Date.now() - inicio,
    provider: "stripe",
    resourceId: evento.id,
  });
  return NextResponse.json({ received: true }, { status: 200 });
}
