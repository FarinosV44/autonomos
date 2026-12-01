"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { logAdmin } from "@/server/admin/audit";
import { sameOriginRequest } from "@/server/admin/backup";
import { markMessageEmailed, replyToCase } from "@/server/admin/cases";
import { parseReplyBody, parseReplyStatus } from "@/server/admin/cases-query";
import { requireAdmin } from "@/server/admin/guard";
import { isUuid } from "@/server/admin/query";

/**
 * Acciones de «Consultas». Cada una: (1) origen propio, (2) requireAdmin() en el servidor (404 si no es admin: una
 * acción puede invocarse sin pasar por el layout), (3) validación de entrada, (4) escritura con service_role vía las
 * funciones SQL de la migración 20261201001000, (5) fila obligatoria en admin_audit_log. El correo NO se envía: la
 * respuesta queda «pendiente de enviar por correo».
 */
async function assertSameOrigin(): Promise<void> {
  const h = await headers();
  if (!sameOriginRequest(h.get("origin"), h.get("x-forwarded-host") ?? h.get("host"))) notFound();
}

function back(id: string, result: string): never {
  redirect(`/admin/consultas/${id}/?r=${result}#respuesta`);
}

export async function replyCaseAction(form: FormData): Promise<void> {
  await assertSameOrigin();
  const admin = await requireAdmin();
  const id = String(form.get("case_id") ?? "");
  if (!isUuid(id)) notFound();
  const body = parseReplyBody(form.get("body"));
  if (!body.ok) back(id, "vacio");
  const raw = form.get("status");
  const status = raw === "" || raw === null ? null : parseReplyStatus(raw);
  if (raw !== "" && raw !== null && status === null) back(id, "estado");
  const res = await replyToCase(admin, id, body.ok ? body.body : "", status);
  if (!res.ok) back(id, "error");
  // Solo metadatos: nunca el texto de la respuesta.
  await logAdmin(admin, "case.reply", `/admin/consultas/${id}/`, { targetId: id, meta: { chars: body.ok ? body.body.length : 0, status: status ?? "waiting_client" } });
  revalidatePath("/admin/consultas/");
  back(id, "ok");
}

export async function markEmailedAction(form: FormData): Promise<void> {
  await assertSameOrigin();
  const admin = await requireAdmin();
  const caseId = String(form.get("case_id") ?? "");
  const messageId = String(form.get("message_id") ?? "");
  if (!isUuid(caseId) || !isUuid(messageId)) notFound();
  const done = await markMessageEmailed(admin, messageId);
  if (done) await logAdmin(admin, "case.email_marked", `/admin/consultas/${caseId}/`, { targetId: messageId });
  revalidatePath("/admin/consultas/");
  back(caseId, done ? "enviado" : "error");
}
