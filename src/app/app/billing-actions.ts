"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireSessionUser } from "@/server/session";
import { billingEnabled } from "@/server/billing/stripe";
import { createCheckout, createPortal } from "@/server/billing/checkout";
import { SELF_SERVE_PLANS } from "@/server/billing/plans";
import { PriceMismatchError } from "@/server/billing/checkout";
import { CANCEL_REASONS, cancelAtPeriodEnd, loadSubscriptionRow, reactivate } from "@/server/billing/subscription";

const Input = z.object({ plan: z.enum(["digital", "pro"]), interval: z.enum(["monthly", "yearly"]) });
const PLAN = "/app/plan/";

async function user() {
  return (await requireSessionUser(PLAN)).user;
}

/** Suscripción de Stripe viva (activa, en prueba o con pago pendiente): no se abre otro Checkout encima. */
async function hasLiveSubscription(): Promise<boolean> {
  const { supabase, user: u } = await requireSessionUser(PLAN);
  const row = await loadSubscriptionRow(supabase, u.id);
  return Boolean(row?.stripe_subscription_id && ["active", "trialing", "past_due", "incomplete", "unpaid"].includes(row.status));
}

/** Abre el Checkout de Stripe. El plan efectivo solo cambia cuando llega el webhook. */
export async function startCheckout(form: FormData): Promise<void> {
  const u = await user();
  if (!billingEnabled()) redirect("/precios/");
  const parsed = Input.safeParse(Object.fromEntries(form));
  if (!parsed.success || !SELF_SERVE_PLANS.includes(parsed.data.plan)) redirect("/precios/");
  if (await hasLiveSubscription()) redirect(`${PLAN}?error=suscrito`);
  let url: string;
  try {
    url = await createCheckout(u.id, u.email, parsed.data.plan, parsed.data.interval);
  } catch (e) {
    console.error("[checkout]", e instanceof Error ? e.message : e);
    redirect(`${PLAN}?error=${e instanceof PriceMismatchError ? "precio" : "1"}`);
  }
  redirect(url);
}

/** Portal del cliente de Stripe: método de pago, facturas y datos de facturación (y cambiar plan o cancelar). */
export async function openPortal(): Promise<void> {
  const u = await user();
  let url: string;
  try {
    url = await createPortal(u.id);
  } catch {
    redirect(`${PLAN}?error=portal`);
  }
  redirect(url);
}

/** Cambio de plan o de periodo de una suscripción viva: confirmación en el Portal de Stripe (prorrateo y fecha los calcula Stripe). */
export async function changePlan(form: FormData): Promise<void> {
  const u = await user();
  if (!billingEnabled() || !(await hasLiveSubscription())) redirect(PLAN);
  const parsed = Input.safeParse(Object.fromEntries(form));
  if (!parsed.success || !SELF_SERVE_PLANS.includes(parsed.data.plan)) redirect(PLAN);
  let url: string;
  try {
    url = await createPortal(u.id, { plan: parsed.data.plan, interval: parsed.data.interval });
  } catch (e) {
    redirect(`${PLAN}?error=${e instanceof PriceMismatchError ? "precio" : "portal"}`);
  }
  redirect(url);
}

const Cancel = z.object({ reason: z.enum(CANCEL_REASONS), comment: z.string().trim().max(500).optional() });

/** Cancela al final del periodo ya pagado, con el motivo del flujo de baja. El plan sigue activo hasta esa fecha. */
export async function cancelSubscription(form: FormData): Promise<void> {
  const u = await user();
  const parsed = Cancel.safeParse({ reason: form.get("reason"), comment: typeof form.get("comment") === "string" ? form.get("comment") : undefined });
  if (!parsed.success) redirect(`${PLAN}?error=motivo`);
  try {
    await cancelAtPeriodEnd(u.id, parsed.data.reason, parsed.data.comment || null);
  } catch (e) {
    console.error("[cancel]", e instanceof Error ? e.message : e);
    redirect(`${PLAN}?error=cancelar`);
  }
  revalidatePath(PLAN);
  redirect(`${PLAN}?r=cancelada`);
}

/** Retira la cancelación programada. */
export async function reactivateSubscription(): Promise<void> {
  const u = await user();
  try {
    await reactivate(u.id);
  } catch (e) {
    console.error("[reactivate]", e instanceof Error ? e.message : e);
    redirect(`${PLAN}?error=reactivar`);
  }
  revalidatePath(PLAN);
  redirect(`${PLAN}?r=reactivada`);
}
