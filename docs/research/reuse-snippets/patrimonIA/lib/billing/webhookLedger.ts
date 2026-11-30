import type { SupabaseClient } from "@supabase/supabase-js";
import type Stripe from "stripe";

// Issue #241 (Epic #235) — el registro durable de eventos del webhook de
// Stripe. Toda la lógica que decide "¿proceso este evento, lo ignoro por
// duplicado, o pido reintento?" vive aquí, sobre la tabla
// `stripe_webhook_events` y la función atómica `reclamar_evento_stripe`
// (migración 20260831120000). El webhook (`app/api/stripe/webhook/route.ts`)
// verifica la firma exactamente igual que antes — esto solo se ejecuta
// DESPUÉS de una firma válida.

export type DecisionReclamacion = "procesar" | "ya_procesado" | "en_curso";

// IDs no sensibles que ayudan al diagnóstico por soporte — nunca datos de
// tarjeta ni PII. Se extraen del objeto del evento sin asumir su forma.
function extraerIdsRelacionados(evento: Stripe.Event): {
  customerId: string | null;
  subscriptionId: string | null;
} {
  const obj = evento.data.object as unknown as Record<string, unknown>;
  const customer = typeof obj.customer === "string" ? obj.customer : null;
  let subscriptionId: string | null = null;
  if (evento.type.startsWith("customer.subscription.") && typeof obj.id === "string") {
    subscriptionId = obj.id;
  } else if (typeof obj.subscription === "string") {
    subscriptionId = obj.subscription;
  }
  return { customerId: customer, subscriptionId };
}

/**
 * Registra el evento (idempotente) y lo reclama atómicamente para procesar.
 * Dos entregas concurrentes del mismo evento: solo una recibe `"procesar"`.
 */
export async function reclamarEvento(
  supabase: SupabaseClient,
  evento: Stripe.Event,
): Promise<DecisionReclamacion> {
  const { customerId, subscriptionId } = extraerIdsRelacionados(evento);
  const { data, error } = await supabase.rpc("reclamar_evento_stripe", {
    p_event_id: evento.id,
    p_type: evento.type,
    p_stripe_created_at: new Date(evento.created * 1000).toISOString(),
    p_customer_id: customerId,
    p_subscription_id: subscriptionId,
  });
  if (error) {
    throw new Error(`No se pudo registrar el evento de Stripe: ${error.message}`);
  }
  return data as DecisionReclamacion;
}

export async function marcarEventoProcesado(
  supabase: SupabaseClient,
  eventId: string,
): Promise<void> {
  const { error } = await supabase
    .from("stripe_webhook_events")
    .update({ status: "processed", processed_at: new Date().toISOString(), last_error: null })
    .eq("event_id", eventId);
  if (error) {
    // El efecto de negocio YA se aplicó; no volver a lanzar aquí sería
    // dejar el registro mintiendo. Se lanza para que el webhook devuelva
    // 500 y Stripe reintregue — `reclamar_evento_stripe` verá el estado
    // real ('processing') y, pasados 15 min, permitirá reclamar de nuevo;
    // el efecto de negocio es idempotente, así que repetirlo es seguro.
    throw new Error(`No se pudo marcar el evento como procesado: ${error.message}`);
  }
}

// `last_error` guarda solo una etiqueta corta y segura — nunca el mensaje
// crudo de un proveedor ni un payload.
export function etiquetaErrorSegura(error: unknown): string {
  if (error instanceof Error) return error.name || "Error";
  return "Error";
}

export async function marcarEventoFallido(
  supabase: SupabaseClient,
  eventId: string,
  error: unknown,
): Promise<void> {
  await supabase
    .from("stripe_webhook_events")
    .update({ status: "failed", last_error: etiquetaErrorSegura(error) })
    .eq("event_id", eventId);
  // Si esta escritura falla también, no se hace nada más: el evento queda
  // en 'processing', y a los 15 min vuelve a ser reclamable. Nunca se
  // lanza desde aquí (ya estamos en el camino de error del webhook).
}
