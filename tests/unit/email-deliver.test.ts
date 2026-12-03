import { describe, expect, it, vi } from "vitest";
import { processMfaChange, processPasswordChanged, processSessionEmails, sendWelcome } from "@/server/email/account-emails";
import { deliverAccountEmail, type ClaimRequest, type DeliverDeps, type EmailLogStore } from "@/server/email/deliver";
import type { OutgoingEmail, SendResult } from "@/server/email/resend";
import { loginEvent, mfaChange, welcomeEligible, type AuthUserLike } from "@/server/email/session-events";

/** Doble del registro con la misma semántica que email_log_claim (clave única por titular, ventana y tipos «silenciadores»). */
function memoryStore(clock: () => Date) {
  const rows: { id: string; userId: string; kind: string; key: string; status: string; attempts: number; createdAt: number }[] = [];
  const store: EmailLogStore = {
    async claim(req: ClaimRequest) {
      const hit = rows.find((r) => r.userId === req.userId && r.key === req.dedupeKey);
      if (hit) {
        if (hit.status === "failed" && hit.attempts < 3) {
          hit.status = "pending";
          hit.attempts++;
          return { id: hit.id, outcome: "claimed", attempts: hit.attempts };
        }
        return { id: hit.id, outcome: "duplicate", attempts: hit.attempts };
      }
      const now = clock().getTime();
      const quiet = req.quietKinds ?? [req.kind];
      const id = `row-${rows.length + 1}`;
      if (req.windowSeconds && rows.some((r) => r.userId === req.userId && quiet.includes(r.kind as never) && ["pending", "sent"].includes(r.status) && r.createdAt > now - req.windowSeconds! * 1000)) {
        rows.push({ id, userId: req.userId, kind: req.kind, key: req.dedupeKey, status: "suppressed", attempts: 0, createdAt: now });
        return { id, outcome: "suppressed", attempts: 0 };
      }
      rows.push({ id, userId: req.userId, kind: req.kind, key: req.dedupeKey, status: "pending", attempts: 1, createdAt: now });
      return { id, outcome: "claimed", attempts: 1 };
    },
    async finish(id, result) {
      rows.find((r) => r.id === id)!.status = result.status;
    },
  };
  return { store, rows };
}

function setup(opts: { configured?: boolean; send?: SendResult } = {}) {
  let now = new Date("2026-12-03T10:00:00Z");
  const clock = () => now;
  const { store, rows } = memoryStore(clock);
  const sent: OutgoingEmail[] = [];
  const deps: DeliverDeps = {
    store,
    isConfigured: () => opts.configured ?? true,
    send: vi.fn(async (m: OutgoingEmail): Promise<SendResult> => {
      sent.push(m);
      return opts.send ?? { status: "sent", id: `re_${sent.length}` };
    }),
    log: () => {},
  };
  return { deps, rows, sent, clock, advance: (ms: number) => (now = new Date(now.getTime() + ms)) };
}

const T0 = Date.parse("2026-12-03T10:00:00Z") / 1000;
const SESSION_A = "11111111-1111-4111-8111-111111111111";
const SESSION_B = "22222222-2222-4222-8222-222222222222";
const user = (over: Partial<AuthUserLike> = {}): AuthUserLike => ({
  id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  email: "ana@ejemplo.es",
  created_at: "2025-01-01T00:00:00Z",
  updated_at: "2026-12-03T09:59:00Z",
  app_metadata: { provider: "email" },
  user_metadata: {},
  factors: [],
  ...over,
});

describe("bienvenida", () => {
  it("una sola vez por titular aunque se pida varias veces (aceptar condiciones, layout, doble pestaña)", async () => {
    const { deps, sent } = setup();
    const u = user({ created_at: "2026-12-03T09:00:00Z" });
    expect(await sendWelcome(deps, u)).toBe("sent");
    expect(await sendWelcome(deps, u)).toBe("duplicate");
    expect(await processSessionEmails(deps, { user: u, sessionId: SESSION_A, amr: [], userAgent: null }, new Date("2026-12-03T10:00:00Z"))).toEqual({ welcome: "duplicate" });
    expect(sent).toHaveLength(1);
    expect(sent[0]!.subject).toBe("Te damos la bienvenida a Asesoría Fiscal Digital");
    expect(sent[0]!.idempotencyKey).toMatch(/^afd-row-1-1$/);
  });

  it("no se envía a cuentas que ya existían (más de 7 días)", () => {
    expect(welcomeEligible(user({ created_at: "2026-11-20T00:00:00Z" }), new Date("2026-12-03T10:00:00Z"))).toBe(false);
    expect(welcomeEligible(user({ created_at: "2026-12-01T00:00:00Z" }), new Date("2026-12-03T10:00:00Z"))).toBe(true);
  });

  it("si el envío falla, se puede reintentar (y sigue saliendo una sola vez)", async () => {
    const s = setup({ send: { status: "failed", reason: "http", httpStatus: 500 } });
    const u = user({ created_at: "2026-12-03T09:00:00Z" });
    expect(await sendWelcome(s.deps, u)).toBe("failed");
    s.deps.send = vi.fn(async () => ({ status: "sent", id: "re_ok" }) as SendResult);
    expect(await sendWelcome(s.deps, u)).toBe("sent");
    expect(await sendWelcome(s.deps, u)).toBe("duplicate");
    expect(s.deps.send).toHaveBeenCalledTimes(1);
  });
});

describe("aviso de inicio de sesión", () => {
  it("uno por sesión nueva y como mucho uno cada 10 minutos por titular", async () => {
    const s = setup();
    const u = user();
    const amr = [{ method: "password", timestamp: T0 - 30 }];
    const ua = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
    expect(await processSessionEmails(s.deps, { user: u, sessionId: SESSION_A, amr, userAgent: ua }, s.clock())).toEqual({ login: "sent" });
    // La misma sesión en otra página: nada.
    expect(await processSessionEmails(s.deps, { user: u, sessionId: SESSION_A, amr, userAgent: ua }, s.clock())).toEqual({ login: "duplicate" });
    // Otra sesión 5 minutos después: suprimido por el límite.
    s.advance(5 * 60_000);
    expect(await processSessionEmails(s.deps, { user: u, sessionId: SESSION_B, amr: [{ method: "oauth", timestamp: T0 + 290 }], userAgent: ua }, s.clock())).toEqual({ login: "suppressed" });
    // Pasada la ventana, una sesión nueva vuelve a avisar.
    s.advance(6 * 60_000);
    const SESSION_C = "33333333-3333-4333-8333-333333333333";
    expect(await processSessionEmails(s.deps, { user: u, sessionId: SESSION_C, amr: [{ method: "password", timestamp: T0 + 650 }], userAgent: ua }, s.clock())).toEqual({ login: "sent" });
    expect(s.sent).toHaveLength(2);
    expect(s.sent[0]!.text).toContain("Chrome en Windows (aproximado)");
    expect(s.sent[0]!.text).toContain("3 de diciembre de 2026, 10:59 (hora de Madrid)");
    expect(s.sent[0]!.text).not.toMatch(/\d+\.\d+\.\d+\.\d+/); // ninguna IP
  });

  it("no avisa de sesiones antiguas (p. ej. tras un despliegue) ni sin session_id", () => {
    const now = new Date(T0 * 1000);
    expect(loginEvent(SESSION_A, [{ method: "password", timestamp: T0 - 16 * 60 }], user(), now)).toBeNull();
    expect(loginEvent("no-uuid", [{ method: "password", timestamp: T0 }], user(), now)).toBeNull();
    expect(loginEvent(SESSION_A, "x", user(), now)).toBeNull();
  });

  it("Google se identifica por el proveedor; con segundo factor, cuenta el primer factor", () => {
    const now = new Date(T0 * 1000);
    expect(loginEvent(SESSION_A, [{ method: "oauth", timestamp: T0 }], user({ app_metadata: { provider: "google" } }), now)?.method).toBe("google");
    const ev = loginEvent(SESSION_A, [{ method: "totp", timestamp: T0 }, { method: "password", timestamp: T0 - 60 }], user(), now);
    expect(ev?.method).toBe("password");
  });

  it("una cuenta nueva recibe la bienvenida y no, además, el aviso de inicio de sesión", async () => {
    const s = setup();
    const u = user({ created_at: "2026-12-03T09:58:00Z" });
    expect(await processSessionEmails(s.deps, { user: u, sessionId: SESSION_A, amr: [{ method: "oauth", timestamp: T0 }], userAgent: null }, s.clock())).toEqual({ welcome: "sent", login: "suppressed" });
    expect(s.sent.map((m) => m.kind)).toEqual(["welcome"]);
  });
});

describe("sin configuración o con fallos, nunca rompe el flujo", () => {
  it("sin RESEND_API_KEY: no reserva, no envía y no lanza", async () => {
    const s = setup({ configured: false });
    const claim = vi.spyOn(s.deps.store!, "claim");
    expect(await processSessionEmails(s.deps, { user: user({ created_at: "2026-12-03T09:00:00Z" }), sessionId: SESSION_A, amr: [{ method: "password", timestamp: T0 }], userAgent: null }, s.clock())).toEqual({ welcome: "disabled", login: "disabled" });
    expect(claim).not.toHaveBeenCalled();
    expect(s.sent).toHaveLength(0);
  });

  it("sin registro (falta la clave de servicio) no envía", async () => {
    const s = setup();
    expect(await sendWelcome({ ...s.deps, store: null }, user({ created_at: "2026-12-03T09:00:00Z" }))).toBe("disabled");
    expect(s.sent).toHaveLength(0);
  });

  it("si el registro falla, devuelve 'failed' sin lanzar ni registrar datos personales", async () => {
    const logs: string[] = [];
    const deps: DeliverDeps = {
      isConfigured: () => true,
      store: { claim: async () => Promise.reject(new Error("ana@ejemplo.es")), finish: async () => {} },
      send: vi.fn(),
      log: (e, d) => logs.push(JSON.stringify({ e, ...d })),
    };
    await expect(deliverAccountEmail(deps, { userId: "u", to: "ana@ejemplo.es", kind: "welcome", dedupeKey: "welcome", render: () => ({ subject: "s", html: "h", text: "t" }) })).resolves.toBe("failed");
    expect(logs.join()).not.toContain("ana@ejemplo.es");
    expect(deps.send).not.toHaveBeenCalled();
  });

  it("sin correo en la cuenta no hace nada", async () => {
    const s = setup();
    expect(await sendWelcome(s.deps, user({ email: null, created_at: "2026-12-03T09:00:00Z" }))).toBe("skipped");
  });
});

describe("avisos de seguridad comprobados en el servidor", () => {
  it("contraseña: solo si Auth refleja un cambio reciente; una vez por cambio", async () => {
    const s = setup();
    expect(await processPasswordChanged(s.deps, user({ updated_at: "2026-12-01T00:00:00Z" }), s.clock())).toBeNull();
    expect(await processPasswordChanged(s.deps, user(), s.clock())).toBe("sent");
    expect(await processPasswordChanged(s.deps, user(), s.clock())).toBe("duplicate");
    expect(s.sent[0]!.subject).toBe("Tu contraseña se ha cambiado");
  });

  it("2FA activada: hay un factor TOTP verificado reciente; desactivada: sin factor y con totp en la sesión", async () => {
    const now = new Date("2026-12-03T10:00:00Z");
    const factor = { id: "f1", factor_type: "totp", status: "verified", created_at: "2026-12-03T09:58:00Z", updated_at: "2026-12-03T09:59:00Z" };
    expect(mfaChange(user({ factors: [factor] }), [], null, now)).toEqual({ kind: "mfa_enabled", dedupeKey: "mfa_enabled:f1" });
    expect(mfaChange(user({ factors: [{ ...factor, created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z" }] }), [], null, now)).toBeNull();
    const removed = "44444444-4444-4444-8444-444444444444";
    expect(mfaChange(user(), [{ method: "totp", timestamp: T0 - 60 }], removed, now)).toEqual({ kind: "mfa_disabled", dedupeKey: `mfa_disabled:${removed}` });
    // Sin segundo factor en la sesión no se pudo retirar ninguno: no se avisa.
    expect(mfaChange(user(), [{ method: "password", timestamp: T0 - 60 }], removed, now)).toBeNull();
    expect(mfaChange(user(), [{ method: "totp", timestamp: T0 - 60 }], "<script>", now)).toBeNull();

    const s = setup();
    expect(await processMfaChange(s.deps, user({ factors: [factor] }), [], null, now)).toBe("sent");
    expect(await processMfaChange(s.deps, user({ factors: [factor] }), [], null, now)).toBe("duplicate");
    expect(s.sent[0]!.subject).toBe("Verificación en dos pasos activada");
  });
});
