/**
 * Utilidades PURAS de «Consultas» del backoffice (estados, etiquetas, origen, límites). Sin Next ni Supabase.
 */
type Raw = string | string[] | undefined;
const first = (v: Raw) => (Array.isArray(v) ? v[0] : v);

export const CASE_STATUSES = ["requested", "quoted", "accepted", "in_progress", "waiting_client", "closed", "cancelled"] as const;
export type CaseStatus = (typeof CASE_STATUSES)[number];

export const CASE_STATUS_LABEL: Record<CaseStatus, string> = {
  requested: "Nueva",
  quoted: "Presupuestada",
  accepted: "Aceptada",
  in_progress: "En curso",
  waiting_client: "Esperando al cliente",
  closed: "Cerrada",
  cancelled: "Cancelada",
};

export function parseCaseStatus(v: Raw): CaseStatus | null {
  const s = first(v);
  return (CASE_STATUSES as readonly string[]).includes(s ?? "") ? (s as CaseStatus) : null;
}

/** Estados que puede fijar una respuesta del admin (coincide con la función SQL admin_reply_case). */
export const REPLY_STATUSES = ["waiting_client", "in_progress", "closed"] as const;
export type ReplyStatus = (typeof REPLY_STATUSES)[number];

export function parseReplyStatus(v: unknown): ReplyStatus | null {
  return typeof v === "string" && (REPLY_STATUSES as readonly string[]).includes(v) ? (v as ReplyStatus) : null;
}

/** Quién abrió la consulta: el asistente fiscal (service_id propio) o el cliente desde un servicio. */
export function caseOrigin(serviceId: string): "asistente" | "cliente" {
  return serviceId === "asistente-fiscal" ? "asistente" : "cliente";
}

export const CASE_ORIGIN_LABEL = { asistente: "Asistente fiscal", cliente: "Cliente" } as const;

export const CASE_REPLY_MAX = 10_000;

/** Respuesta del formulario: recortada y no vacía, o un motivo para mostrar. */
export function parseReplyBody(v: unknown): { ok: true; body: string } | { ok: false; reason: string } {
  if (typeof v !== "string") return { ok: false, reason: "Escribe una respuesta." };
  const body = v.replace(/\r\n/g, "\n").trim();
  if (body.length === 0) return { ok: false, reason: "Escribe una respuesta." };
  if (body.length > CASE_REPLY_MAX) return { ok: false, reason: `La respuesta no puede superar ${CASE_REPLY_MAX.toLocaleString("es-ES")} caracteres.` };
  return { ok: true, body };
}
