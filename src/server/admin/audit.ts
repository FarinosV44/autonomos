import "server-only";
import { z } from "zod";
import type { AdminContext } from "./guard";
import { sanitizeAuditMeta, type AuditMeta } from "./audit-meta";

/**
 * Registro de accesos del backoffice (tabla admin_audit_log, solo inserción). Cada vista de una página
 * y cada exportación deja una fila. El registro es obligatorio: si no se puede escribir, la página falla
 * (500) en lugar de mostrar datos de usuarios sin dejar rastro.
 */
export async function logAdmin(admin: AdminContext, action: string, path: string, opts: { targetId?: string; meta?: AuditMeta } = {}): Promise<void> {
  const { error } = await admin.db.from("admin_audit_log").insert({
    admin_id: admin.user.id,
    admin_email: admin.user.email,
    action,
    path: path.slice(0, 200),
    target_id: opts.targetId?.slice(0, 80) ?? null,
    meta: sanitizeAuditMeta(opts.meta),
  });
  if (error) throw new Error("No se pudo escribir el registro de auditoría del backoffice");
}

const AuditRow = z.object({
  id: z.number(),
  at: z.string(),
  admin_id: z.string(),
  admin_email: z.string().nullable(),
  action: z.string(),
  path: z.string().nullable(),
  target_id: z.string().nullable(),
  meta: z.record(z.string(), z.unknown()).nullable(),
});
export type AuditRow = z.infer<typeof AuditRow>;

/** Página del registro, de la más reciente a la más antigua, paginada por id (clave estable). */
export async function listAudit(admin: AdminContext, opts: { after?: number | null; action?: string | null; limit?: number }): Promise<{ rows: AuditRow[]; next: number | null }> {
  const limit = Math.min(Math.max(opts.limit ?? 50, 1), 200);
  let q = admin.db.from("admin_audit_log").select("id, at, admin_id, admin_email, action, path, target_id, meta").order("id", { ascending: false }).limit(limit + 1);
  if (opts.after) q = q.lt("id", opts.after);
  if (opts.action) q = q.eq("action", opts.action);
  const { data, error } = await q;
  if (error) throw new Error("No se pudo leer el registro de auditoría");
  const rows = z.array(AuditRow).parse(data ?? []);
  const more = rows.length > limit;
  const page = more ? rows.slice(0, limit) : rows;
  return { rows: page, next: more ? page[page.length - 1].id : null };
}
