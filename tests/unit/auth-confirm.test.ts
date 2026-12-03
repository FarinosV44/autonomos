import { describe, expect, it, vi } from "vitest";
import { CONFIRM_TYPES, confirmInBrowser, parseConfirmParams, type BrowserConfirmAuth } from "@/lib/auth/confirm";

const HASH = "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c";

/** Doble del cliente de Supabase del NAVEGADOR: verifyOtp y nivel de garantía (aal). */
function fake(opts: { verifyError?: string; throws?: boolean; aal?: { currentLevel: string; nextLevel: string } } = {}) {
  const verifyOtp = vi.fn(async () => {
    if (opts.throws) throw new Error("red");
    return { error: opts.verifyError ? { message: "Token has expired or is invalid", code: opts.verifyError } : null };
  });
  const getAuthenticatorAssuranceLevel = vi.fn(async () => ({ data: opts.aal ?? { currentLevel: "aal1", nextLevel: "aal1" }, error: null }));
  const auth: BrowserConfirmAuth = { verifyOtp, mfa: { getAuthenticatorAssuranceLevel } };
  return { auth, verifyOtp };
}

describe("/auth/confirm: parámetros (la página no verifica nada al cargar)", () => {
  it("solo signup y recovery", () => {
    expect([...CONFIRM_TYPES].sort()).toEqual(["recovery", "signup"]);
  });

  it.each(["invite", "email", "magiclink", "email_change", "sms", "SIGNUP", "", null])("tipo %s → no válido", (type) => {
    expect(parseConfirmParams({ tokenHash: HASH, type, next: null }).ok).toBe(false);
  });

  it.each([null, "", "corto", "x".repeat(300), "abc def ghi jkl mno", "<script>alert(1)</script>xx"])("token_hash %s → no válido", (tokenHash) => {
    expect(parseConfirmParams({ tokenHash, type: "signup", next: null }).ok).toBe(false);
  });

  it("sin next: por tipo (signup → bienvenida, recovery → nueva contraseña)", () => {
    expect(parseConfirmParams({ tokenHash: HASH, type: "signup", next: null })).toEqual({ ok: true, type: "signup", tokenHash: HASH, next: "/app/bienvenida/" });
    expect(parseConfirmParams({ tokenHash: HASH, type: "recovery", next: null })).toMatchObject({ next: "/app/nueva-contrasena/" });
  });

  it.each(["https://evil.example/", "//evil.example/", "/\\evil.example", "/%09/evil.example", "javascript:alert(1)"])("next %s nunca sale del sitio", (next) => {
    const r = parseConfirmParams({ tokenHash: HASH, type: "recovery", next });
    expect(r.ok && r.next.startsWith("/") && !r.next.startsWith("//")).toBe(true);
    if (r.ok) expect(new URL(r.next, "https://asesoriafiscaldigital.es").origin).toBe("https://asesoriafiscaldigital.es");
  });
});

describe("/auth/confirm: verificación desde el navegador al pulsar el botón", () => {
  const parsed = (type: "signup" | "recovery", next: string) => ({ ok: true as const, type, tokenHash: HASH, next });

  it.each(CONFIRM_TYPES)("%s: verifyOtp con type y token_hash y va a next", async (type) => {
    const f = fake();
    expect(await confirmInBrowser(f.auth, parsed(type, "/app/nueva-contrasena/"))).toEqual({ ok: true, to: "/app/nueva-contrasena/" });
    expect(f.verifyOtp).toHaveBeenCalledWith({ type, token_hash: HASH });
  });

  it("con segundo factor pendiente (aal1 → aal2) → desafío MFA con el destino", async () => {
    const f = fake({ aal: { currentLevel: "aal1", nextLevel: "aal2" } });
    expect(await confirmInBrowser(f.auth, parsed("recovery", "/app/nueva-contrasena/"))).toEqual({ ok: true, to: `/acceso/mfa/?next=${encodeURIComponent("/app/nueva-contrasena/")}` });
  });

  it("enlace caducado, usado o error de red → mensaje claro, sin navegar", async () => {
    for (const f of [fake({ verifyError: "otp_expired" }), fake({ throws: true })]) {
      const r = await confirmInBrowser(f.auth, parsed("signup", "/app/bienvenida/"));
      expect(r).toMatchObject({ ok: false, message: expect.stringMatching(/caducado o ya se ha usado/) });
    }
  });

  it("sin cliente de Supabase → «no disponible»", async () => {
    expect(await confirmInBrowser(null, parsed("signup", "/app/"))).toMatchObject({ ok: false, message: expect.stringMatching(/no está disponible/) });
  });
});
