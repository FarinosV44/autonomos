"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { sameOriginRequest } from "@/server/admin/backup";
import { requireAdmin } from "@/server/admin/guard";
import { deleteOverride, resetPlanConfig, setEnforcement, setOverride, setPlanConfig } from "@/server/admin/plans";
import { parseEmail, parseEuroToCents, parseExpiry, parseLimitsForm } from "@/server/admin/plans-form";
import { isUuid } from "@/server/admin/query";
import { clearPlanConfigCache } from "@/server/billing/entitlements";

/**
 * Acciones de /admin/planes/. Cada una: (1) origen propio, (2) requireAdmin() en el servidor (404 si no es admin: una acción
 * puede invocarse sin pasar por el layout), (3) validación de la entrada, (4) escritura con service_role vía las funciones SQL de
 * la migración 20261201001200, que dejan la fila de admin_audit_log en la misma transacción. Cambiar un precio o un límite aquí
 * cambia lo que se MUESTRA y lo que el servidor hace cumplir; el cobro lo decide el Price de Stripe (scripts/stripe-setup.mjs).
 */
const PlanId = z.enum(["free", "digital", "pro", "profesional"]);

async function assertSameOrigin(): Promise<void> {
  const h = await headers();
  if (!sameOriginRequest(h.get("origin"), h.get("x-forwarded-host") ?? h.get("host"))) notFound();
}

function back(result: string, anchor = ""): never {
  redirect(`/admin/planes/?r=${encodeURIComponent(result)}${anchor}`);
}

function refresh(): void {
  clearPlanConfigCache();
  for (const p of ["/", "/precios/", "/admin/planes/", "/app/plan/"]) revalidatePath(p);
}

export async function savePlanAction(form: FormData): Promise<void> {
  await assertSameOrigin();
  const admin = await requireAdmin();
  const plan = PlanId.safeParse(form.get("plan"));
  if (!plan.success) notFound();
  const monthly = parseEuroToCents(String(form.get("monthly") ?? ""));
  const yearly = parseEuroToCents(String(form.get("yearly") ?? ""));
  if (!monthly.ok || !yearly.ok) back("precio", `#plan-${plan.data}`);
  const limits = parseLimitsForm(form);
  if (!limits.ok) back("limite", `#plan-${plan.data}`);
  const res = await setPlanConfig(admin, {
    plan: plan.data,
    monthlyCents: monthly.ok ? monthly.cents : null,
    yearlyCents: yearly.ok ? yearly.cents : null,
    limits: limits.ok ? limits.limits : {},
  });
  if (!res.ok) back("error", `#plan-${plan.data}`);
  refresh();
  back("guardado", `#plan-${plan.data}`);
}

export async function resetPlanAction(form: FormData): Promise<void> {
  await assertSameOrigin();
  const admin = await requireAdmin();
  const plan = PlanId.safeParse(form.get("plan"));
  if (!plan.success) notFound();
  const res = await resetPlanConfig(admin, plan.data);
  if (!res.ok) back("error", `#plan-${plan.data}`);
  refresh();
  back("restablecido", `#plan-${plan.data}`);
}

export async function saveOverrideAction(form: FormData): Promise<void> {
  await assertSameOrigin();
  const admin = await requireAdmin();
  const email = parseEmail(String(form.get("email") ?? ""));
  if (!email.ok) back("correo", "#excepciones");
  const planRaw = String(form.get("plan_override") ?? "");
  const planOverride = planRaw === "" ? null : PlanId.safeParse(planRaw);
  if (planOverride && !planOverride.success) notFound();
  const limits = parseLimitsForm(form);
  if (!limits.ok) back("limite", "#excepciones");
  const monthly = parseEuroToCents(String(form.get("locked_monthly") ?? ""));
  const yearly = parseEuroToCents(String(form.get("locked_yearly") ?? ""));
  if (!monthly.ok || !yearly.ok) back("precio", "#excepciones");
  const expiry = parseExpiry(String(form.get("expires") ?? "").trim());
  if (!expiry.ok) back("fecha", "#excepciones");
  const note = String(form.get("note") ?? "").trim().slice(0, 500);
  const founder = form.get("founder") === "on";
  const res = await setOverride(admin, {
    email: email.ok ? email.email : "",
    planOverride: planOverride && planOverride.success ? planOverride.data : null,
    limits: limits.ok ? limits.limits : {},
    founder,
    lockedMonthlyCents: founder && monthly.ok ? monthly.cents : null,
    lockedYearlyCents: founder && yearly.ok ? yearly.cents : null,
    note: note || null,
    expiresAt: expiry.ok ? expiry.iso : null,
  });
  if (!res.ok) back(res.notFound ? "usuario" : "error", "#excepciones");
  refresh();
  back("excepcion", "#excepciones");
}

export async function deleteOverrideAction(form: FormData): Promise<void> {
  await assertSameOrigin();
  const admin = await requireAdmin();
  const id = String(form.get("user_id") ?? "");
  if (!isUuid(id)) notFound();
  const res = await deleteOverride(admin, id);
  if (!res.ok) back("error", "#excepciones");
  refresh();
  back("excepcion-borrada", "#excepciones");
}

export async function enforcementAction(form: FormData): Promise<void> {
  await assertSameOrigin();
  const admin = await requireAdmin();
  const v = String(form.get("enabled") ?? "");
  if (v !== "on" && v !== "off") notFound();
  const res = await setEnforcement(admin, v === "on");
  if (!res.ok) back("error", "#limites");
  refresh();
  back(v === "on" ? "limites-on" : "limites-off");
}
