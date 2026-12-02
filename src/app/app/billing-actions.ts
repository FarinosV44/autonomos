"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireSessionUser } from "@/server/session";
import { billingEnabled } from "@/server/billing/stripe";
import { createCheckout, createPortal } from "@/server/billing/checkout";
import { SELF_SERVE_PLANS } from "@/server/billing/plans";
import { PriceMismatchError } from "@/server/billing/checkout";
import { createAddonCheckout } from "@/server/billing/addons";
import { billingDeps } from "@/server/billing/deps";
import { applyPlanChange, cancelPendingChange, PlanChangeError } from "@/server/billing/plan-change";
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

/**
 * Cambio de plan o de periodo de una suscripción viva: lleva a la pantalla de confirmación, donde el servidor calcula el prorrateo
 * con IVA y se enseña ANTES de cobrar nada (plan-change.ts). Aquí solo se validan plan y periodo.
 */
export async function changePlan(form: FormData): Promise<void> {
  await user();
  if (!billingEnabled() || !(await hasLiveSubscription())) redirect(PLAN);
  const parsed = Input.safeParse(Object.fromEntries(form));
  if (!parsed.success || !SELF_SERVE_PLANS.includes(parsed.data.plan)) redirect(PLAN);
  redirect(`${PLAN}cambiar/?plan=${parsed.data.plan}&interval=${parsed.data.interval}`);
}

const Confirm = Input.extend({
  prorationDate: z.coerce.number().int().positive(),
  expectedCents: z.coerce.number().int().min(-10_000_000).max(10_000_000),
});

/** Confirma el cambio que el cliente vio. El importe que envía solo confirma lo aceptado: el servidor lo vuelve a calcular y NUNCA cobra el del cliente. */
export async function confirmPlanChange(form: FormData): Promise<void> {
  const { supabase, user: u } = await requireSessionUser(PLAN);
  const parsed = Confirm.safeParse(Object.fromEntries(form));
  if (!billingEnabled() || !parsed.success || !SELF_SERVE_PLANS.includes(parsed.data.plan)) redirect(PLAN);
  const deps = billingDeps();
  if (!deps) redirect(`${PLAN}?error=portal`);
  const back = `${PLAN}cambiar/?plan=${parsed.data.plan}&interval=${parsed.data.interval}`;
  let kind: "upgrade" | "downgrade";
  try {
    kind = (await applyPlanChange(deps, { supabase, userId: u.id, plan: parsed.data.plan, interval: parsed.data.interval, prorationDate: parsed.data.prorationDate, expectedCents: parsed.data.expectedCents })).kind;
  } catch (e) {
    if (e instanceof PlanChangeError) redirect(e.code === "amount_changed" || e.code === "expired" || e.code === "blocked" || e.code === "payment_failed" ? `${back}&error=${e.code}` : `${PLAN}?error=cambio-${e.code}`);
    console.error("[plan-change]", e instanceof Error ? e.message : e);
    redirect(`${PLAN}?error=cambio-unavailable`);
  }
  revalidatePath(PLAN);
  redirect(`${PLAN}?cambio=${kind === "upgrade" ? "ok" : "programado"}`);
}

/** Retira un cambio de plan programado: el cliente se queda con el plan actual. */
export async function cancelScheduledChange(): Promise<void> {
  const u = await user();
  const deps = billingDeps();
  if (!billingEnabled() || !deps) redirect(PLAN);
  try {
    await cancelPendingChange(deps, u.id);
  } catch (e) {
    console.error("[plan-change-cancel]", e instanceof Error ? e.message : e);
    redirect(`${PLAN}?error=cambio-unavailable`);
  }
  revalidatePath(PLAN);
  redirect(`${PLAN}?cambio=retirado`);
}

const Pack = z.object({ pack: z.string().regex(/^[a-z][a-z0-9_]{1,39}$/) });

/** Compra un paquete adicional (pago único): abre el Checkout; los créditos llegan cuando Stripe confirma el pago. */
export async function buyAddon(form: FormData): Promise<void> {
  const u = await user();
  if (!billingEnabled()) redirect("/precios/");
  const parsed = Pack.safeParse(Object.fromEntries(form));
  if (!parsed.success) redirect(PLAN);
  let url: string;
  try {
    url = await createAddonCheckout(u.id, u.email, parsed.data.pack);
  } catch (e) {
    console.error("[addon-checkout]", e instanceof Error ? e.message : e);
    redirect(`${PLAN}?error=${e instanceof PriceMismatchError ? "precio" : "pack"}`);
  }
  redirect(url);
}

const Cancel = z.object({ reason: z.enum(CANCEL_REASONS), comment: z.string().trim().max(500).optional() });

/** Cancela al final del periodo ya pagado, con el motivo del flujo de baja. El plan sigue activo hasta esa fecha. */
export async function cancelSubscription(form: FormData): Promise<void> {
  const u = await user();
  const parsed = Cancel.safeParse({ reason: form.get("reason"), comment: typeof form.get("comment") === "string" ? form.get("comment") : undefined });
  if (!parsed.success) redirect(`${PLAN}?error=motivo`);
  let dropped = false;
  try {
    dropped = (await cancelAtPeriodEnd(u.id, parsed.data.reason, parsed.data.comment || null)).droppedPending;
  } catch (e) {
    console.error("[cancel]", e instanceof Error ? e.message : e);
    redirect(`${PLAN}?error=cancelar`);
  }
  revalidatePath(PLAN);
  redirect(`${PLAN}?r=cancelada${dropped ? "&pend=retirado" : ""}`);
}

/** Retira la cancelación programada. */
export async function reactivateSubscription(): Promise<void> {
  const u = await user();
  let pending: "restored" | "lost" | null = null;
  try {
    pending = (await reactivate(u.id)).pending;
  } catch (e) {
    console.error("[reactivate]", e instanceof Error ? e.message : e);
    redirect(`${PLAN}?error=reactivar`);
  }
  revalidatePath(PLAN);
  redirect(`${PLAN}?r=reactivada${pending ? `&pend=${pending}` : ""}`);
}
