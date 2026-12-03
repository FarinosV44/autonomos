import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { PROFESSIONAL_PROVIDER } from "@/content/provider";
import { ADVISORY_CONSENT_VERSION, emailKey, parseAdvisory, type AdvisoryErrors, type AdvisoryRequestInput } from "@/lib/advisory-request";
import { renderAdvisoryAckEmail, renderAdvisoryInternalEmail } from "@/server/email/advisory-emails";
import { defaultLog, type OutgoingEmail, type SendResult } from "@/server/email/resend";

/**
 * Alta de una solicitud del servicio profesional: validar → límite por IP → guardar (límite por correo normalizado,
 * atómico en SQL, sin tope global) → aviso interno a comercial@ (solo referencia y enlace) y acuse al cliente por Resend
 * con su propio cupo (1 por correo normalizado y día, 50 al día): el formulario no puede usarse para escribir a terceros
 * en masa, y si el cupo se agota la solicitud se guarda igual, sin acuse. El acuse no repite nada de lo que escribió el
 * usuario. Sin Next ni Supabase concretos: recibe sus piezas (tests/unit/advisory-request.test.ts).
 *
 * - Sin clave de servicio de Supabase no se puede guardar: se responde «no disponible» y se ofrece el correo.
 * - Sin clave de Resend, la solicitud se guarda igual y solo se registra en el log (sin datos personales).
 * - Un fallo de correo nunca anula una solicitud ya guardada.
 */
export const PER_IP_PER_HOUR = 5;
export const PER_EMAIL_PER_DAY = 3;
/** Acuses al cliente: cupo propio. */
export const ACK_PER_EMAIL_PER_DAY = 1;
export const ACK_GLOBAL_PER_DAY = 50;
/** Destino del aviso interno. */
export const INTERNAL_RECIPIENT = PROFESSIONAL_PROVIDER.email;

export type CreateOutcome = { outcome: "created"; id: string; createdAt: Date } | { outcome: "limited_email" };

/** Huella SHA-256 de la clave normalizada del correo: lo único que se usa para contar (no el correo). */
export function emailKeyHash(email: string): string {
  return createHash("sha256").update(emailKey(email)).digest("hex");
}

export interface AdvisoryStore {
  create(input: AdvisoryRequestInput & { emailKey: string }, consentVersion: string): Promise<CreateOutcome>;
  markEmailed(id: string, which: "notified_at" | "acknowledged_at"): Promise<void>;
  /** Reserva el acuse de esta solicitud dentro del cupo. false = no se envía acuse. */
  claimAck(id: string, emailKey: string): Promise<boolean>;
}

export interface SubmitDeps {
  store: AdvisoryStore | null;
  /** Límite por IP (true = permitido). */
  allowIp(): boolean;
  /** Cupo del aviso interno a comercial@ (true = se envía). Sin él, siempre. Por encima, la solicitud queda solo en el admin. */
  allowInternalNotice?(): boolean;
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
  const key = emailKeyHash(req.email);
  let created: CreateOutcome;
  try {
    created = await deps.store.create({ ...req, emailKey: key }, ADVISORY_CONSENT_VERSION);
  } catch (e) {
    log("advisory_request_error", { step: "create", error: e instanceof Error ? e.name : "unknown" });
    return { ok: false, reason: "error", message: SUBMIT_MESSAGES.error };
  }
  if (created.outcome !== "created") {
    log("advisory_request_limited", { by: "email" });
    return { ok: false, reason: "rate_limited", message: SUBMIT_MESSAGES.rate_limited };
  }
  log("advisory_request_created", { id: created.id, tier: req.tier, service: req.serviceId ?? "plan" });

  const { id, createdAt: at } = created;
  const store = deps.store;
  const deliver = async (msg: OutgoingEmail, mark: "notified_at" | "acknowledged_at") => {
    try {
      const r = await deps.send(msg);
      if (r.status === "sent") await store.markEmailed(id, mark);
    } catch (e) {
      log("advisory_request_error", { step: mark, error: e instanceof Error ? e.name : "unknown" });
    }
  };
  const task = async () => {
    if (deps.allowInternalNotice && !deps.allowInternalNotice()) log("advisory_internal_capped", { id });
    else await deliver({ to: INTERNAL_RECIPIENT, kind: "advisory_internal", idempotencyKey: `afd-adv-int-${id}`, ...renderAdvisoryInternalEmail({ id, at }) }, "notified_at");
    let ack = false;
    try {
      ack = await store.claimAck(id, key);
    } catch (e) {
      log("advisory_request_error", { step: "ack_claim", error: e instanceof Error ? e.name : "unknown" });
    }
    if (!ack) {
      log("advisory_request_ack_skipped", { id });
      return;
    }
    await deliver({ to: req.email, kind: "advisory_ack", idempotencyKey: `afd-adv-ack-${id}`, ...renderAdvisoryAckEmail({ at, request: req }) }, "acknowledged_at");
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
        p_email_key: input.emailKey,
        p_phone: input.phone,
        p_tax_id: input.taxId,
        p_message: input.message,
        p_consent_version: consentVersion,
        p_per_email: PER_EMAIL_PER_DAY,
      });
      if (error) throw new Error("advisory_request_create");
      const row = (Array.isArray(data) ? data[0] : data) as CreateRow | undefined;
      if (row?.outcome === "created" && row.id) return { outcome: "created", id: row.id, createdAt: now() };
      if (row?.outcome === "limited_email") return { outcome: "limited_email" };
      throw new Error("advisory_request_create: respuesta");
    },
    async markEmailed(id, which) {
      const { error } = await db.from("advisory_requests").update({ [which]: now().toISOString() }).eq("id", id);
      if (error) throw new Error("advisory_request_mark");
    },
    async claimAck(id, emailKey) {
      const { data, error } = await db.rpc("advisory_ack_claim", { p_id: id, p_email_key: emailKey, p_per_key: ACK_PER_EMAIL_PER_DAY, p_global: ACK_GLOBAL_PER_DAY });
      if (error) throw new Error("advisory_ack_claim");
      return data === true;
    },
  };
}
