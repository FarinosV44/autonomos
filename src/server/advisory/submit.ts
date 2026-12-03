import type { SupabaseClient } from "@supabase/supabase-js";
import { PROFESSIONAL_PROVIDER } from "@/content/provider";
import { ADVISORY_CONSENT_VERSION, parseAdvisory, type AdvisoryErrors, type AdvisoryRequestInput } from "@/lib/advisory-request";
import { renderAdvisoryAckEmail, renderAdvisoryInternalEmail } from "@/server/email/advisory-emails";
import { defaultLog, type OutgoingEmail, type SendResult } from "@/server/email/resend";

/**
 * Alta de una solicitud del servicio profesional: validar → límite por IP → guardar (límite por correo, atómico en SQL)
 * → aviso interno a comercial@ y acuse al cliente por Resend. Sin Next ni Supabase concretos: recibe sus piezas, así que
 * se prueba con dobles (tests/unit/advisory-submit.test.ts).
 *
 * - Sin clave de servicio de Supabase no se puede guardar: se responde «no disponible» y se ofrece el correo.
 * - Sin clave de Resend, la solicitud se guarda igual y solo se registra en el log (sin datos personales).
 * - Un fallo de correo nunca anula una solicitud ya guardada.
 */
export const PER_IP_PER_HOUR = 5;
export const PER_EMAIL_PER_DAY = 3;
export const GLOBAL_PER_DAY = 200;
/** Destino del aviso interno. */
export const INTERNAL_RECIPIENT = PROFESSIONAL_PROVIDER.email;

export type CreateOutcome = { outcome: "created"; id: string; createdAt: Date } | { outcome: "limited_email" | "limited_global" };

export interface AdvisoryStore {
  create(input: AdvisoryRequestInput, consentVersion: string): Promise<CreateOutcome>;
  markEmailed(id: string, which: "notified_at" | "acknowledged_at"): Promise<void>;
}

export interface SubmitDeps {
  store: AdvisoryStore | null;
  /** Límite por IP (true = permitido). */
  allowIp(): boolean;
  send(msg: OutgoingEmail): Promise<SendResult>;
  /** Ejecuta los correos después de responder (en Next, after()). Sin él, se esperan aquí. */
  defer?: (task: () => Promise<void>) => void;
  log?: (event: string, data: Record<string, unknown>) => void;
}

export type SubmitResult =
  | { ok: true }
  | { ok: false; reason: "invalid"; errors: AdvisoryErrors }
  | { ok: false; reason: "rate_limited" | "unavailable" | "error"; message: string };

const CONTACT = PROFESSIONAL_PROVIDER.email;
export const SUBMIT_MESSAGES = {
  rate_limited: `Has enviado varias solicitudes seguidas. Espera un rato o escríbenos a ${CONTACT}.`,
  unavailable: `Ahora mismo no podemos recibir solicitudes desde el formulario. Escríbenos a ${CONTACT} y te respondemos en ${PROFESSIONAL_PROVIDER.responseTime}.`,
  error: `No hemos podido guardar tu solicitud. Inténtalo de nuevo en unos minutos o escríbenos a ${CONTACT}.`,
} as const;

export async function submitAdvisoryRequest(deps: SubmitDeps, raw: unknown): Promise<SubmitResult> {
  const log = deps.log ?? defaultLog;
  const parsed = parseAdvisory(raw);
  if (!parsed.ok) return { ok: false, reason: "invalid", errors: parsed.errors };
  // Campo trampa (invisible para personas): un bot que lo rellena recibe un «ok» y no se guarda nada.
  const trap = raw && typeof raw === "object" ? (raw as Record<string, unknown>).website : undefined;
  if (typeof trap === "string" && trap.trim()) {
    log("advisory_request_trap", {});
    return { ok: true };
  }
  if (!deps.allowIp()) {
    log("advisory_request_limited", { by: "ip" });
    return { ok: false, reason: "rate_limited", message: SUBMIT_MESSAGES.rate_limited };
  }
  if (!deps.store) {
    log("advisory_request_unavailable", { reason: "sin SUPABASE_SERVICE_ROLE_KEY" });
    return { ok: false, reason: "unavailable", message: SUBMIT_MESSAGES.unavailable };
  }
  const req = parsed.value;
  let created: CreateOutcome;
  try {
    created = await deps.store.create(req, ADVISORY_CONSENT_VERSION);
  } catch (e) {
    log("advisory_request_error", { step: "create", error: e instanceof Error ? e.name : "unknown" });
    return { ok: false, reason: "error", message: SUBMIT_MESSAGES.error };
  }
  if (created.outcome !== "created") {
    log("advisory_request_limited", { by: created.outcome === "limited_email" ? "email" : "global" });
    return { ok: false, reason: "rate_limited", message: SUBMIT_MESSAGES.rate_limited };
  }
  log("advisory_request_created", { id: created.id, tier: req.tier, service: req.serviceId ?? "plan" });

  const { id, createdAt: at } = created;
  const mails: Array<{ msg: OutgoingEmail; mark: "notified_at" | "acknowledged_at" }> = [
    { msg: { to: INTERNAL_RECIPIENT, kind: "advisory_internal", idempotencyKey: `afd-adv-int-${created.id}`, ...renderAdvisoryInternalEmail({ id: created.id, at, request: req }) }, mark: "notified_at" },
    { msg: { to: req.email, kind: "advisory_ack", idempotencyKey: `afd-adv-ack-${created.id}`, ...renderAdvisoryAckEmail({ at, request: req }) }, mark: "acknowledged_at" },
  ];
  const store = deps.store;
  const task = async () => {
    for (const m of mails) {
      try {
        const r = await deps.send(m.msg);
        if (r.status === "sent") await store.markEmailed(id, m.mark);
      } catch (e) {
        log("advisory_request_error", { step: m.mark, error: e instanceof Error ? e.name : "unknown" });
      }
    }
  };
  if (deps.defer) deps.defer(task);
  else await task();
  return { ok: true };
}

type CreateRow = { id: string | null; outcome: string };

/** Almacén sobre Supabase con service_role (migración 20261205000100). */
export function supabaseAdvisoryStore(db: SupabaseClient, now: () => Date = () => new Date()): AdvisoryStore {
  return {
    async create(input, consentVersion) {
      const { data, error } = await db.rpc("advisory_request_create", {
        p_tier: input.tier,
        p_service_id: input.serviceId,
        p_name: input.name,
        p_email: input.email,
        p_phone: input.phone,
        p_tax_id: input.taxId,
        p_message: input.message,
        p_consent_version: consentVersion,
        p_per_email: PER_EMAIL_PER_DAY,
        p_global: GLOBAL_PER_DAY,
      });
      if (error) throw new Error("advisory_request_create");
      const row = (Array.isArray(data) ? data[0] : data) as CreateRow | undefined;
      if (row?.outcome === "created" && row.id) return { outcome: "created", id: row.id, createdAt: now() };
      if (row?.outcome === "limited_email" || row?.outcome === "limited_global") return { outcome: row.outcome };
      throw new Error("advisory_request_create: respuesta");
    },
    async markEmailed(id, which) {
      const { error } = await db.from("advisory_requests").update({ [which]: now().toISOString() }).eq("id", id);
      if (error) throw new Error("advisory_request_mark");
    },
  };
}
