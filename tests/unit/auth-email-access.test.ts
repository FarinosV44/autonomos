import { describe, expect, it, vi } from "vitest";
import { PRIVACY_POLICY_VERSION } from "@/content/site";
import {
  ACCESS_MIN_RESPONSE_MS,
  confirmLink,
  requestPasswordResetCore,
  signUpWithEmailCore,
  type AccessDeps,
  type AdminLinkApi,
  type SessionAuthApi,
} from "@/server/auth/email-access";
import { failOpenStore, type DeliverRequest, type EmailLogStore } from "@/server/email/deliver";

const SITE = "https://asesoriafiscaldigital.es";
const PW = "una frase larga y segura";
const HASH = "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c";

type LinkReply = Awaited<ReturnType<AdminLinkApi["generateLink"]>>;
const ok = (id = "user-1"): LinkReply => ({ data: { properties: { hashed_token: HASH }, user: { id } }, error: null });
const fail = (code: string, status = 422, message = code): LinkReply => ({ data: { properties: null, user: null }, error: { code, status, message } });

/** Dobles: admin (generateLink), sesión (modo Supabase), cola de correos, límites, reloj y espera. */
function setup(opts: { mode?: "resend" | "supabase" | "none"; link?: LinkReply | (() => Promise<LinkReply>); sessionError?: { message: string; code?: string } | null; allow?: (scope: string, key: string) => boolean; elapsed?: number } = {}) {
  const mode = opts.mode ?? "resend";
  let clock = 1_000_000;
  const queued: DeliverRequest[] = [];
  const generateLink = vi.fn(async () => {
    clock += opts.elapsed ?? 100;
    const l = opts.link ?? ok();
    return typeof l === "function" ? l() : l;
  });
  const session: SessionAuthApi = {
    signUp: vi.fn(async () => ({ error: opts.sessionError ?? null })),
    resend: vi.fn(async () => ({ error: opts.sessionError ?? null })),
    resetPasswordForEmail: vi.fn(async () => ({ error: opts.sessionError ?? null })),
  };
  const sleep = vi.fn(async (ms: number) => {
    clock += ms;
  });
  const allowCalls: string[] = [];
  const deps: AccessDeps = {
    admin: mode === "resend" ? ({ generateLink } as AdminLinkApi) : null,
    session: mode === "none" ? null : session,
    queueEmail: (req) => void queued.push(req),
    allow: (scope, key) => {
      allowCalls.push(`${scope}:${key}`);
      return opts.allow ? opts.allow(scope, key) : true;
    },
    ip: "203.0.113.7",
    siteUrl: SITE,
    now: () => clock,
    sleep,
    log: () => {},
  };
  return { deps, queued, generateLink, session, sleep, allowCalls, elapsed: () => clock - 1_000_000 };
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
    expect(f.session.signUp).not.toHaveBeenCalled();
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

  it("contraseña rechazada por Supabase → error en el campo de contraseña", async () => {
    const f = setup({ link: fail("weak_password") });
    expect(await signUpWithEmailCore(f.deps, signup())).toMatchObject({ ok: false, field: "password" });
  });

  it("Supabase caído o respuesta sin token → error genérico, nada encolado", async () => {
    for (const link of [fail("unexpected_failure", 500), { data: { properties: { hashed_token: "" }, user: { id: "u" } }, error: null } as LinkReply, () => Promise.reject(new Error("red"))]) {
      const f = setup({ link });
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

describe("límites por IP y por correo", () => {
  it("consulta la IP y el correo normalizado (minúsculas, sin espacios)", async () => {
    const f = setup();
    await signUpWithEmailCore(f.deps, signup());
    expect(f.allowCalls).toEqual(["ip:203.0.113.7", "email:signup:ana@example.com"]);
    const g = setup();
    await requestPasswordResetCore(g.deps, { email: " ANA@example.com" });
    expect(g.allowCalls).toEqual(["ip:203.0.113.7", "email:recovery:ana@example.com"]);
  });
  it.each(["ip", "email"])("límite de %s superado → «demasiados intentos», sin llamar a Supabase", async (scope) => {
    const f = setup({ allow: (s) => s !== scope });
    const r = await signUpWithEmailCore(f.deps, signup());
    expect(r).toMatchObject({ ok: false, message: expect.stringMatching(/demasiados/i) });
    expect(f.generateLink).not.toHaveBeenCalled();
    const g = setup({ allow: (s) => s !== scope });
    expect(await requestPasswordResetCore(g.deps, { email: "ana@example.com" })).toMatchObject({ ok: false, message: expect.stringMatching(/demasiados/i) });
    expect(g.generateLink).not.toHaveBeenCalled();
  });
});

describe("restablecer contraseña con Resend", () => {
  it("generateLink(recovery) y nuestro correo con /auth/confirm/?type=recovery&next=/app/nueva-contrasena/", async () => {
    const f = setup();
    expect(await requestPasswordResetCore(f.deps, { email: "ana@example.com" })).toEqual({ ok: true });
    expect(f.generateLink).toHaveBeenCalledWith({ type: "recovery", email: "ana@example.com", options: { redirectTo: `${SITE}/auth/callback/?next=%2Fapp%2Fnueva-contrasena%2F` } });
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

describe("failOpenStore: el correo de acceso sale aunque email_log no responda", () => {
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

describe("sin RESEND_API_KEY (o sin clave de servicio): modo Supabase", () => {
  it("registro: signUp en el servidor con el enlace a /auth/callback/ y los mismos metadatos; nada encolado", async () => {
    const f = setup({ mode: "supabase" });
    expect(await signUpWithEmailCore(f.deps, signup())).toEqual({ ok: true });
    expect(f.session.signUp).toHaveBeenCalledWith({
      email: "Ana@Example.com",
      password: PW,
      options: { emailRedirectTo: `${SITE}/auth/callback/?next=%2Fapp%2Fbienvenida%2F`, data: { privacy_accepted: true, privacy_policy_version: PRIVACY_POLICY_VERSION } },
    });
    expect(f.queued).toHaveLength(0);
  });

  it("reenviar usa auth.resend (signup) como antes", async () => {
    const f = setup({ mode: "supabase" });
    expect(await signUpWithEmailCore(f.deps, signup({ resend: true }))).toEqual({ ok: true });
    expect(f.session.resend).toHaveBeenCalledWith({ type: "signup", email: "Ana@Example.com", options: { emailRedirectTo: `${SITE}/auth/callback/?next=%2Fapp%2Fbienvenida%2F` } });
    expect(f.session.signUp).not.toHaveBeenCalled();
  });

  it("errores de Supabase traducidos (límite de envío)", async () => {
    const f = setup({ mode: "supabase", sessionError: { message: "email rate limit exceeded", code: "over_email_send_rate_limit" } });
    expect(await signUpWithEmailCore(f.deps, signup())).toMatchObject({ ok: false, message: expect.stringMatching(/demasiados/i) });
  });

  it("recuperar: resetPasswordForEmail con /auth/callback/?next=/app/nueva-contrasena/ y respuesta idéntica aunque falle", async () => {
    const f = setup({ mode: "supabase", sessionError: { message: "User not found" } });
    expect(await requestPasswordResetCore(f.deps, { email: "ana@example.com" })).toEqual({ ok: true });
    expect(f.session.resetPasswordForEmail).toHaveBeenCalledWith("ana@example.com", { redirectTo: `${SITE}/auth/callback/?next=%2Fapp%2Fnueva-contrasena%2F` });
  });

  it("sin Supabase configurado → «no disponible»", async () => {
    const f = setup({ mode: "none" });
    expect(await signUpWithEmailCore(f.deps, signup())).toMatchObject({ ok: false, message: expect.stringMatching(/no está disponible/) });
    expect(await requestPasswordResetCore(f.deps, { email: "ana@example.com" })).toMatchObject({ ok: false, message: expect.stringMatching(/no está disponible/) });
  });
});
