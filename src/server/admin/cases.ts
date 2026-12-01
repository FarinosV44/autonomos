import "server-only";
import { z } from "zod";
import { fail, paginate, type PageOf } from "./data";
import type { AdminContext } from "./guard";
import type { KeyCursor } from "./query";

/**
 * Consultas (cases / case_messages) para el backoffice. Cada operación llama a una función SQL que solo puede ejecutar
 * service_role (migración 20261201001000) y valida la respuesta con zod. Reciben el AdminContext: no se pueden usar sin
 * haber superado requireAdmin().
 */
const num = z.coerce.number();

const CaseRow = z.object({
  id: z.string(),
  title: z.string(),
  status: z.string(),
  service_id: z.string(),
  client_id: z.string(),
  client_email: z.string().nullable(),
  client_name: z.string().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
  messages: num,
  awaiting_reply: z.boolean(),
  email_pending: z.boolean(),
});
export type CaseRow = z.infer<typeof CaseRow>;

const CaseMessage = z.object({
  id: z.string(),
  from_staff: z.boolean(),
  author_id: z.string(),
  body: z.string(),
  created_at: z.string(),
  email_status: z.enum(["not_applicable", "pending", "sent"]),
  emailed_at: z.string().nullable(),
});
export type CaseMessage = z.infer<typeof CaseMessage>;

const CaseDetailSchema = z
  .object({
    id: z.string(),
    title: z.string(),
    status: z.string(),
    service_id: z.string(),
    client_id: z.string(),
    client_email: z.string().nullable(),
    client_name: z.string().nullable(),
    assigned_to: z.string().nullable(),
    created_at: z.string(),
    updated_at: z.string(),
    messages: z.array(CaseMessage),
  })
  .nullable();
export type CaseDetail = NonNullable<z.infer<typeof CaseDetailSchema>>;

export interface CasesFilter {
  status: string | null;
  q: string;
  after: KeyCursor | null;
  limit: number;
}

export async function listCases(admin: AdminContext, f: CasesFilter): Promise<PageOf<CaseRow>> {
  const { data, error } = await admin.db.rpc("admin_list_cases", {
    p_status: f.status,
    p_search: f.q || null,
    p_after_updated: f.after?.ts ?? null,
    p_after_id: f.after?.id ?? null,
    p_limit: f.limit + 1,
  });
  if (error) return fail("las consultas");
  return paginate(z.array(CaseRow).parse(data ?? []), f.limit, (r) => ({ ts: r.updated_at, id: r.id }));
}

export async function getCaseDetail(admin: AdminContext, id: string): Promise<CaseDetail | null> {
  const { data, error } = await admin.db.rpc("admin_case_detail", { p_case: id });
  if (error) return fail("la consulta");
  return CaseDetailSchema.parse(data);
}

/** Guarda la respuesta del admin (correo pendiente). Devuelve el id del mensaje o un motivo legible. */
export async function replyToCase(admin: AdminContext, id: string, body: string, status: string | null): Promise<{ ok: true; messageId: string } | { ok: false; reason: string }> {
  const { data, error } = await admin.db.rpc("admin_reply_case", { p_case: id, p_admin: admin.user.id, p_body: body, p_status: status, p_admin_email: admin.user.email });
  if (error) {
    if (/cerrado/.test(error.message)) return { ok: false, reason: "La consulta está cerrada o cancelada: no admite más respuestas." };
    if (/no encontrado/.test(error.message)) return { ok: false, reason: "La consulta ya no existe." };
    return { ok: false, reason: "No se ha podido guardar la respuesta." };
  }
  return typeof data === "string" ? { ok: true, messageId: data } : { ok: false, reason: "No se ha podido guardar la respuesta." };
}

export async function markMessageEmailed(admin: AdminContext, messageId: string): Promise<boolean> {
  const { data, error } = await admin.db.rpc("admin_mark_message_emailed", { p_message: messageId });
  return !error && data === true;
}
