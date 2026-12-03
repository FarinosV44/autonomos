import { describe, expect, it, vi } from "vitest";
import type { ProfileProbe } from "@/lib/auth/callback";
import { CONFIRM_TYPES, resolveAuthConfirm, type ConfirmDeps, type ConfirmParams, type ConfirmSupabase } from "@/lib/auth/confirm";

const HASH = "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c";
const params = (over: Partial<ConfirmParams> = {}): ConfirmParams => ({ tokenHash: HASH, type: "signup", next: null, ...over });
const DONE: ProfileProbe = { onboarding_step: "done" };
const NEW: ProfileProbe = { onboarding_step: "start" };

/** Doble de Supabase: verifyOtp y lectura del perfil. */
function fake(opts: { verifyError?: string; throws?: boolean; profile?: ProfileProbe | null; blocked?: boolean; noUser?: boolean; noClient?: boolean } = {}) {
  const verifyOtp = vi.fn(async () => {
    if (opts.throws) throw new Error("red");
    return { error: opts.verifyError ? { message: "Token has expired or is invalid", code: opts.verifyError } : null };
  });
  const supabase = {
    auth: { verifyOtp },
    from: vi.fn(() => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: opts.profile ?? null }) }) }) })),
  } as unknown as ConfirmSupabase;
  const deps: ConfirmDeps = {
    supabase: opts.noClient ? null : supabase,
    sessionState: async () => (opts.noUser ? null : ({ user: { id: "u1" }, blocked: !!opts.blocked } as never)),
  };
  return { deps, verifyOtp };
}

describe("/auth/confirm: tipos admitidos", () => {
  it("solo signup, recovery, email_change y magiclink", () => {
    expect([...CONFIRM_TYPES].sort()).toEqual(["email_change", "magiclink", "recovery", "signup"]);
  });

  it.each(CONFIRM_TYPES)("%s: verifyOtp con type y token_hash", async (type) => {
    const f = fake({ profile: DONE });
    await resolveAuthConfirm(params({ type, next: "/app/libros/" }), f.deps);
    expect(f.verifyOtp).toHaveBeenCalledWith({ type, token_hash: HASH });
  });

  it.each(["invite", "email", "sms", "phone_change", "SIGNUP", "", null])("tipo %s → /acceso/?error=enlace sin llamar a Supabase", async (type) => {
    const f = fake();
    expect(await resolveAuthConfirm(params({ type: type as string | null }), f.deps)).toBe("/acceso/?error=enlace");
    expect(f.verifyOtp).not.toHaveBeenCalled();
  });

  it.each([null, "", "corto", "x".repeat(300), "abc def ghi jkl mno", "<script>alert(1)</script>xx"])("token_hash %s inválido → error sin llamar a Supabase", async (tokenHash) => {
    const f = fake();
    expect(await resolveAuthConfirm(params({ tokenHash }), f.deps)).toBe("/acceso/?error=enlace");
    expect(f.verifyOtp).not.toHaveBeenCalled();
  });
});

describe("/auth/confirm: errores", () => {
  it("enlace caducado o usado → /acceso/?error=enlace", async () => {
    for (const code of ["otp_expired", "flow_state_expired", "bad_jwt"]) {
      expect(await resolveAuthConfirm(params(), fake({ verifyError: code }).deps)).toBe("/acceso/?error=enlace");
    }
  });
  it("Supabase lanza, no está configurado o no hay usuario tras verificar → /acceso/?error=enlace", async () => {
    expect(await resolveAuthConfirm(params(), fake({ throws: true }).deps)).toBe("/acceso/?error=enlace");
    expect(await resolveAuthConfirm(params(), fake({ noClient: true }).deps)).toBe("/acceso/?error=enlace");
    expect(await resolveAuthConfirm(params(), fake({ noUser: true }).deps)).toBe("/acceso/?error=enlace");
  });
});

describe("/auth/confirm: destino (sin redirección abierta)", () => {
  it.each(["https://evil.example/", "//evil.example/", "/\\evil.example", "/%09/evil.example", "javascript:alert(1)"])("next %s nunca sale del sitio", async (next) => {
    const to = await resolveAuthConfirm(params({ type: "recovery", next }), fake({ profile: DONE }).deps);
    expect(to.startsWith("/")).toBe(true);
    expect(to.startsWith("//")).toBe(false);
    expect(new URL(to, "https://asesoriafiscaldigital.es").origin).toBe("https://asesoriafiscaldigital.es");
  });

  it("recuperación → /app/nueva-contrasena/ (no se desvía a la bienvenida)", async () => {
    expect(await resolveAuthConfirm(params({ type: "recovery", next: "/app/nueva-contrasena/" }), fake({ profile: NEW }).deps)).toBe("/app/nueva-contrasena/");
  });

  it("alta nueva → bienvenida aunque el destino sea /app/; ya incorporado → el destino pedido (misma lógica que /auth/callback/)", async () => {
    expect(await resolveAuthConfirm(params({ next: "/app/bienvenida/" }), fake({ profile: NEW }).deps)).toBe("/app/bienvenida/");
    expect(await resolveAuthConfirm(params({ next: "/app/" }), fake({ profile: NEW }).deps)).toBe("/app/bienvenida/");
    expect(await resolveAuthConfirm(params({ next: "/app/" }), fake({ profile: DONE }).deps)).toBe("/app/");
  });

  it("sin next: por tipo (signup → bienvenida, recovery → nueva contraseña)", async () => {
    expect(await resolveAuthConfirm(params({ type: "signup" }), fake({ profile: NEW }).deps)).toBe("/app/bienvenida/");
    expect(await resolveAuthConfirm(params({ type: "recovery" }), fake({ profile: DONE }).deps)).toBe("/app/nueva-contrasena/");
  });

  it("con segundo factor (aal1) → desafío MFA con el destino", async () => {
    const to = await resolveAuthConfirm(params({ type: "recovery", next: "/app/nueva-contrasena/" }), fake({ blocked: true }).deps);
    expect(to).toBe(`/acceso/mfa/?next=${encodeURIComponent("/app/nueva-contrasena/")}`);
  });
});
