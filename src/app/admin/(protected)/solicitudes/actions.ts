"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { sameOriginRequest } from "@/server/admin/backup";
import { updateAdvisoryRequest } from "@/server/admin/advisory";
import { parseAdminNote, parsePaymentLink, parseRequestStatus } from "@/server/admin/advisory-query";
import { requireAdmin } from "@/server/admin/guard";
import { isUuid } from "@/server/admin/query";

/**
 * Acción de «Solicitudes Con asesor»: (1) origen propio, (2) requireAdmin() (404 si no es admin), (3) validación,
 * (4) escritura con service_role vía admin_update_advisory_request, que (5) deja la fila de auditoría en la misma
 * transacción. Guardar el enlace de pago NO cobra nada: el admin lo envía al cliente con la hoja de encargo.
 */
async function assertSameOrigin(): Promise<void> {
  const h = await headers();
  if (!sameOriginRequest(h.get("origin"), h.get("x-forwarded-host") ?? h.get("host"))) notFound();
}

function back(id: string, result: string): never {
  redirect(`/admin/solicitudes/${id}/?r=${result}#gestion`);
}

export async function updateAdvisoryRequestAction(form: FormData): Promise<void> {
  await assertSameOrigin();
  const admin = await requireAdmin();
  const id = String(form.get("request_id") ?? "");
  if (!isUuid(id)) notFound();
  const status = parseRequestStatus(form.get("status"));
  if (!status) back(id, "estado");
  const link = parsePaymentLink(form.get("payment_link"));
  if (!link.ok) back(id, "enlace");
  const note = parseAdminNote(form.get("admin_note"));
  if (!note.ok) back(id, "nota");
  const done = await updateAdvisoryRequest(admin, id, { status: status!, paymentLink: link.ok ? link.link : null, note: note.ok ? note.note : null });
  revalidatePath("/admin/solicitudes/");
  back(id, done ? "ok" : "error");
}
