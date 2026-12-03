"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { sameOriginRequest } from "@/server/admin/backup";
import { requireAdmin } from "@/server/admin/guard";
import { grantCourtesy, giftPack, revokeCourtesy } from "@/server/admin/courtesy";
import { isUuid } from "@/server/admin/query";
import { clearPlanConfigCache } from "@/server/billing/entitlements";

/**
 * Acciones de la ficha de usuario: cortesía de plan y paquete regalado. Cada una: (1) origen propio, (2) requireAdmin() en el servidor
 * (sesión de admin activo con segundo factor; 404 si no lo es), (3) validación (uuid, plan en lista cerrada, fecha, motivo, confirmación),
 * (4) escritura con service_role y (5) auditoría. Ninguna toca Stripe.
 */
async function assertSameOrigin(): Promise<void> {
  const h = await headers();
  if (!sameOriginRequest(h.get("origin"), h.get("x-forwarded-host") ?? h.get("host"))) notFound();
}

const str = (v: FormDataEntryValue | null) => (typeof v === "string" ? v : "");

function back(id: string, result: string): never {
  redirect(`/admin/usuarios/${id}/?r=${encodeURIComponent(result)}#cortesia`);
}

function refresh(id: string): void {
  clearPlanConfigCache();
  for (const p of [`/admin/usuarios/${id}/`, "/admin/usuarios/", "/admin/planes/", "/app/plan/"]) revalidatePath(p);
}

export async function grantCourtesyAction(form: FormData): Promise<void> {
  await assertSameOrigin();
  const admin = await requireAdmin();
  const id = str(form.get("user_id"));
  if (!isUuid(id)) notFound();
  const res = await grantCourtesy(admin, id, {
    plan: str(form.get("plan")),
    duration: str(form.get("duration")),
    date: str(form.get("date")),
    reason: str(form.get("reason")),
    confirm: form.get("confirm") === "on",
    ackExtras: form.get("ack_extras") === "on",
    seen: str(form.get("seen")),
  });
  if (!res.ok) back(id, res.error);
  refresh(id);
  back(id, res.auditDetail ? (res.extended ? "ampliada" : "concedida") : "concedida-sin-detalle");
}

export async function revokeCourtesyAction(form: FormData): Promise<void> {
  await assertSameOrigin();
  const admin = await requireAdmin();
  const id = str(form.get("user_id"));
  if (!isUuid(id)) notFound();
  const res = await revokeCourtesy(admin, id, { reason: str(form.get("reason")), seen: str(form.get("seen")) });
  if (!res.ok) back(id, res.error);
  refresh(id);
  back(id, res.auditDetail ? "retirada" : "retirada-sin-detalle");
}

export async function giftPackAction(form: FormData): Promise<void> {
  await assertSameOrigin();
  const admin = await requireAdmin();
  const id = str(form.get("user_id"));
  if (!isUuid(id)) notFound();
  const res = await giftPack(admin, id, { packId: str(form.get("pack")), reason: str(form.get("reason")), confirm: form.get("confirm") === "on", ref: str(form.get("ref")) });
  if (!res.ok) back(id, res.error === "pack" ? "paquete" : `paquete-${res.error}`);
  refresh(id);
  back(id, res.duplicate ? "paquete-repetido" : "paquete-regalado");
}
