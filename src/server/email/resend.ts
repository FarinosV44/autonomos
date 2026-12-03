/**
 * Envío por la API HTTP de Resend (POST https://api.resend.com/emails), sin SDK. La clave (RESEND_API_KEY) debe ser una clave
 * de «solo envío» (Sending access). Sin clave no se envía nada y se registra un aviso sin datos personales: falla cerrado y en
 * silencio, nunca rompe el flujo del usuario. Un solo intento con plazo de red (sin reintentos que bloqueen); el reintento, si
 * procede, lo decide el registro de envíos (email_log). Nunca registra destinatario, asunto, contenido ni la clave.
 *
 * Referencia: https://resend.com/docs/api-reference/emails/send-email (campos from, to, subject, html, text, reply_to, tags;
 * cabecera Idempotency-Key de hasta 256 caracteres, válida 24 h; respuesta { id }).
 */
export const RESEND_ENDPOINT = "https://api.resend.com/emails";
export const DEFAULT_EMAIL_FROM = "Asesoría Fiscal Digital <notificaciones@asesoriafiscaldigital.es>";
export const DEFAULT_REPLY_TO = "comercial@asesoriafiscaldigital.es";
export const SEND_TIMEOUT_MS = 8_000;

export interface OutgoingEmail {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** Tipo de correo (etiqueta en Resend y en los registros). */
  kind: string;
  idempotencyKey?: string;
}

export type SendResult =
  | { status: "sent"; id: string }
  | { status: "disabled" }
  | { status: "failed"; reason: "invalid" | "http" | "timeout" | "network" | "response"; httpStatus?: number };

export interface ResendEnv {
  RESEND_API_KEY?: string;
  EMAIL_FROM?: string;
  EMAIL_REPLY_TO?: string;
}

export interface SendDeps {
  fetch?: typeof fetch;
  env?: ResendEnv;
  timeoutMs?: number;
  log?: (event: string, data: Record<string, unknown>) => void;
}

const ADDRESS = /^[^\s@<>"',;:()\\[\]]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$/;

/** Dirección de correo simple y razonable (sin nombre, sin saltos, ≤ 254). */
export function isValidAddress(s: string): boolean {
  return s.length <= 254 && ADDRESS.test(s);
}

/** «Nombre <dir@dominio>» o «dir@dominio», sin saltos de línea ni caracteres que permitan inyectar cabeceras. */
export function isValidSender(s: string): boolean {
  if (s.length > 320 || /[\r\n\u0000]/.test(s)) return false;
  const m = /^([^<>"\r\n]{1,100}?)\s*<([^<>\s]+)>$/.exec(s);
  return m ? isValidAddress(m[2]!) : isValidAddress(s);
}

export const defaultLog = (event: string, data: Record<string, unknown>) => console.info(JSON.stringify({ event, ...data }));

/** Remitente y respuesta configurados (o los de por defecto si faltan o no son válidos). */
export function senderConfig(env: ResendEnv = process.env as ResendEnv): { from: string; replyTo: string } {
  const from = env.EMAIL_FROM?.trim();
  const replyTo = env.EMAIL_REPLY_TO?.trim();
  return {
    from: from && isValidSender(from) ? from : DEFAULT_EMAIL_FROM,
    replyTo: replyTo && isValidAddress(replyTo) ? replyTo : DEFAULT_REPLY_TO,
  };
}

/** ¿Hay clave de Resend? (sin ella no se intenta nada). */
export function isEmailConfigured(env: ResendEnv = process.env as ResendEnv): boolean {
  return Boolean(env.RESEND_API_KEY?.trim());
}

const TAG = /[^A-Za-z0-9_-]/g;

export async function sendEmail(msg: OutgoingEmail, deps: SendDeps = {}): Promise<SendResult> {
  const env = deps.env ?? (process.env as ResendEnv);
  const log = deps.log ?? defaultLog;
  const kind = msg.kind.replace(TAG, "_").slice(0, 64);
  const key = env.RESEND_API_KEY?.trim();
  if (!key) {
    log("email_disabled", { kind, reason: "RESEND_API_KEY ausente" });
    return { status: "disabled" };
  }
  if (!isValidAddress(msg.to) || !msg.subject || /[\r\n]/.test(msg.subject)) {
    log("email_failed", { kind, reason: "invalid" });
    return { status: "failed", reason: "invalid" };
  }
  const { from, replyTo } = senderConfig(env);
  const headers: Record<string, string> = { authorization: `Bearer ${key}`, "content-type": "application/json" };
  if (msg.idempotencyKey) headers["idempotency-key"] = msg.idempotencyKey.slice(0, 256);
  const body = JSON.stringify({
    from,
    to: [msg.to],
    reply_to: replyTo,
    subject: msg.subject,
    html: msg.html,
    text: msg.text,
    tags: [{ name: "kind", value: kind }],
  });
  const doFetch = deps.fetch ?? fetch;
  let res: Response;
  try {
    res = await doFetch(RESEND_ENDPOINT, { method: "POST", headers, body, signal: AbortSignal.timeout(deps.timeoutMs ?? SEND_TIMEOUT_MS), cache: "no-store" });
  } catch (e) {
    const reason = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError") ? "timeout" : "network";
    log("email_failed", { kind, reason });
    return { status: "failed", reason };
  }
  if (!res.ok) {
    // El cuerpo de error de Resend puede repetir datos del envío: no se registra.
    log("email_failed", { kind, reason: "http", httpStatus: res.status });
    return { status: "failed", reason: "http", httpStatus: res.status };
  }
  let id: unknown;
  try {
    id = ((await res.json()) as { id?: unknown })?.id;
  } catch {
    id = null;
  }
  if (typeof id !== "string" || !id || id.length > 200) {
    log("email_failed", { kind, reason: "response", httpStatus: res.status });
    return { status: "failed", reason: "response", httpStatus: res.status };
  }
  log("email_sent", { kind, providerId: id });
  return { status: "sent", id };
}
