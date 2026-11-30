import { beforeEach, describe, expect, it, vi } from "vitest";
import { decideAdminAccess, factorPredatesRole, mfaRequired, parseAdminEmails, type AdminAccessFacts } from "@/server/admin/access";
import { isAdminAreaPath, isStrictCspPath } from "@/lib/security/csp";

const ROLE_AT = "2026-11-10T10:00:00+00:00";
const ok: AdminAccessFacts = {
  user: { id: "u1", email: "Admin@Example.es", emailConfirmed: true },
  staff: { role: "admin", active: true, createdAt: ROLE_AT },
  aal: "aal2",
  totpFresh: true,
  verifiedFactorDates: ["2026-11-01T10:00:00+00:00"],
  backupCookieValid: false,
  allowEmails: null,
  requireMfa: true,
};
const deny = (patch: Partial<AdminAccessFacts>) => decideAdminAccess({ ...ok, ...patch });
const staff = (patch: Partial<NonNullable<AdminAccessFacts["staff"]>>) => ({ ...ok.staff!, ...patch });

describe("decideAdminAccess", () => {
  it("admite a un admin activo, con correo confirmado, factor previo al rol y TOTP reciente", () => {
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
    for (const role of ["professional", "support", "", "ADMIN"]) expect(deny({ staff: staff({ role }) })).toEqual({ ok: false, reason: "not-admin-role" });
  });

  it("deniega a un admin dado de baja", () => {
    expect(deny({ staff: staff({ active: false }) })).toEqual({ ok: false, reason: "inactive" });
  });

  it("la lista ADMIN_EMAILS es un requisito añadido, sin distinguir mayúsculas", () => {
    expect(deny({ allowEmails: ["admin@example.es"] })).toEqual({ ok: true });
    expect(deny({ allowEmails: ["otro@example.es"] })).toEqual({ ok: false, reason: "not-allowlisted" });
    expect(deny({ allowEmails: ["admin@example.es"], staff: null })).toEqual({ ok: false, reason: "not-staff" });
  });

  it("una lista definida pero vacía (errata) no deja entrar a nadie", () => {
    expect(deny({ allowEmails: [] })).toEqual({ ok: false, reason: "not-allowlisted" });
    expect(deny({ allowEmails: [], user: { id: "u1", email: null, emailConfirmed: true } })).toEqual({ ok: false, reason: "not-allowlisted" });
  });
});

describe("segundo factor del admin", () => {
  it("sin aal2, o con aal2 pero TOTP de hace más de 12 h, hay que repetir el desafío", () => {
    expect(deny({ aal: "aal1" })).toEqual({ ok: false, reason: "mfa-required" });
    expect(deny({ aal: null })).toEqual({ ok: false, reason: "mfa-required" });
    expect(deny({ totpFresh: false })).toEqual({ ok: false, reason: "mfa-required" });
  });

  it("el factor tiene que existir ANTES de conceder el rol (bootstrap)", () => {
    expect(deny({ verifiedFactorDates: ["2026-11-20T10:00:00+00:00"] })).toEqual({ ok: false, reason: "mfa-bootstrap" });
    expect(deny({ verifiedFactorDates: [] })).toEqual({ ok: false, reason: "mfa-bootstrap" });
    expect(deny({ staff: staff({ createdAt: null }) })).toEqual({ ok: false, reason: "mfa-bootstrap" });
    expect(deny({ verifiedFactorDates: ["no es fecha", "2026-11-20T10:00:00+00:00", ROLE_AT] })).toEqual({ ok: true });
  });

  it("la cookie de la contraseña de emergencia sustituye al aal2 reciente, pero no al bootstrap", () => {
    expect(deny({ aal: "aal1", totpFresh: false, backupCookieValid: true })).toEqual({ ok: true });
    expect(deny({ aal: "aal1", totpFresh: false, backupCookieValid: true, verifiedFactorDates: [] })).toEqual({ ok: false, reason: "mfa-bootstrap" });
    expect(deny({ aal: "aal1", totpFresh: false, backupCookieValid: true, staff: null })).toEqual({ ok: false, reason: "not-staff" });
    expect(deny({ aal: "aal1", totpFresh: false, backupCookieValid: true, allowEmails: ["otro@x.es"] })).toEqual({ ok: false, reason: "not-allowlisted" });
  });

  it("con MFA no exigido (solo desarrollo local) no se piden factor ni frescura", () => {
    expect(deny({ requireMfa: false, aal: "aal1", totpFresh: false, verifiedFactorDates: [] })).toEqual({ ok: true });
  });

  it("factorPredatesRole", () => {
    expect(factorPredatesRole(["2026-11-10T10:00:00+00:00"], "2026-11-10T10:00:00Z")).toBe(true);
    expect(factorPredatesRole(["2026-11-10T10:00:01+00:00"], ROLE_AT)).toBe(false);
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
  const dev = { NODE_ENV: "development", ADMIN_REQUIRE_MFA: "false", NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321" };
  it("solo se relaja en desarrollo, con «false» y un Supabase local", () => {
    expect(mfaRequired(dev)).toBe(false);
    expect(mfaRequired({ ...dev, NEXT_PUBLIC_SUPABASE_URL: "http://localhost:54321" })).toBe(false);
    expect(mfaRequired({ ...dev, ADMIN_REQUIRE_MFA: " FALSE " })).toBe(false);
  });
  it("con un proyecto Supabase real no se puede relajar ni en desarrollo", () => {
    expect(mfaRequired({ ...dev, NEXT_PUBLIC_SUPABASE_URL: "https://abcd.supabase.co" })).toBe(true);
    expect(mfaRequired({ ...dev, NEXT_PUBLIC_SUPABASE_URL: "https://localhost.evil.com" })).toBe(true);
    expect(mfaRequired({ ...dev, NEXT_PUBLIC_SUPABASE_URL: undefined })).toBe(true);
    expect(mfaRequired({ ...dev, NEXT_PUBLIC_SUPABASE_URL: "no es url" })).toBe(true);
  });
  it("siempre en producción, test o sin NODE_ENV, aunque se intente relajar", () => {
    for (const NODE_ENV of ["production", "test", undefined]) expect(mfaRequired({ ...dev, NODE_ENV })).toBe(true);
    expect(mfaRequired({ ...dev, SITE_ENV: "production" })).toBe(true);
  });
  it("por defecto sí", () => {
    expect(mfaRequired({ NODE_ENV: "development" })).toBe(true);
    expect(mfaRequired({ ...dev, ADMIN_REQUIRE_MFA: "0" })).toBe(true);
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

/** requireAdmin con Supabase simulado: falla cerrado, service_role solo tras la comprobación, aal de getClaims. */
describe("requireAdmin (falla cerrado)", () => {
  const notFound = vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  });
  const redirect = vi.fn((to: string) => {
    throw new Error(`NEXT_REDIRECT:${to}`);
  });
  const createServiceClient = vi.fn();
  const createSessionClient = vi.fn();
  let cookieValue: string | undefined;

  beforeEach(() => {
    vi.resetModules();
    vi.unstubAllEnvs();
    notFound.mockClear();
    redirect.mockClear();
    createServiceClient.mockReset();
    createSessionClient.mockReset();
    cookieValue = undefined;
    vi.doMock("next/navigation", () => ({ notFound, redirect }));
    vi.doMock("next/headers", () => ({ cookies: async () => ({ get: () => (cookieValue ? { value: cookieValue } : undefined) }) }));
    vi.doMock("react", async (orig) => ({ ...(await orig<typeof import("react")>()), cache: <T,>(fn: T) => fn }));
    vi.doMock("@/lib/supabase/server", () => ({ createSessionClient, createServiceClient }));
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  const nowSec = () => Math.floor(Date.now() / 1000);
  const VERIFIED = { factor_type: "totp", status: "verified", created_at: "2026-11-01T10:00:00+00:00" };
  const STAFF = { role: "admin", active: true, created_at: "2026-11-10T10:00:00+00:00" };
  const authUser = (factors: object[] = [VERIFIED]) => ({ id: "11111111-1111-4111-8111-111111111111", email: "a@b.es", email_confirmed_at: "2026-01-01", factors });

  /** Cliente de sesión simulado: getUser, getClaims (aal y amr del JWT verificado) y staff. */
  function session(opts: { user?: object | null; staff?: object | null; aal?: string; amr?: unknown }) {
    return {
      auth: {
        getUser: async () => ({ data: { user: opts.user ?? null } }),
        getClaims: async () => ({ data: { claims: { aal: opts.aal ?? "aal1", amr: opts.amr ?? [] } } }),
      },
      from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: opts.staff ?? null }) }) }) }),
    };
  }
  const freshAmr = () => [{ method: "password", timestamp: nowSec() - 60 }, { method: "totp", timestamp: nowSec() - 60 }];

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

  it("cliente sin fila de staff (aunque tenga aal2): 404 sin tocar service_role", async () => {
    createSessionClient.mockResolvedValue(session({ user: authUser(), staff: null, aal: "aal2", amr: freshAmr() }));
    await expect(run()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(createServiceClient).not.toHaveBeenCalled();
  });

  it("admin con factor previo pero sesión aal1: redirige al desafío (solo a quien ya es admin)", async () => {
    createSessionClient.mockResolvedValue(session({ user: authUser(), staff: STAFF, aal: "aal1" }));
    await expect(run()).rejects.toThrow("NEXT_REDIRECT:/acceso/mfa/?next=%2Fadmin%2F");
    expect(createServiceClient).not.toHaveBeenCalled();
  });

  it("aal2 con TOTP de hace más de 12 h: nuevo desafío", async () => {
    const stale = [{ method: "totp", timestamp: nowSec() - 13 * 3600 }];
    createSessionClient.mockResolvedValue(session({ user: authUser(), staff: STAFF, aal: "aal2", amr: stale }));
    await expect(run()).rejects.toThrow("NEXT_REDIRECT");
  });

  it("amr sin marcas de tiempo (formato RFC) no cuenta como reciente", async () => {
    createSessionClient.mockResolvedValue(session({ user: authUser(), staff: STAFF, aal: "aal2", amr: ["password", "totp"] }));
    await expect(run()).rejects.toThrow("NEXT_REDIRECT");
  });

  it("factor inscrito DESPUÉS del rol: 404 (no redirige, no es un admin de confianza)", async () => {
    const late = [{ ...VERIFIED, created_at: "2026-11-20T10:00:00+00:00" }];
    createSessionClient.mockResolvedValue(session({ user: authUser(late), staff: STAFF, aal: "aal2", amr: freshAmr() }));
    await expect(run()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(createServiceClient).not.toHaveBeenCalled();
  });

  it("admin sin factor: 404", async () => {
    createSessionClient.mockResolvedValue(session({ user: authUser([]), staff: STAFF, aal: "aal1" }));
    await expect(run()).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("admin con MFA reciente pero sin clave de servicio en el servidor: 404", async () => {
    createSessionClient.mockResolvedValue(session({ user: authUser(), staff: STAFF, aal: "aal2", amr: freshAmr() }));
    createServiceClient.mockReturnValue(null);
    await expect(run()).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("admin válido: devuelve el contexto con el cliente de servicio", async () => {
    const db = { marker: "service" };
    createSessionClient.mockResolvedValue(session({ user: authUser(), staff: STAFF, aal: "aal2", amr: freshAmr() }));
    createServiceClient.mockReturnValue(db);
    const ctx = await run();
    expect(ctx).toEqual({ user: { id: "11111111-1111-4111-8111-111111111111", email: "a@b.es" }, db });
    expect(notFound).not.toHaveBeenCalled();
  });

  it("con ADMIN_EMAILS definida, un admin que no figura queda fuera", async () => {
    vi.stubEnv("ADMIN_EMAILS", "otro@b.es");
    createSessionClient.mockResolvedValue(session({ user: authUser(), staff: STAFF, aal: "aal2", amr: freshAmr() }));
    await expect(run()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(createServiceClient).not.toHaveBeenCalled();
  });

  describe("cookie de la contraseña de emergencia", () => {
    const env = { ADMIN_BACKUP_PASSWORD: "una-contraseña-larga-de-emergencia", ADMIN_BACKUP_HMAC_KEY: "k".repeat(40) };
    const uid = "11111111-1111-4111-8111-111111111111";

    async function withCookie(userId: string) {
      vi.stubEnv("ADMIN_BACKUP_PASSWORD", env.ADMIN_BACKUP_PASSWORD);
      vi.stubEnv("ADMIN_BACKUP_HMAC_KEY", env.ADMIN_BACKUP_HMAC_KEY);
      const { signBackupCookie } = await import("@/server/admin/backup");
      cookieValue = signBackupCookie(userId, env, nowSec())!;
    }

    it("sustituye al aal2 en un admin válido (aal1, sin TOTP reciente)", async () => {
      await withCookie(uid);
      createSessionClient.mockResolvedValue(session({ user: authUser(), staff: STAFF, aal: "aal1" }));
      createServiceClient.mockReturnValue({ marker: "service" });
      await expect(run()).resolves.toMatchObject({ user: { id: uid } });
    });

    it("una cookie emitida para OTRO usuario no vale", async () => {
      await withCookie("99999999-9999-4999-8999-999999999999");
      createSessionClient.mockResolvedValue(session({ user: authUser(), staff: STAFF, aal: "aal1" }));
      await expect(run()).rejects.toThrow("NEXT_REDIRECT");
    });

    it("no salva a quien no es staff ni al que incumple el factor previo", async () => {
      await withCookie(uid);
      createSessionClient.mockResolvedValue(session({ user: authUser(), staff: null, aal: "aal1" }));
      await expect(run()).rejects.toThrow("NEXT_NOT_FOUND");
      vi.resetModules();
      await withCookie(uid);
      createSessionClient.mockResolvedValue(session({ user: authUser([]), staff: STAFF, aal: "aal1" }));
      await expect(run()).rejects.toThrow("NEXT_NOT_FOUND");
    });
  });
});
