import "server-only";
import { randomUUID } from "node:crypto";
import { after } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { deliverAccountEmail, supabaseEmailLogStore, type DeliverDeps, type DeliverOutcome } from "./deliver";
import { defaultLog, isEmailConfigured, sendEmail } from "./resend";
import {
  displayName,
  LOGIN_ALERT_WINDOW_S,
  loginEvent,
  mfaEnabledChange,
  welcomeEligible,
  type AuthUserLike,
} from "./session-events";
import {
  renderCertificateRemovedEmail,
  renderCertificateSavedEmail,
  renderLoginAlertEmail,
  renderMfaDisabledEmail,
  renderMfaEnabledEmail,
  renderPasswordChangedEmail,
  renderWelcomeEmail,
} from "./templates";
import { describeUserAgent } from "./user-agent";

/**
 * Correos de cuenta: bienvenida, aviso de inicio de sesión y avisos de seguridad. Se envían DESPUÉS de responder (after() de
 * next/server), así que nunca retrasan ni rompen la respuesta; cualquier fallo queda en el registro técnico sin datos personales.
 * Ver docs/EMAIL.md.
 */

/** Dependencias reales: Resend por HTTP y el registro email_log con service_role (null si falta la clave de servicio). */
export function liveDeliverDeps(): DeliverDeps {
  return {
    isConfigured: () => isEmailConfigured(),
    store: (() => {
      const db = createServiceClient();
      return db ? supabaseEmailLogStore(db) : null;
    })(),
    send: (msg) => sendEmail(msg),
  };
}

/** Ejecuta la tarea tras la respuesta; fuera de una petición (pruebas, scripts), en segundo plano. Nunca lanza. */
export function runAfterResponse(task: () => Promise<unknown>): void {
  const safe = async () => {
    try {
      await task();
    } catch (e) {
      defaultLog("email_error", { error: e instanceof Error ? e.name : "unknown" });
    }
  };
  try {
    after(safe);
  } catch {
    void safe();
  }
}

export interface SessionEmailInput {
  user: AuthUserLike;
  sessionId: unknown;
  amr: unknown;
  userAgent: string | null;
}

/**
 * Bienvenida (una vez por titular, solo cuentas nuevas) y aviso de inicio de sesión (una vez por sesión nueva; no más de uno
 * cada 10 minutos; nunca junto a la bienvenida). Lógica sin Next: la prueba la llama con dobles.
 */
export async function processSessionEmails(deps: DeliverDeps, input: SessionEmailInput, now: Date): Promise<{ welcome?: DeliverOutcome; login?: DeliverOutcome }> {
  const { user } = input;
  const out: { welcome?: DeliverOutcome; login?: DeliverOutcome } = {};
  if (welcomeEligible(user, now)) out.welcome = await sendWelcome(deps, user);
  const ev = loginEvent(input.sessionId, input.amr, user, now);
  if (ev) {
    const device = describeUserAgent(input.userAgent);
    out.login = await deliverAccountEmail(deps, {
      userId: user.id,
      to: user.email,
      kind: "login_alert",
      dedupeKey: `login:${ev.sessionId}`,
      windowSeconds: LOGIN_ALERT_WINDOW_S,
      // Con una bienvenida reciente no se avisa además del primer inicio de sesión.
      quietKinds: ["login_alert", "welcome"],
      render: () => renderLoginAlertEmail({ at: ev.at, method: ev.method, device }),
    });
  }
  return out;
}

export function sendWelcome(deps: DeliverDeps, user: AuthUserLike): Promise<DeliverOutcome> {
  return deliverAccountEmail(deps, { userId: user.id, to: user.email, kind: "welcome", dedupeKey: "welcome", render: () => renderWelcomeEmail({ name: displayName(user) }) });
}

// Sesiones ya evaluadas en este proceso: evita una consulta por cada página del área privada. La base de datos (clave única
// por sesión) sigue siendo la garantía entre procesos.
const seenSessions = new Set<string>();

/** Desde el layout de /app: programa la bienvenida y el aviso de inicio de sesión de una sesión recién vista. */
export function queueSessionEmails(input: SessionEmailInput): void {
  try {
    const key = `${input.user.id}:${typeof input.sessionId === "string" ? input.sessionId : ""}`;
    if (seenSessions.has(key)) return;
    if (seenSessions.size > 10_000) seenSessions.clear();
    seenSessions.add(key);
    const now = new Date();
    if (!welcomeEligible(input.user, now) && !loginEvent(input.sessionId, input.amr, input.user, now)) return;
    runAfterResponse(() => processSessionEmails(liveDeliverDeps(), input, now));
  } catch {
    // nunca rompe el render
  }
}

/** Al aceptar las condiciones por primera vez (/aceptar-condiciones/). Idempotente: clave única por titular. */
export function queueWelcomeEmail(user: AuthUserLike): void {
  if (!welcomeEligible(user, new Date())) return;
  runAfterResponse(() => sendWelcome(liveDeliverDeps(), user));
}

/** Contraseña cambiada: lo llama la acción del servidor SOLO tras un cambio correcto. Clave única por evento. */
export function sendPasswordChanged(deps: DeliverDeps, user: AuthUserLike, eventId: string): Promise<DeliverOutcome> {
  return deliverAccountEmail(deps, {
    userId: user.id,
    to: user.email,
    kind: "password_changed",
    dedupeKey: `password:${eventId}`,
    dailyMax: 10,
    render: ({ at }) => renderPasswordChangedEmail({ at }),
  });
}

export function queuePasswordChangedEmail(user: AuthUserLike): void {
  const eventId = randomUUID();
  runAfterResponse(() => sendPasswordChanged(liveDeliverDeps(), user, eventId));
}

/** 2FA desactivada: lo llama la acción del servidor SOLO tras retirar un factor verificado del titular (clave: su id). */
export function sendMfaDisabled(deps: DeliverDeps, user: AuthUserLike, factorId: string): Promise<DeliverOutcome> {
  return deliverAccountEmail(deps, {
    userId: user.id,
    to: user.email,
    kind: "mfa_disabled",
    dedupeKey: `mfa_disabled:${factorId}`,
    dailyMax: 10,
    render: ({ at }) => renderMfaDisabledEmail({ at }),
  });
}

export function queueMfaDisabledEmail(user: AuthUserLike, factorId: string): void {
  runAfterResponse(() => sendMfaDisabled(liveDeliverDeps(), user, factorId));
}

/** 2FA activada: Auth refleja un factor TOTP verificado reciente (mfaEnabledChange). */
export async function processMfaEnabled(deps: DeliverDeps, user: AuthUserLike, now: Date): Promise<DeliverOutcome | null> {
  const change = mfaEnabledChange(user, now);
  if (!change) return null;
  return deliverAccountEmail(deps, {
    userId: user.id,
    to: user.email,
    kind: "mfa_enabled",
    dedupeKey: change.dedupeKey,
    dailyMax: 10,
    render: ({ at }) => renderMfaEnabledEmail({ at }),
  });
}

export function queueMfaEnabledEmail(user: AuthUserLike): void {
  runAfterResponse(() => processMfaEnabled(liveDeliverDeps(), user, new Date()));
}

/** Certificado VERI*FACTU guardado o borrado: la acción del servidor ya lo ha comprobado (cada evento es real). */
export function queueCertificateEmail(user: AuthUserLike, event: { kind: "saved"; validUntil?: string | null } | { kind: "removed" }): void {
  const eventId = randomUUID();
  runAfterResponse(() =>
    deliverAccountEmail(liveDeliverDeps(), {
      userId: user.id,
      to: user.email,
      kind: event.kind === "saved" ? "verifactu_certificate_saved" : "verifactu_certificate_removed",
      dedupeKey: `certificate_${event.kind}:${eventId}`,
      dailyMax: 10,
      render: ({ at }) =>
        event.kind === "saved"
          ? renderCertificateSavedEmail({ at, validUntil: event.validUntil && Number.isFinite(Date.parse(event.validUntil)) ? new Date(event.validUntil) : null })
          : renderCertificateRemovedEmail({ at }),
    }),
  );
}
