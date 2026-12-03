import { describe, expect, it, vi } from "vitest";
import { PRIVACY_POLICY_VERSION } from "@/content/site";
import { validateNewPassword } from "@/lib/form-validation";
import {
  ACCESS_MIN_RESPONSE_MS,
  confirmLink,
  ipLimitKey,
  limitEmailKey,
  requestPasswordResetCore,
  signUpWithEmailCore,
  type AccessDeps,
  type AdminLinkApi,
} from "@/server/auth/email-access";
import { failOpenStore, type DeliverRequest, type EmailLogStore } from "@/server/email/deliver";

const SITE = "https://asesoriafiscaldigital.es";
const PW = "una frase larga y segura";
const HASH = "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c";

type LinkReply = Awaited<ReturnType<AdminLinkApi["generateLink"]>>;
const ok = (user: Record<string, unknown> = { id: "user-1", email_confirmed_at: null }): LinkReply =>
  ({ data: { properties: { hashed_token: HASH }, user }, error: null }) as LinkReply;
const fail = (code: string, status = 422, message = code): LinkReply => ({ data: { properties: null, user: null }, error: { code, status, message } });

/** Dobles: admin (generateLink, updateUserById), cola de correos, límites, reloj y espera. */
function setup(
  opts: {
    admin?: boolean;
    link?: LinkReply | (() => Promise<LinkReply>);
    update?: { error: { message: string } | null };
    allow?: (scope: string, key: string) => boolean;
    elapsed?: number;
    ip?: string;
  } = {},
) {
  let clock = 1_000_000;
  const queued: DeliverRequest[] = [];
  const events: string[] = [];
  const order: string[] = [];
  const generateLink = vi.fn(async () => {
    order.push("generateLink");
    clock += opts.elapsed ?? 100;
    const l = opts.link ?? ok();
    return typeof l === "function" ? l() : l;
  });
  const updateUserById = vi.fn(async () => {
    order.push("updateUserById");
    return opts.update ?? { error: null };
  });
  const sleep = vi.fn(async (ms: number) => {
    clock += ms;
  });
  const allowCalls: string[] = [];
  const deps: AccessDeps = {
    admin: opts.admin === false ? null : ({ generateLink, updateUserById } as unknown as AdminLinkApi),
    queueEmail: (req) => {
      order.push("queue");
      queued.push(req);
    },
    allow: (scope, key) => {
      allowCalls.push(`${scope}:${key}`);
      return opts.allow ? opts.allow(scope, key) : true;
    },
    ip: opts.ip ?? "203.0.113.7",
    siteUrl: SITE,
    now: () => clock,
    sleep,
    log: (e) => void events.push(e),
  };
  return { deps, queued, generateLink, updateUserById, sleep, allowCalls, events, order, elapsed: () => clock - 1_000_000 };
}

const signup = (over: Record<string, unknown> = {}) => ({ email: "Ana@Example.com ", password: PW, consent: true, ...over });

describe("confirmLink", () => {
  it("enlace propio a /auth/confirm/ con token_hash, tipo y next saneado", () => {
    const u = new URL(confirmLink(SITE, HASH, "signup", "/app/bienvenida/"));
    expect(u.origin + u.pathname).toBe(`${SITE}/auth/confirm/`);
    expect(u.searchParams.get("token_hash")).toBe(HASH);
    expect(u.searchParams.get("type")).toBe("signup");
    expect(u.searchParams.get("next")).toBe("/app/bienvenida/");
  });
  it.each(["https://evil.example/", "//evil.example/", "/\\evil.example", "javascript:alert(1)"])("next externo %s → /app/", (next) => {
    expect(new URL(confirmLink(SITE, HASH, "recovery", next)).searchParams.get("next")).toBe("/app/");
  });
  it("origen no válido → dominio de producción", () => {
    expect(confirmLink("javascript:alert(1)", HASH, "signup", "/app/")).toMatch(/^https:\/\/asesoriafiscaldigital\.es\/auth\/confirm\//);
  });
});

describe("política de contraseña local (la misma que el formulario y que Supabase)", () => {
  it("más de 72 bytes en UTF-8 → error, aunque tenga menos de 72 caracteres", () => {
    expect(validateNewPassword("a".repeat(72))).toBeNull();
    expect(validateNewPassword("a".repeat(73))).toMatch(/72/);
    expect(validateNewPassword("ñ".repeat(37))).toMatch(/72/); // 74 bytes
  });
  it("una contraseña de 80 caracteres se rechaza ANTES de llamar a Supabase (no depende de si el correo existe)", async () => {
    const f = setup();
    expect(await signUpWithEmailCore(f.deps, signup({ password: "x".repeat(80) }))).toMatchObject({ ok: false, field: "password" });
    expect(f.generateLink).not.toHaveBeenCalled();
  });
});

describe("registro con Resend (generateLink + nuestro correo)", () => {
  it("crea el usuario con generateLink (signup, contraseña, metadatos de consentimiento) y encola la confirmación con token_hash", async () => {
    const f = setup();
    expect(await signUpWithEmailCore(f.deps, signup())).toEqual({ ok: true });
    expect(f.generateLink).toHaveBeenCalledWith({
      type: "signup",
      email: "Ana@Example.com",
      password: PW,
      options: { data: { privacy_accepted: true, privacy_policy_version: PRIVACY_POLICY_VERSION }, redirectTo: `${SITE}/auth/callback/?next=%2Fapp%2Fbienvenida%2F` },
    });
    expect(f.queued).toHaveLength(1);
    const q = f.queued[0]!;
    expect(q).toMatchObject({ userId: "user-1", kind: "auth_signup", to: "Ana@Example.com" });
    expect(q.dedupeKey).toMatch(/^auth_signup:[0-9a-f-]{36}$/);
    expect(q.dedupeKey).not.toContain(HASH);
    const mail = q.render({ at: new Date() });
    const link = `${SITE}/auth/confirm/?token_hash=${HASH}&type=signup&next=%2Fapp%2Fbienvenida%2F`;
    expect(mail.text).toContain(link);
    expect(mail.html).toContain(link.replaceAll("&", "&amp;"));
    expect(mail.subject).toBe("Confirma tu correo en Asesoría Fiscal Digital");
    expect(mail.html).not.toContain("{{");
  });

  it("usuario existente SIN confirmar (pre-registro): se fija la contraseña del nuevo registro antes de enviar", async () => {
    const f = setup({ link: ok({ id: "user-9", email_confirmed_at: null }) });
    expect(await signUpWithEmailCore(f.deps, signup())).toEqual({ ok: true });
    expect(f.updateUserById).toHaveBeenCalledWith("user-9", { password: PW });
    expect(f.order).toEqual(["generateLink", "updateUserById", "queue"]);
  });

  it("nunca toca la contraseña de un usuario confirmado", async () => {
    const f = setup({ link: ok({ id: "user-9", email_confirmed_at: "2026-11-01T00:00:00Z" }) });
    await signUpWithEmailCore(f.deps, signup());
    expect(f.updateUserById).not.toHaveBeenCalled();
    const g = setup({ link: fail("email_exists") });
    await signUpWithEmailCore(g.deps, signup());
    expect(g.updateUserById).not.toHaveBeenCalled();
  });

  it("si no se puede fijar la contraseña, no se envía el enlace", async () => {
    const f = setup({ update: { error: { message: "x" } } });
    expect((await signUpWithEmailCore(f.deps, signup())).ok).toBe(false);
    expect(f.queued).toHaveLength(0);
  });

  it("contraseña rechazada al fijarla en una cuenta sin confirmar (p. ej. filtrada): misma respuesta que un alta nueva, sin correo", async () => {
    const f = setup({ update: { error: { message: "Password is known to be weak", code: "weak_password" } as { message: string } } });
    expect(await signUpWithEmailCore(f.deps, signup())).toEqual({ ok: true });
    expect(f.queued).toHaveLength(0);
  });

  it("invitación pendiente: no se cambia su contraseña ni se envía enlace de alta, con la misma respuesta", async () => {
    const f = setup({ link: ok({ id: "user-7", email_confirmed_at: null, invited_at: "2026-11-30T00:00:00Z" }) });
    expect(await signUpWithEmailCore(f.deps, signup())).toEqual({ ok: true });
    expect(f.updateUserById).not.toHaveBeenCalled();
    expect(f.queued).toHaveLength(0);
  });

  it("correo ya registrado y confirmado: misma respuesta, sin correo y tiempo mínimo igual", async () => {
    const nuevo = setup({ elapsed: 300 });
    const existe = setup({ link: fail("email_exists"), elapsed: 20 });
    const a = await signUpWithEmailCore(nuevo.deps, signup());
    const b = await signUpWithEmailCore(existe.deps, signup());
    expect(b).toEqual(a);
    expect(existe.queued).toHaveLength(0);
    expect(nuevo.elapsed()).toBe(ACCESS_MIN_RESPONSE_MS);
    expect(existe.elapsed()).toBe(ACCESS_MIN_RESPONSE_MS);
  });

  it("también con el mensaje antiguo «already registered»", async () => {
    const f = setup({ link: fail("", 422, "A user with this email address has already been registered") });
    expect(await signUpWithEmailCore(f.deps, signup())).toEqual({ ok: true });
    expect(f.queued).toHaveLength(0);
  });

  it.each(["weak_password", "validation_failed"])("%s de generateLink (solo se comprueba con correos nuevos) → la MISMA respuesta y tiempo que un alta, sin correo", async (code) => {
    const f = setup({ link: fail(code), elapsed: 30 });
    expect(await signUpWithEmailCore(f.deps, signup())).toEqual({ ok: true });
    expect(f.queued).toHaveLength(0);
    expect(f.elapsed()).toBe(ACCESS_MIN_RESPONSE_MS);
  });

  it("Supabase caído o respuesta sin token → error genérico, nada encolado", async () => {
    for (const link of [fail("unexpected_failure", 500), ok({ id: "" }), () => Promise.reject(new Error("red"))]) {
      const f = setup({ link: link as never });
      const r = await signUpWithEmailCore(f.deps, signup());
      expect(r.ok).toBe(false);
      expect(f.queued).toHaveLength(0);
    }
  });

  it("reenviar (resend: true) vuelve a pedir el enlace de alta y encola otro correo", async () => {
    const f = setup();
    expect(await signUpWithEmailCore(f.deps, signup({ resend: true }))).toEqual({ ok: true });
    expect(f.generateLink).toHaveBeenCalledTimes(1);
    expect(f.queued[0]!.kind).toBe("auth_signup");
  });
});

describe("registro: validación en el servidor (mismas reglas que el formulario)", () => {
  it.each([
    [{ email: "no-es-correo" }, "email"],
    [{ email: 42 }, "email"],
    [{ password: "corta" }, "password"],
    [{ password: null }, "password"],
    [{ password: "x".repeat(201) }, "password"],
    [{ consent: false }, "consent"],
    [{ consent: "true" }, "consent"],
  ])("%j → error en %s y no llama a Supabase", async (over, field) => {
    const f = setup();
    expect(await signUpWithEmailCore(f.deps, signup(over))).toMatchObject({ ok: false, field });
    expect(f.generateLink).not.toHaveBeenCalled();
    expect(f.allowCalls).toEqual([]);
  });
  it("entrada que no es un objeto → error sin llamar a nada", async () => {
    const f = setup();
    expect((await signUpWithEmailCore(f.deps, "x")).ok).toBe(false);
    expect(f.generateLink).not.toHaveBeenCalled();
  });
});

describe("límites", () => {
  it("claves: IP, correo normalizado por operación y tope global", async () => {
    const f = setup();
    await signUpWithEmailCore(f.deps, signup());
    expect(f.allowCalls).toEqual(["ip:203.0.113.7", "email:signup:ana@example.com", "global:access"]);
    const g = setup();
    await requestPasswordResetCore(g.deps, { email: " ANA@example.com" });
    expect(g.allowCalls).toEqual(["ip:203.0.113.7", "email:recovery:ana@example.com", "global:access"]);
  });

  it("IPv6 agrupada por /48", () => {
    expect(ipLimitKey("2001:db8:aa:bb::/64")).toBe("2001:db8:aa::/48");
    expect(ipLimitKey("203.0.113.7")).toBe("203.0.113.7");
  });

  it("correo normalizado solo para la clave: sin +alias; en gmail/googlemail, sin puntos", () => {
    expect(limitEmailKey("Ana.Perez+promo@GoogleMail.com")).toBe("anaperez@gmail.com");
    expect(limitEmailKey("a.n.a@gmail.com")).toBe("ana@gmail.com");
    expect(limitEmailKey("ana.perez+x@empresa.es")).toBe("ana.perez@empresa.es");
  });

  it("alias de un mismo buzón comparten el límite por dirección", async () => {
    const f = setup();
    await requestPasswordResetCore(f.deps, { email: "ana.perez+1@gmail.com" });
    await requestPasswordResetCore(f.deps, { email: "anaperez+2@gmail.com" });
    expect(f.allowCalls.filter((c) => c.startsWith("email:"))).toEqual(["email:recovery:anaperez@gmail.com", "email:recovery:anaperez@gmail.com"]);
  });

  it.each(["unknown", "invalid"])("sin IP fiable (%s): no se usa una clave de IP compartida, sino un límite más estricto por correo", async (ip) => {
    const f = setup({ ip });
    await signUpWithEmailCore(f.deps, signup());
    expect(f.allowCalls).toEqual(["email_strict:signup:ana@example.com", "global:access"]);
  });

  it.each(["ip", "email", "email_strict"])("límite de %s superado → «demasiados intentos», sin llamar a Supabase", async (scope) => {
    const ip = scope === "email_strict" ? "unknown" : "203.0.113.7";
    const f = setup({ ip, allow: (s) => s !== scope });
    expect(await signUpWithEmailCore(f.deps, signup())).toMatchObject({ ok: false, message: expect.stringMatching(/demasiados/i) });
    expect(f.generateLink).not.toHaveBeenCalled();
    const g = setup({ ip, allow: (s) => s !== scope });
    expect(await requestPasswordResetCore(g.deps, { email: "ana@example.com" })).toMatchObject({ ok: false, message: expect.stringMatching(/demasiados/i) });
    expect(g.generateLink).not.toHaveBeenCalled();
  });

  it("tope global superado (falla cerrado): misma respuesta y tiempo, sin llamar a Supabase ni enviar, con registro", async () => {
    for (const run of [(d: AccessDeps) => signUpWithEmailCore(d, signup()), (d: AccessDeps) => requestPasswordResetCore(d, { email: "ana@example.com" })]) {
      const f = setup({ allow: (s) => s !== "global" });
      expect(await run(f.deps)).toEqual({ ok: true });
      expect(f.generateLink).not.toHaveBeenCalled();
      expect(f.queued).toHaveLength(0);
      expect(f.events).toContain("auth_access_global_limit");
      expect(f.elapsed()).toBe(ACCESS_MIN_RESPONSE_MS);
    }
  });
});

describe("restablecer contraseña con Resend", () => {
  it("generateLink(recovery) y nuestro correo con /auth/confirm/?type=recovery&next=/app/nueva-contrasena/", async () => {
    const f = setup();
    expect(await requestPasswordResetCore(f.deps, { email: "ana@example.com" })).toEqual({ ok: true });
    expect(f.generateLink).toHaveBeenCalledWith({ type: "recovery", email: "ana@example.com", options: { redirectTo: `${SITE}/auth/callback/?next=%2Fapp%2Fnueva-contrasena%2F` } });
    expect(f.updateUserById).not.toHaveBeenCalled();
    expect(f.queued).toHaveLength(1);
    expect(f.queued[0]).toMatchObject({ userId: "user-1", kind: "auth_recovery", to: "ana@example.com" });
    const mail = f.queued[0]!.render({ at: new Date() });
    expect(mail.text).toContain(`${SITE}/auth/confirm/?token_hash=${HASH}&type=recovery&next=%2Fapp%2Fnueva-contrasena%2F`);
    expect(mail.text).toContain("ana@example.com");
    expect(mail.subject).toBe("Crea una contraseña nueva");
  });

  it("respuesta idéntica (y mismo tiempo mínimo) exista o no la cuenta, o si Supabase falla", async () => {
    const results = [];
    for (const link of [ok(), fail("user_not_found", 404), fail("unexpected_failure", 500), () => Promise.reject(new Error("red"))] as const) {
      const f = setup({ link: link as never, elapsed: 50 });
      results.push(await requestPasswordResetCore(f.deps, { email: "ana@example.com" }));
      expect(f.elapsed()).toBe(ACCESS_MIN_RESPONSE_MS);
    }
    expect(new Set(results.map((r) => JSON.stringify(r)))).toEqual(new Set([JSON.stringify({ ok: true })]));
  });

  it("correo mal escrito → error en el campo, sin llamar a nada", async () => {
    const f = setup();
    expect(await requestPasswordResetCore(f.deps, { email: "ana" })).toMatchObject({ ok: false, field: "email" });
    expect(f.generateLink).not.toHaveBeenCalled();
  });
});

describe("failOpenStore: el correo de acceso sale aunque email_log no responda (el tope global sigue aplicándose antes)", () => {
  it("si la reserva falla, se reserva sin registro (claimed) y finish no lanza", async () => {
    const events: string[] = [];
    const broken: EmailLogStore = {
      claim: async () => {
        throw new Error("email_log_claim");
      },
      finish: async () => {
        throw new Error("email_log_finish");
      },
    };
    const store = failOpenStore(broken, () => "id-1", (e) => void events.push(e));
    const c = await store.claim({ userId: "u", kind: "auth_signup", dedupeKey: "k" });
    expect(c).toMatchObject({ id: "id-1", outcome: "claimed" });
    await expect(store.finish("id-1", { status: "failed" })).resolves.toBeUndefined();
    expect(events).toEqual(["email_log_unavailable"]);
  });
  it("si la reserva responde, se respeta (duplicate/suppressed no envían)", async () => {
    const ok: EmailLogStore = { claim: async () => ({ id: "r", outcome: "suppressed", attempts: 0, createdAt: new Date() }), finish: async () => {} };
    expect((await failOpenStore(ok, () => "x").claim({ userId: "u", kind: "auth_recovery", dedupeKey: "k" })).outcome).toBe("suppressed");
  });
});

describe("sin modo Resend (sin RESEND_API_KEY o sin clave de servicio)", () => {
  it("las acciones no llaman a nada y dicen «no disponible»: el formulario usa Supabase desde el navegador, como antes", async () => {
    const f = setup({ admin: false });
    expect(await signUpWithEmailCore(f.deps, signup())).toMatchObject({ ok: false, message: expect.stringMatching(/no está disponible/) });
    expect(await requestPasswordResetCore(f.deps, { email: "ana@example.com" })).toMatchObject({ ok: false, message: expect.stringMatching(/no está disponible/) });
    expect(f.allowCalls).toEqual([]);
  });
});
