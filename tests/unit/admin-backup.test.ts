import { beforeEach, describe, expect, it, vi } from "vitest";
import { BACKUP_COOKIE, BACKUP_COOKIE_MAX_S, backupPasswordConfigured, checkBackupPassword, sameOriginRequest, signBackupCookie, verifyBackupCookie, type BackupEnv } from "@/server/admin/backup";
import { hasVerifiedTotp, mfaBlocked, mfaChallengeUrl, totpAgeSeconds, totpFresh } from "@/lib/mfa-gate";

const PASSWORD = "contraseña-de-emergencia-larga";
const env: BackupEnv = { ADMIN_BACKUP_PASSWORD: PASSWORD, ADMIN_BACKUP_HMAC_KEY: "k".repeat(40) };
const U1 = "11111111-1111-4111-8111-111111111111";
const U2 = "22222222-2222-4222-8222-222222222222";
const NOW = 1_800_000_000;

describe("configuración de la contraseña de emergencia", () => {
  it("sin variable, o con menos de 16 caracteres, la opción no existe", () => {
    expect(backupPasswordConfigured({ ADMIN_BACKUP_HMAC_KEY: env.ADMIN_BACKUP_HMAC_KEY })).toBe(false);
    expect(backupPasswordConfigured({ ...env, ADMIN_BACKUP_PASSWORD: "corta-15-chars!" })).toBe(false);
    expect(backupPasswordConfigured({ ...env, ADMIN_BACKUP_PASSWORD: "a".repeat(16) })).toBe(true);
  });
  it("sin material para la clave HMAC tampoco; se admite derivarla de la clave de servicio", () => {
    expect(backupPasswordConfigured({ ADMIN_BACKUP_PASSWORD: PASSWORD })).toBe(false);
    expect(backupPasswordConfigured({ ADMIN_BACKUP_PASSWORD: PASSWORD, ADMIN_BACKUP_HMAC_KEY: "corta" })).toBe(false);
    expect(backupPasswordConfigured({ ADMIN_BACKUP_PASSWORD: PASSWORD, SUPABASE_SERVICE_ROLE_KEY: "s".repeat(40) })).toBe(true);
  });
});

describe("checkBackupPassword", () => {
  it("acepta la contraseña exacta y rechaza todo lo demás", () => {
    expect(checkBackupPassword(PASSWORD, env)).toBe(true);
    for (const bad of [PASSWORD + " ", " " + PASSWORD, PASSWORD.toUpperCase(), PASSWORD.slice(0, -1), "", "x".repeat(600), null, undefined, 42, ["a"]]) expect(checkBackupPassword(bad, env), String(bad)).toBe(false);
  });
  it("sin configurar nunca acepta (ni siquiera una cadena vacía o la propia variable ausente)", () => {
    expect(checkBackupPassword(PASSWORD, {})).toBe(false);
    expect(checkBackupPassword("", {})).toBe(false);
    expect(checkBackupPassword("undefined", {})).toBe(false);
  });
});

describe("cookie firmada", () => {
  it("emite y verifica para el mismo usuario", () => {
    const c = signBackupCookie(U1, env, NOW)!;
    expect(c).toMatch(/^v1\.[0-9a-f-]{36}\.\d+\.[A-Za-z0-9_-]+$/);
    expect(verifyBackupCookie(c, U1, env, NOW + 10)).toBe(true);
  });
  it("nunca contiene la contraseña", () => {
    expect(signBackupCookie(U1, env, NOW)).not.toContain(PASSWORD);
  });
  it("otro user_id: no vale (ni cambiando el del texto: la firma lo liga)", () => {
    const c = signBackupCookie(U1, env, NOW)!;
    expect(verifyBackupCookie(c, U2, env, NOW + 10)).toBe(false);
    expect(verifyBackupCookie(c.replace(U1, U2), U2, env, NOW + 10)).toBe(false);
  });
  it("caduca (4 h por defecto) y no se acepta una caducidad exagerada", () => {
    const c = signBackupCookie(U1, env, NOW)!;
    expect(verifyBackupCookie(c, U1, env, NOW + 4 * 3600 - 1)).toBe(true);
    expect(verifyBackupCookie(c, U1, env, NOW + 4 * 3600 + 1)).toBe(false);
    // Emitida con TTL enorme: se recorta a ≤ 12 h.
    const long = signBackupCookie(U1, env, NOW, 10 * 365 * 86400)!;
    expect(Number(long.split(".")[2]) - NOW).toBe(BACKUP_COOKIE_MAX_S);
    // Una cookie firmada válida pero con caducidad > 12 h por delante del reloj tampoco se acepta.
    expect(verifyBackupCookie(long, U1, env, NOW - 3600)).toBe(false);
  });
  it("manipulación: firma alterada, caducidad alterada, formatos raros", () => {
    const c = signBackupCookie(U1, env, NOW)!;
    const [v, uid, exp, sig] = c.split(".");
    expect(verifyBackupCookie([v, uid, String(Number(exp) + 3600), sig].join("."), U1, env, NOW)).toBe(false);
    expect(verifyBackupCookie([v, uid, exp, sig.slice(0, -2) + "AA"].join("."), U1, env, NOW)).toBe(false);
    for (const bad of ["", "v1", "v2." + [uid, exp, sig].join("."), `${c}.extra`, "v1..1.x", "undefined", `v1.${uid}.-5.${sig}`, `v1.${uid}.1e9.${sig}`]) expect(verifyBackupCookie(bad, U1, env, NOW), bad).toBe(false);
    expect(verifyBackupCookie(undefined, U1, env, NOW)).toBe(false);
    expect(verifyBackupCookie(null, U1, env, NOW)).toBe(false);
  });
  it("cambiar la contraseña o la clave invalida las cookies emitidas", () => {
    const c = signBackupCookie(U1, env, NOW)!;
    expect(verifyBackupCookie(c, U1, { ...env, ADMIN_BACKUP_PASSWORD: PASSWORD + "2" }, NOW)).toBe(false);
    expect(verifyBackupCookie(c, U1, { ...env, ADMIN_BACKUP_HMAC_KEY: "z".repeat(40) }, NOW)).toBe(false);
  });
  it("sin la opción configurada no se emite ni se acepta nada", () => {
    expect(signBackupCookie(U1, {}, NOW)).toBeNull();
    expect(signBackupCookie("no-uuid", env, NOW)).toBeNull();
    const c = signBackupCookie(U1, env, NOW)!;
    expect(verifyBackupCookie(c, U1, {}, NOW)).toBe(false);
  });
});

describe("sameOriginRequest", () => {
  it("solo el propio host", () => {
    expect(sameOriginRequest("https://asesoriafiscaldigital.es", "asesoriafiscaldigital.es")).toBe(true);
    expect(sameOriginRequest("https://evil.example", "asesoriafiscaldigital.es")).toBe(false);
    expect(sameOriginRequest("https://asesoriafiscaldigital.es.evil.example", "asesoriafiscaldigital.es")).toBe(false);
    expect(sameOriginRequest(null, "asesoriafiscaldigital.es")).toBe(false);
    expect(sameOriginRequest("null", "asesoriafiscaldigital.es")).toBe(false);
    expect(sameOriginRequest("https://a.es", null)).toBe(false);
  });
});

describe("reglas del segundo factor en servidor (mfa-gate)", () => {
  it("mfaBlocked: con factor verificado solo vale aal2; sin factor (o sin verificar) no bloquea", () => {
    const v = [{ factor_type: "totp", status: "verified" }];
    expect(mfaBlocked(v, "aal1")).toBe(true);
    expect(mfaBlocked(v, null)).toBe(true);
    expect(mfaBlocked(v, "aal2")).toBe(false);
    expect(mfaBlocked([{ factor_type: "totp", status: "unverified" }], "aal1")).toBe(false);
    expect(mfaBlocked([], "aal1")).toBe(false);
    expect(mfaBlocked(undefined, "aal1")).toBe(false);
    expect(hasVerifiedTotp([{ factor_type: "phone", status: "verified" }])).toBe(false);
  });
  it("totpFresh: marcas de tiempo del amr", () => {
    const amr = [{ method: "password", timestamp: NOW - 100 }, { method: "totp", timestamp: NOW - 3600 }];
    expect(totpAgeSeconds(amr, NOW)).toBe(3600);
    expect(totpFresh(amr, NOW, 12 * 3600)).toBe(true);
    expect(totpFresh(amr, NOW + 12 * 3600, 12 * 3600)).toBe(false);
    expect(totpFresh([{ method: "password", timestamp: NOW }], NOW, 100)).toBe(false);
    expect(totpFresh(["password", "totp"], NOW, 100)).toBe(false);
    expect(totpFresh(undefined, NOW, 100)).toBe(false);
    expect(totpFresh([{ method: "totp", timestamp: NOW + 3600 }], NOW, 100)).toBe(false);
  });
  it("mfaChallengeUrl codifica el destino", () => {
    expect(mfaChallengeUrl("/app/facturas/?a=b&c=d")).toBe("/acceso/mfa/?next=%2Fapp%2Ffacturas%2F%3Fa%3Db%26c%3Dd");
  });
});

/** La server action: bloqueo, auditoría y cookie. */
describe("submitBackupPassword", () => {
  const rpc = vi.fn();
  const logAdmin = vi.fn();
  const set = vi.fn();
  const redirect = vi.fn((to: string) => {
    throw new Error(`NEXT_REDIRECT:${to}`);
  });
  let headerMap: Record<string, string>;
  let pending: { id: string; email: string | null } | null;

  beforeEach(() => {
    vi.resetModules();
    vi.unstubAllEnvs();
    rpc.mockReset();
    logAdmin.mockReset();
    set.mockReset();
    redirect.mockClear();
    headerMap = { origin: "https://app.test", host: "app.test" };
    pending = { id: U1, email: "a@b.es" };
    vi.stubEnv("ADMIN_BACKUP_PASSWORD", PASSWORD);
    vi.stubEnv("ADMIN_BACKUP_HMAC_KEY", env.ADMIN_BACKUP_HMAC_KEY!);
    vi.doMock("next/headers", () => ({ headers: async () => ({ get: (k: string) => headerMap[k] ?? null }), cookies: async () => ({ set }) }));
    vi.doMock("next/navigation", () => ({ redirect }));
    vi.doMock("@/lib/supabase/server", () => ({ createServiceClient: () => ({ rpc }) }));
    vi.doMock("@/server/admin/audit", () => ({ logAdmin }));
    vi.doMock("@/server/admin/guard", () => ({ adminPendingStrongAuth: async () => pending }));
  });

  const form = (pw: string) => {
    const f = new FormData();
    f.set("password", pw);
    return f;
  };
  async function submit(pw: string) {
    const { submitBackupPassword } = await import("@/app/(public)/acceso/mfa/backup-actions");
    return submitBackupPassword({}, form(pw));
  }
  const actions = () => logAdmin.mock.calls.map((c) => c[1]);

  it("acierto: audita, limpia intentos, fija la cookie httpOnly/Secure/Strict en /admin y redirige", async () => {
    rpc.mockResolvedValue({ data: true, error: null });
    await expect(submit(PASSWORD)).rejects.toThrow("NEXT_REDIRECT:/admin/");
    expect(actions()).toEqual(["admin.backup.ok"]);
    expect(rpc.mock.calls.map((c) => c[0])).toEqual(["admin_backup_reserve", "admin_backup_clear"]);
    const [name, value, opts] = set.mock.calls[0];
    expect(name).toBe(BACKUP_COOKIE);
    expect(opts).toMatchObject({ httpOnly: true, secure: true, sameSite: "strict", path: "/admin" });
    expect(opts.maxAge).toBeLessThanOrEqual(12 * 3600);
    expect(verifyBackupCookie(value, U1, env, Math.floor(Date.now() / 1000))).toBe(true);
    expect(value).not.toContain(PASSWORD);
  });

  it("fallo: audita, no pone cookie y no limpia", async () => {
    rpc.mockResolvedValue({ data: true, error: null });
    expect(await submit("mala")).toEqual({ error: expect.any(String) });
    expect(actions()).toEqual(["admin.backup.fail"]);
    expect(set).not.toHaveBeenCalled();
    expect(rpc.mock.calls.map((c) => c[0])).toEqual(["admin_backup_reserve"]);
  });

  it("bloqueado (5 fallos/15 min): ni siquiera compara la contraseña correcta, y lo audita", async () => {
    rpc.mockResolvedValue({ data: false, error: null });
    const r = await submit(PASSWORD);
    expect(r.error).toMatch(/Demasiados/);
    expect(actions()).toEqual(["admin.backup.locked"]);
    expect(set).not.toHaveBeenCalled();
  });

  it("falla cerrado si la base no responde", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "x" } });
    expect((await submit(PASSWORD)).error).toBeTruthy();
    expect(set).not.toHaveBeenCalled();
  });

  it("no es un staff admin pendiente del segundo factor: nada (ni intento ni auditoría)", async () => {
    pending = null;
    expect((await submit(PASSWORD)).error).toBeTruthy();
    expect(rpc).not.toHaveBeenCalled();
    expect(set).not.toHaveBeenCalled();
  });

  it("origen distinto o ausente: rechazado antes de tocar nada", async () => {
    headerMap = { origin: "https://evil.example", host: "app.test" };
    expect((await submit(PASSWORD)).error).toBeTruthy();
    headerMap = { host: "app.test" };
    expect((await submit(PASSWORD)).error).toBeTruthy();
    expect(rpc).not.toHaveBeenCalled();
  });

  it("opción no configurada: rechazada", async () => {
    vi.stubEnv("ADMIN_BACKUP_PASSWORD", "corta");
    expect((await submit("corta")).error).toBeTruthy();
    expect(rpc).not.toHaveBeenCalled();
  });

  it("si el registro de auditoría falla, no se concede la cookie", async () => {
    rpc.mockResolvedValue({ data: true, error: null });
    logAdmin.mockRejectedValue(new Error("audit"));
    await expect(submit(PASSWORD)).rejects.toThrow("audit");
    expect(set).not.toHaveBeenCalled();
  });
});
