import "server-only";
import { z } from "zod";
import { fail, paginate, type PageOf } from "./data";
import type { AdminContext } from "./guard";
import type { KeyCursor } from "./query";

/**
 * Solicitudes del servicio profesional (advisory_requests) para el backoffice. Cada operación llama a una función SQL que
 * solo puede ejecutar service_role (migración 20261205000100) y valida la respuesta con zod. Reciben el AdminContext: no
 * se pueden usar sin haber superado requireAdmin().
 */
const RequestRow = z.object({
  id: z.string(),
  created_at: z.string(),
  updated_at: z.string(),
  tier: z.string(),
  service_id: z.string().nullable(),
  name: z.string(),
  email: z.string(),
  status: z.string(),
  has_payment_link: z.boolean(),
});
export type AdvisoryRequestRow = z.infer<typeof RequestRow>;

const RequestDetail = z
  .object({
    id: z.string(),
    created_at: z.string(),
    updated_at: z.string(),
    tier: z.string(),
    service_id: z.string().nullable(),
    name: z.string(),
    email: z.string(),
    phone: z.string().nullable(),
    tax_id: z.string().nullable(),
    message: z.string(),
    consent_version: z.string(),
    consent_at: z.string(),
    status: z.string(),
    payment_link: z.string().nullable(),
    admin_note: z.string().nullable(),
    notified_at: z.string().nullable(),
    acknowledged_at: z.string().nullable(),
    ack_claimed_at: z.string().nullable().optional(),
    closed_at: z.string().nullable().optional(),
  })
  .nullable();
export type AdvisoryRequestDetail = NonNullable<z.infer<typeof RequestDetail>>;

export interface AdvisoryFilter {
  status: string | null;
  q: string;
  after: KeyCursor | null;
  limit: number;
}

export async function listAdvisoryRequests(admin: AdminContext, f: AdvisoryFilter): Promise<PageOf<AdvisoryRequestRow>> {
  const { data, error } = await admin.db.rpc("admin_list_advisory_requests", {
    p_status: f.status,
    p_search: f.q || null,
    p_after_created: f.after?.ts ?? null,
    p_after_id: f.after?.id ?? null,
    p_limit: f.limit + 1,
  });
  if (error) return fail("las solicitudes");
  return paginate(z.array(RequestRow).parse(data ?? []), f.limit, (r) => ({ ts: r.created_at, id: r.id }));
}

export async function getAdvisoryRequest(admin: AdminContext, id: string): Promise<AdvisoryRequestDetail | null> {
  const { data, error } = await admin.db.rpc("admin_advisory_request_detail", { p_id: id });
  if (error) return fail("la solicitud");
  return RequestDetail.parse(data);
}

/** Cambia estado, enlace de pago y nota. La auditoría la escribe la función SQL en la misma transacción. */
export async function updateAdvisoryRequest(admin: AdminContext, id: string, input: { status: string; paymentLink: string | null; note: string | null }): Promise<boolean> {
  const { data, error } = await admin.db.rpc("admin_update_advisory_request", {
    p_id: id,
    p_admin: admin.user.id,
    p_admin_email: admin.user.email,
    p_status: input.status,
    p_payment_link: input.paymentLink,
    p_note: input.note,
  });
  return !error && data === true;
}
