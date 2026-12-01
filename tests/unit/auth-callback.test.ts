import { describe, expect, it, vi } from "vitest";
import { resolveAuthCallback, type CallbackDeps, type CallbackParams, type CallbackSupabase, type ProfileProbe } from "@/lib/auth/callback";

const params = (over: Partial<CallbackParams> = {}): CallbackParams => ({ code: "abc", next: null, error: null, errorCode: null, ...over });

/** Doble de Supabase: canje del código y lectura del perfil. */
function fake(opts: { exchangeError?: boolean; throws?: boolean; profile?: ProfileProbe | null; blocked?: boolean; noUser?: boolean; consentMarked?: boolean } = {}) {
  const exchange = vi.fn(async () => {
    if (opts.throws) throw new Error("red");
    return { error: opts.exchangeError ? { message: "invalid flow state" } : null };
  });
  const profileQuery = vi.fn(() => ({ eq: () => ({ maybeSingle: async () => ({ data: opts.profile ?? null }) }) }));
  const supabase = { auth: { exchangeCodeForSession: exchange }, from: vi.fn(() => ({ select: profileQuery })) } as unknown as CallbackSupabase;
  const recordPrivacyConsent = vi.fn(async () => {});
  const deps: CallbackDeps = {
    supabase,
    sessionState: async () => (opts.noUser ? null : ({ user: { id: "u1" }, blocked: !!opts.blocked } as never)),
    consentMarked: !!opts.consentMarked,
    recordPrivacyConsent,
  };
  return { deps, exchange, profileQuery, recordPrivacyConsent };
}
const DONE: ProfileProbe = { onboarding_step: "done", privacy_accepted_at: "2026-12-01T00:00:00Z" };
const NEW: ProfileProbe = { onboarding_step: "start", privacy_accepted_at: null };

describe("/auth/callback: canje del código", () => {
  it("canjea el código y lleva a /app/ a un usuario ya incorporado", async () => {
    const f = fake({ profile: DONE });
    expect(await resolveAuthCallback(params({ code: "el-codigo" }), f.deps)).toBe("/app/");
    expect(f.exchange).toHaveBeenCalledWith("el-codigo");
  });

  it("sin código, sin Supabase o con error del canje → /acceso/?error=enlace (sin consultar el perfil)", async () => {
    const f = fake({ exchangeError: true });
    expect(await resolveAuthCallback(params(), f.deps)).toBe("/acceso/?error=enlace");
    expect(f.profileQuery).not.toHaveBeenCalled();
    expect(await resolveAuthCallback(params({ code: null }), fake().deps)).toBe("/acceso/?error=enlace");
    expect(await resolveAuthCallback(params(), { ...fake().deps, supabase: null })).toBe("/acceso/?error=enlace");
  });

  it("una excepción en el canje (red) no revienta: error de enlace", async () => {
    expect(await resolveAuthCallback(params(), fake({ throws: true }).deps)).toBe("/acceso/?error=enlace");
  });

  it("si tras el canje no hay usuario verificable, no se inicia sesión", async () => {
    expect(await resolveAuthCallback(params(), fake({ noUser: true }).deps)).toBe("/acceso/?error=enlace");
  });

  it("errores del proveedor: cancelado por el usuario y fallo genérico, sin intentar canjear", async () => {
    const f = fake();
    expect(await resolveAuthCallback(params({ code: null, error: "access_denied", errorCode: null }), f.deps)).toBe("/acceso/?error=google_cancelado");
    expect(await resolveAuthCallback(params({ code: null, error: "server_error", errorCode: "unexpected_failure" }), f.deps)).toBe("/acceso/?error=google");
    expect(await resolveAuthCallback(params({ error: "invalid_request", errorCode: "bad_oauth_callback" }), f.deps)).toBe("/acceso/?error=google");
    expect(f.exchange).not.toHaveBeenCalled();
  });
});

describe("/auth/callback: destino (sin redirección abierta)", () => {
  it("respeta un destino interno", async () => {
    expect(await resolveAuthCallback(params({ next: "/app/libros/?y=2026" }), fake({ profile: DONE }).deps)).toBe("/app/libros/?y=2026");
    expect(await resolveAuthCallback(params({ next: "/precios/" }), fake({ profile: DONE }).deps)).toBe("/precios/");
  });

  it.each(["https://evil.example/", "//evil.example/", "/\\evil.example", "javascript:alert(1)", "evil.example"])("descarta el destino %s", async (next) => {
    const to = await resolveAuthCallback(params({ next }), fake({ profile: DONE }).deps);
    expect(to).toBe("/app/");
  });

  it("un destino externo con MFA pendiente tampoco se cuela en el desafío", async () => {
    const to = await resolveAuthCallback(params({ next: "https://evil.example/" }), fake({ blocked: true }).deps);
    expect(to).toBe("/acceso/mfa/?next=%2Fapp%2F");
  });
});

describe("/auth/callback: segundo factor", () => {
  it("con factor TOTP verificado y sesión aal1 → desafío con el destino codificado", async () => {
    const f = fake({ blocked: true });
    expect(await resolveAuthCallback(params({ next: "/app/libros/?a=1&b=2" }), f.deps)).toBe("/acceso/mfa/?next=%2Fapp%2Flibros%2F%3Fa%3D1%26b%3D2");
    // La RLS exige aal2 para leer el perfil: ni se consulta ni se registra consentimiento.
    expect(f.profileQuery).not.toHaveBeenCalled();
    expect(f.recordPrivacyConsent).not.toHaveBeenCalled();
  });

  it("sin factor (o ya aal2) va directa al destino", async () => {
    expect(await resolveAuthCallback(params({ next: "/app/libros/" }), fake({ profile: DONE, blocked: false }).deps)).toBe("/app/libros/");
  });
});

describe("/auth/callback: alta nueva", () => {
  it("perfil sin terminar la incorporación → /app/bienvenida/", async () => {
    expect(await resolveAuthCallback(params(), fake({ profile: NEW }).deps)).toBe("/app/bienvenida/");
    expect(await resolveAuthCallback(params({ next: "/app/libros/" }), fake({ profile: NEW }).deps)).toBe("/app/bienvenida/");
  });

  it("sin fila de perfil (todavía) → /app/bienvenida/", async () => {
    expect(await resolveAuthCallback(params(), fake({ profile: null }).deps)).toBe("/app/bienvenida/");
  });

  it("un destino fuera de /app/ no se desvía a la bienvenida", async () => {
    expect(await resolveAuthCallback(params({ next: "/precios/" }), fake({ profile: NEW }).deps)).toBe("/precios/");
  });

  it("registra la aceptación solo si la marca de /registro/ viene y el perfil aún no la tiene", async () => {
    const marked = fake({ profile: NEW, consentMarked: true });
    await resolveAuthCallback(params(), marked.deps);
    expect(marked.recordPrivacyConsent).toHaveBeenCalledWith("u1");

    const notMarked = fake({ profile: NEW, consentMarked: false });
    await resolveAuthCallback(params(), notMarked.deps);
    expect(notMarked.recordPrivacyConsent).not.toHaveBeenCalled();

    const already = fake({ profile: DONE, consentMarked: true });
    await resolveAuthCallback(params(), already.deps);
    expect(already.recordPrivacyConsent).not.toHaveBeenCalled();
  });

  it("si falla el registro de la aceptación, el acceso sigue", async () => {
    const f = fake({ profile: NEW, consentMarked: true });
    f.recordPrivacyConsent.mockRejectedValueOnce(new Error("sin service role"));
    expect(await resolveAuthCallback(params(), f.deps)).toBe("/app/bienvenida/");
  });
});
