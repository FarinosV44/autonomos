import { beforeEach, describe, expect, it, vi } from "vitest";
import { decideAdminAccess, mfaRequired, parseAdminEmails, type AdminAccessFacts } from "@/server/admin/access";
import { isAdminAreaPath, isStrictCspPath } from "@/lib/security/csp";

const ok: AdminAccessFacts = {
  user: { id: "u1", email: "Admin@Example.es", emailConfirmed: true },
  staff: { role: "admin", active: true },
  aal: "aal2",
  allowEmails: null,
  requireMfa: true,
};
const deny = (patch: Partial<AdminAccessFacts>) => decideAdminAccess({ ...ok, ...patch });

describe("decideAdminAccess", () => {
  it("admite a un admin activo, con correo confirmado y MFA", () => {
    expect(decideAdminAccess(ok)).toEqual({ ok: true });
  });

  it("deniega sin sesión", () => {
    expect(deny({ user: null })).toEqual({ ok: false, reason: "anonymous" });
  });

  it("deniega con el correo sin confirmar", () => {
    expect(deny({ user: { id: "u1", email: "a@b.es", emailConfirmed: false } })).toEqual({ ok: false, reason: "unconfirmed" });
  });

  it("deniega a un cliente corriente (sin fila en staff)", () => {
    expect(deny({ staff: null })).toEqual({ ok: false, reason: "not-staff" });
  });

  it("deniega al personal que no es admin", () => {
    for (const role of ["professional", "support", "", "ADMIN"]) expect(deny({ staff: { role, active: true } })).toEqual({ ok: false, reason: "not-admin-role" });
  });

  it("deniega a un admin dado de baja", () => {
    expect(deny({ staff: { role: "admin", active: false } })).toEqual({ ok: false, reason: "inactive" });
  });

  it("sin MFA (aal1 o desconocido) deniega cuando se exige", () => {
    expect(deny({ aal: "aal1" })).toEqual({ ok: false, reason: "mfa-required" });
    expect(deny({ aal: null })).toEqual({ ok: false, reason: "mfa-required" });
    expect(deny({ aal: "aal1", requireMfa: false })).toEqual({ ok: true });
  });

  it("la lista ADMIN_EMAILS es un requisito añadido, sin distinguir mayúsculas", () => {
    expect(deny({ allowEmails: ["admin@example.es"] })).toEqual({ ok: true });
    expect(deny({ allowEmails: ["otro@example.es"] })).toEqual({ ok: false, reason: "not-allowlisted" });
    // Estar en la lista sin ser staff no basta.
    expect(deny({ allowEmails: ["admin@example.es"], staff: null })).toEqual({ ok: false, reason: "not-staff" });
  });

  it("una lista definida pero vacía (errata) no deja entrar a nadie", () => {
    expect(deny({ allowEmails: [] })).toEqual({ ok: false, reason: "not-allowlisted" });
    expect(deny({ allowEmails: [], user: { id: "u1", email: null, emailConfirmed: true } })).toEqual({ ok: false, reason: "not-allowlisted" });
  });
});

describe("parseAdminEmails", () => {
  it("sin definir o en blanco: sin restricción adicional", () => {
    expect(parseAdminEmails(undefined)).toBeNull();
    expect(parseAdminEmails("")).toBeNull();
    expect(parseAdminEmails("   ")).toBeNull();
  });
  it("normaliza y separa por comas, punto y coma o espacios", () => {
    expect(parseAdminEmails(" A@x.es, b@Y.es;c@z.es d@w.es ")).toEqual(["a@x.es", "b@y.es", "c@z.es", "d@w.es"]);
  });
  it("descarta lo que no es un correo; si no queda nada, la lista vacía deniega a todos", () => {
    expect(parseAdminEmails("no-es-correo")).toEqual([]);
  });
});

describe("mfaRequired", () => {
  it("siempre en producción, aunque se intente relajar", () => {
    expect(mfaRequired({ SITE_ENV: "production", ADMIN_REQUIRE_MFA: "false" })).toBe(true);
    expect(mfaRequired({ NODE_ENV: "production", ADMIN_REQUIRE_MFA: "false" })).toBe(true);
  });
  it("por defecto sí; solo se relaja en desarrollo con «false» explícito", () => {
    expect(mfaRequired({ NODE_ENV: "development" })).toBe(true);
    expect(mfaRequired({ NODE_ENV: "development", ADMIN_REQUIRE_MFA: "0" })).toBe(true);
    expect(mfaRequired({ NODE_ENV: "development", ADMIN_REQUIRE_MFA: " FALSE " })).toBe(false);
  });
});

describe("rutas de /admin en el proxy", () => {
  it("isAdminAreaPath cuenta variantes codificadas y en mayúsculas y siempre es ruta estricta", () => {
    for (const p of ["/admin", "/admin/", "/admin/usuarios/", "/%61dmin/", "/ADMIN/x/", "//admin//x"]) {
      expect(isAdminAreaPath(p), p).toBe(true);
      expect(isStrictCspPath(p), p).toBe(true);
    }
    for (const p of ["/administrador/", "/", "/app/", "/herramientas/"]) expect(isAdminAreaPath(p), p).toBe(false);
  });
});

/** requireAdmin con Supabase simulado: lo que importa es que falle cerrado y que service_role llegue el último. */
describe("requireAdmin (falla cerrado)", () => {
  const notFound = vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  });
  const createServiceClient = vi.fn();
  const createSessionClient = vi.fn();

  beforeEach(() => {
    vi.resetModules();
    notFound.mockClear();
    createServiceClient.mockReset();
    createSessionClient.mockReset();
    vi.doMock("next/navigation", () => ({ notFound }));
    vi.doMock("react", async (orig) => ({ ...(await orig<typeof import("react")>()), cache: <T,>(fn: T) => fn }));
    vi.doMock("@/lib/supabase/server", () => ({ createSessionClient, createServiceClient }));
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  /** Cliente de sesión simulado. */
  function session(opts: { user?: object | null; staff?: object | null; aal?: string }) {
    return {
      auth: {
        getUser: async () => ({ data: { user: opts.user ?? null } }),
        mfa: { getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: opts.aal ?? "aal1" } }) },
      },
      from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: opts.staff ?? null }) }) }) }),
    };
  }
  const admin = { id: "u1", email: "a@b.es", email_confirmed_at: "2026-01-01" };

  async function run() {
    const { requireAdmin } = await import("@/server/admin/guard");
    return requireAdmin();
  }

  it("sin Supabase configurado: 404 y nunca se crea el cliente de servicio", async () => {
    createSessionClient.mockResolvedValue(null);
    await expect(run()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(createServiceClient).not.toHaveBeenCalled();
  });

  it("anónimo: 404 sin tocar service_role", async () => {
    createSessionClient.mockResolvedValue(session({ user: null }));
    await expect(run()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(createServiceClient).not.toHaveBeenCalled();
  });

  it("cliente sin fila de staff: 404 sin tocar service_role", async () => {
    createSessionClient.mockResolvedValue(session({ user: admin, staff: null, aal: "aal2" }));
    await expect(run()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(createServiceClient).not.toHaveBeenCalled();
  });

  it("admin sin MFA: 404 sin tocar service_role", async () => {
    createSessionClient.mockResolvedValue(session({ user: admin, staff: { role: "admin", active: true }, aal: "aal1" }));
    await expect(run()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(createServiceClient).not.toHaveBeenCalled();
  });

  it("admin con MFA pero sin clave de servicio en el servidor: 404", async () => {
    createSessionClient.mockResolvedValue(session({ user: admin, staff: { role: "admin", active: true }, aal: "aal2" }));
    createServiceClient.mockReturnValue(null);
    await expect(run()).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("admin válido: devuelve el contexto con el cliente de servicio", async () => {
    const db = { marker: "service" };
    createSessionClient.mockResolvedValue(session({ user: admin, staff: { role: "admin", active: true }, aal: "aal2" }));
    createServiceClient.mockReturnValue(db);
    const ctx = await run();
    expect(ctx).toEqual({ user: { id: "u1", email: "a@b.es" }, db });
    expect(notFound).not.toHaveBeenCalled();
  });

  it("con ADMIN_EMAILS definida, un admin que no figura queda fuera", async () => {
    vi.stubEnv("ADMIN_EMAILS", "otro@b.es");
    createSessionClient.mockResolvedValue(session({ user: admin, staff: { role: "admin", active: true }, aal: "aal2" }));
    await expect(run()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(createServiceClient).not.toHaveBeenCalled();
    vi.unstubAllEnvs();
  });
});
