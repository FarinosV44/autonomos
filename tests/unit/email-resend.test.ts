import { describe, expect, it, vi } from "vitest";
import { DEFAULT_EMAIL_FROM, DEFAULT_REPLY_TO, RESEND_ENDPOINT, isValidSender, sendEmail, senderConfig } from "@/server/email/resend";

// Clave ficticia de prueba: nunca una real.
const FAKE_KEY = "re_test_" + "x".repeat(20);
const msg = { to: "ana@ejemplo.es", subject: "Nuevo inicio de sesión en tu cuenta", html: "<p>h</p>", text: "t", kind: "login_alert", idempotencyKey: "afd-1-1" };

function okFetch(id = "4ef9a417-02e9-4d39-ad75-9611e0fcc33c") {
  return vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => new Response(JSON.stringify({ id }), { status: 200, headers: { "content-type": "application/json" } }));
}

describe("envío por la API de Resend", () => {
  it("sin RESEND_API_KEY no llama a la red, no lanza y registra sin datos personales", async () => {
    const fetch = okFetch();
    const logs: string[] = [];
    const r = await sendEmail(msg, { fetch: fetch as unknown as typeof globalThis.fetch, env: {}, log: (e, d) => logs.push(JSON.stringify({ e, ...d })) });
    expect(r).toEqual({ status: "disabled" });
    expect(fetch).not.toHaveBeenCalled();
    expect(logs.join()).not.toContain("ana@ejemplo.es");
    expect(logs.join()).toContain("email_disabled");
  });

  it("el cuerpo lleva from, reply_to, to, subject, html, text y la etiqueta; cabeceras de autorización e idempotencia", async () => {
    const fetch = okFetch();
    const logs: string[] = [];
    const r = await sendEmail(msg, { fetch: fetch as unknown as typeof globalThis.fetch, env: { RESEND_API_KEY: FAKE_KEY }, log: (e, d) => logs.push(JSON.stringify({ e, ...d })) });
    expect(r).toEqual({ status: "sent", id: "4ef9a417-02e9-4d39-ad75-9611e0fcc33c" });
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe(RESEND_ENDPOINT);
    expect(init!.method).toBe("POST");
    const h = init!.headers as Record<string, string>;
    expect(h.authorization).toBe(`Bearer ${FAKE_KEY}`);
    expect(h["idempotency-key"]).toBe("afd-1-1");
    const body = JSON.parse(init!.body as string);
    expect(body).toEqual({
      from: DEFAULT_EMAIL_FROM,
      to: ["ana@ejemplo.es"],
      reply_to: DEFAULT_REPLY_TO,
      subject: "Nuevo inicio de sesión en tu cuenta",
      html: "<p>h</p>",
      text: "t",
      tags: [{ name: "kind", value: "login_alert" }],
    });
    expect(DEFAULT_EMAIL_FROM).toBe("Asesoría Fiscal Digital <notificaciones@asesoriafiscaldigital.es>");
    expect(DEFAULT_REPLY_TO).toBe("comercial@asesoriafiscaldigital.es");
    // Ni la clave ni el destinatario aparecen en los registros.
    expect(logs.join()).not.toContain(FAKE_KEY);
    expect(logs.join()).not.toContain("ana@ejemplo.es");
  });

  it("EMAIL_FROM y EMAIL_REPLY_TO configurables; si no son válidos (p. ej. con salto de línea), los de por defecto", () => {
    expect(senderConfig({ EMAIL_FROM: "Avisos AFD <avisos@asesoriafiscaldigital.es>", EMAIL_REPLY_TO: "hola@asesoriafiscaldigital.es" })).toEqual({ from: "Avisos AFD <avisos@asesoriafiscaldigital.es>", replyTo: "hola@asesoriafiscaldigital.es" });
    expect(senderConfig({ EMAIL_FROM: "X <a@b.es>\r\nBcc: c@d.es", EMAIL_REPLY_TO: "no es correo" })).toEqual({ from: DEFAULT_EMAIL_FROM, replyTo: DEFAULT_REPLY_TO });
    expect(isValidSender(DEFAULT_EMAIL_FROM)).toBe(true);
  });

  it("error HTTP, red caída o plazo agotado: 'failed', sin lanzar y sin registrar el cuerpo de error", async () => {
    const logs: string[] = [];
    const log = (e: string, d: Record<string, unknown>) => logs.push(JSON.stringify({ e, ...d }));
    const http = vi.fn(async () => new Response(JSON.stringify({ message: "ana@ejemplo.es no válido" }), { status: 422 }));
    expect(await sendEmail(msg, { fetch: http as unknown as typeof fetch, env: { RESEND_API_KEY: FAKE_KEY }, log })).toEqual({ status: "failed", reason: "http", httpStatus: 422 });
    const down = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    expect(await sendEmail(msg, { fetch: down as unknown as typeof fetch, env: { RESEND_API_KEY: FAKE_KEY }, log })).toEqual({ status: "failed", reason: "network" });
    const slow = vi.fn((_u: unknown, init?: RequestInit) => new Promise<Response>((_, rej) => init!.signal!.addEventListener("abort", () => rej(init!.signal!.reason))));
    expect(await sendEmail(msg, { fetch: slow as unknown as typeof fetch, env: { RESEND_API_KEY: FAKE_KEY }, log, timeoutMs: 20 })).toEqual({ status: "failed", reason: "timeout" });
    expect(logs.join()).not.toContain("ana@ejemplo.es");
  });

  it("rechaza un destinatario o asunto que permitiría inyectar cabeceras", async () => {
    const fetch = okFetch();
    const env = { RESEND_API_KEY: FAKE_KEY };
    expect((await sendEmail({ ...msg, to: "a@b.es\r\nBcc: x@y.es" }, { fetch: fetch as unknown as typeof globalThis.fetch, env, log: () => {} })).status).toBe("failed");
    expect((await sendEmail({ ...msg, subject: "Hola\nBcc: x" }, { fetch: fetch as unknown as typeof globalThis.fetch, env, log: () => {} })).status).toBe("failed");
    expect(fetch).not.toHaveBeenCalled();
  });
});
