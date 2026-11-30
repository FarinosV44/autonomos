"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { createSessionClient } from "@/lib/supabase/server";
import { billingEnabled } from "@/server/billing/stripe";
import { createCheckout, createPortal } from "@/server/billing/checkout";
import { SELF_SERVE_PLANS } from "@/server/billing/plans";

const Input = z.object({ plan: z.enum(["digital", "pro"]), interval: z.enum(["monthly", "yearly"]) });

async function user() {
  const supabase = await createSessionClient();
  const { data } = (await supabase?.auth.getUser()) ?? { data: { user: null } };
  if (!data.user) redirect("/acceso/?next=/app/suscripcion/");
  return data.user;
}

/** Abre el Checkout de Stripe. El plan efectivo solo cambia cuando llega el webhook. */
export async function startCheckout(form: FormData): Promise<void> {
  const u = await user();
  if (!billingEnabled()) redirect("/precios/");
  const parsed = Input.safeParse(Object.fromEntries(form));
  if (!parsed.success || !SELF_SERVE_PLANS.includes(parsed.data.plan)) redirect("/precios/");
  let url: string;
  try {
    url = await createCheckout(u.id, u.email, parsed.data.plan, parsed.data.interval);
  } catch (e) {
    console.error("[checkout]", e instanceof Error ? e.message : e);
    redirect("/app/suscripcion/?error=1");
  }
  redirect(url);
}

/** Portal del cliente de Stripe: cambiar plan, método de pago, facturas y cancelar. */
export async function openPortal(): Promise<void> {
  const u = await user();
  let url: string;
  try {
    url = await createPortal(u.id);
  } catch {
    redirect("/app/ajustes/?error=portal");
  }
  redirect(url);
}
