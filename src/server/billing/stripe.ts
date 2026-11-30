import "server-only";
import Stripe from "stripe";

/**
 * Cliente de Stripe (instancia, nunca clave global). Usa la versión de API fijada por el SDK.
 * La clave debe ser una restringida (rk_live_...) con permisos mínimos: ver docs/BILLING.md.
 */
let client: Stripe | null = null;

export function stripe(): Stripe | null {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) return null;
  client ??= new Stripe(key, {
    appInfo: { name: "asesoria-fiscal-digital", url: "https://asesoriafiscaldigital.es" },
    maxNetworkRetries: 2,
    timeout: 20_000,
  });
  return client;
}

/** El cobro solo se abre cuando el titular lo activa (datos legales y funciones listas). */
export function billingEnabled(): boolean {
  return process.env.BILLING_ENABLED === "true" && Boolean(process.env.STRIPE_SECRET_KEY);
}

/** Etiqueta de seguimiento del flujo en el Dashboard (sufijo fijo de 8 letras). */
export const CHECKOUT_INTEGRATION_ID = "afd-suscripcion-qhtrvmzk";
