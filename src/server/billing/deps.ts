import "server-only";
import { createServiceClient } from "@/lib/supabase/server";
import type { BillingDeps } from "./events";
import { stripe } from "./stripe";

/** Dependencias reales de facturación (cliente de Stripe y service_role), o null si los pagos no están configurados. */
export function billingDeps(): BillingDeps | null {
  const s = stripe();
  const db = createServiceClient();
  return s && db ? { stripe: s, db } : null;
}
