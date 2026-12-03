import { describe, expect, it, vi } from "vitest";
import { qrDataUrl, cancelEnrollment, disableTotp, formatSecret, loadMfaStatus, needsMfaChallenge, normalizeTotp, startEnrollment, translateMfaError, validateTotp, verifyCode, type MfaApi, type MfaFactor } from "@/lib/mfa";
import { safeNext } from "@/lib/safe-next";

const ok = { error: null };
/** Doble de supabase.auth.mfa. */
function fake(all: MfaFactor[] = [], over: Partial<MfaApi> = {}): MfaApi & { calls: string[] } {
  const calls: string[] = [];
  const api: MfaApi = {
    listFactors: async () => ({ data: { all }, error: null }),
    enroll: async () => {
      calls.push("enroll");
      return { data: { id: "new", totp: { qr_code: "data:image/svg+xml;utf-8,<svg/>", secret: "ABCDEFGHJKLMNPQR", uri: "otpauth://totp/x" } }, error: null };
    },
    challengeAndVerify: async ({ factorId, code }) => {
      calls.push(`verify:${factorId}:${code}`);
      return code === "123456" ? ok : { error: { message: "Invalid TOTP code entered" } };
    },
    unenroll: async ({ factorId }) => {
      calls.push(`unenroll:${factorId}`);
      return ok;
    },
    getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: "aal1", nextLevel: "aal2" }, error: null }),
    ...over,
  };
  return Object.assign(api, { calls });
}
const f = (id: string, status: MfaFactor["status"], type = "totp"): MfaFactor => ({ id, factor_type: type, status });

describe("código TOTP", () => {
  it("normaliza espacios y guiones", () => {
    expect(normalizeTotp(" 123 456 ")).toBe("123456");
    expect(normalizeTotp("123-456")).toBe("123456");
  });
  it("valida 6 dígitos", () => {
    expect(validateTotp("123 456")).toBeNull();
    for (const bad of ["", "12345", "1234567", "12345a", "abcdef"]) expect(validateTotp(bad), bad).not.toBeNull();
  });
  it("la clave manual va en bloques de 4", () => {
    expect(formatSecret("ABCDEFGHJKLMNPQR")).toBe("ABCD EFGH JKLM NPQR");
    expect(formatSecret("ABCDEF")).toBe("ABCD EF");
  });
  it("traduce los errores sin filtrar el original", () => {
    expect(translateMfaError("Invalid TOTP code entered")).toMatch(/no es correcto/);
    expect(translateMfaError("Too many requests")).toMatch(/Demasiados/);
    expect(translateMfaError("AAL2 required")).toMatch(/Confirma/);
    expect(translateMfaError("boom: secret details")).not.toContain("secret");
  });
});

describe("qrDataUrl", () => {
  it("re-codifica el SVG sin codificar de Supabase y acepta lo ya codificado", () => {
    const raw = "data:image/svg+xml;utf-8,<svg xmlns=\"http://www.w3.org/2000/svg\"><rect/></svg>";
    const url = qrDataUrl(raw)!;
    expect(url.startsWith("data:image/svg+xml;charset=utf-8,%3Csvg")).toBe(true);
    expect(qrDataUrl(url)).toBe(url);
  });
  it("acepta el SVG en bruto que devuelve la versión actual de Supabase (con o sin cabecera XML)", () => {
    // Producción (03/12/2026): el QR no se veía porque llegaba como SVG sin el prefijo data:.
    for (const raw of ['<svg xmlns="http://www.w3.org/2000/svg"><rect/></svg>', '<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg"><rect/></svg>', "data:image/svg+xml;utf-8,<?xml version=\"1.0\"?><svg><rect/></svg>"]) {
      const url = qrDataUrl(raw);
      expect(url, raw).not.toBeNull();
      expect(url!.startsWith("data:image/svg+xml;charset=utf-8,")).toBe(true);
      expect(decodeURIComponent(url!.split(",")[1]!)).toContain("<svg");
    }
  });
  it("solo SVG en data URL: nada de otras imágenes, http ni scripts", () => {
    for (const bad of ["https://evil.example/qr.svg", "data:text/html,<script>alert(1)</script>", "data:image/png;base64,AAAA", "data:image/svg+xml;utf-8,hola", "javascript:alert(1)", ""]) expect(qrDataUrl(bad), bad).toBeNull();
    expect(qrDataUrl("data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=")).not.toBeNull();
  });
});

describe("needsMfaChallenge", () => {
  it("solo con factor activo (nextLevel aal2) y sesión aún aal1", () => {
    expect(needsMfaChallenge({ currentLevel: "aal1", nextLevel: "aal2" })).toBe(true);
    expect(needsMfaChallenge({ currentLevel: "aal2", nextLevel: "aal2" })).toBe(false);
    expect(needsMfaChallenge({ currentLevel: "aal1", nextLevel: "aal1" })).toBe(false);
    expect(needsMfaChallenge(null)).toBe(false);
    expect(needsMfaChallenge(undefined)).toBe(false);
  });
});

describe("destino tras el desafío (sin redirección abierta)", () => {
  it("admite /admin/ y rutas internas", () => {
    expect(safeNext("/admin/")).toBe("/admin/");
    expect(safeNext("/admin/usuarios/?q=a")).toBe("/admin/usuarios/?q=a");
  });
  it("descarta destinos externos o disfrazados", () => {
    for (const bad of ["https://evil.com", "//evil.com", "javascript:alert(1)", "evil.com"]) expect(safeNext(bad), bad).toBe("/app/");
    // Los trucos con barra invertida o tabulador se resuelven como el navegador: siempre ruta del propio sitio.
    for (const tricky of ["/\\evil.com", "/%09/evil.com", "/./\\evil.com", "/\t/evil.com"]) {
      const r = safeNext(tricky);
      expect(r.startsWith("/") && !r.startsWith("//"), tricky).toBe(true);
    }
  });
});

describe("estado y flujo", () => {
  it("loadMfaStatus: solo cuenta un TOTP verificado", async () => {
    expect(await loadMfaStatus(fake([]))).toEqual({ kind: "off" });
    expect(await loadMfaStatus(fake([f("a", "unverified")]))).toEqual({ kind: "off" });
    expect(await loadMfaStatus(fake([f("a", "verified", "phone")]))).toEqual({ kind: "off" });
    expect(await loadMfaStatus(fake([f("a", "verified")]))).toEqual({ kind: "on", factorId: "a" });
  });

  it("startEnrollment retira intentos a medias, nunca un factor activo, y devuelve QR y clave", async () => {
    const api = fake([f("old", "unverified"), f("live", "verified")]);
    const e = await startEnrollment(api);
    expect(api.calls).toEqual(["unenroll:old", "enroll"]);
    expect(e).toEqual({ factorId: "new", qr: "data:image/svg+xml;charset=utf-8,%3Csvg%2F%3E", secret: "ABCDEFGHJKLMNPQR" });
  });

  it("startEnrollment: un intento a medias que Supabase ya no lista (nombre ocupado) no bloquea la activación", async () => {
    // Producción (03/12/2026): GoTrue no devuelve los factores sin verificar en listFactors, así que no se pueden retirar y el
    // alta con el MISMO nombre falla. Cada intento usa un nombre propio.
    const used = new Set(["Aplicación de autenticación"]);
    const names: string[] = [];
    const api = fake([], {
      enroll: async ({ friendlyName }) => {
        names.push(friendlyName ?? "");
        if (used.has(friendlyName ?? "")) return { data: null, error: { message: `A factor with the friendly name "${friendlyName}" for this user already exists` } };
        return { data: { id: "new", totp: { qr_code: "data:image/svg+xml;utf-8,<svg/>", secret: "ABCDEFGHJKLMNPQR", uri: "otpauth://totp/x" } }, error: null };
      },
    });
    const e = await startEnrollment(api);
    expect(e.factorId).toBe("new");
    expect(names.every((n) => n.startsWith("Aplicación de autenticación"))).toBe(true);
    expect(new Set(names).size).toBe(names.length);
  });

  it("startEnrollment propaga el fallo de Supabase", async () => {
    const api = fake([], { enroll: async () => ({ data: null, error: { message: "nope" } }) });
    await expect(startEnrollment(api)).rejects.toThrow("nope");
  });

  it("verifyCode envía el código normalizado y falla con uno incorrecto", async () => {
    const api = fake();
    await verifyCode(api, "new", "123 456");
    expect(api.calls).toEqual(["verify:new:123456"]);
    await expect(verifyCode(api, "new", "000000")).rejects.toThrow(/Invalid TOTP/);
  });

  it("disableTotp: primero el código, luego retira el factor; con código malo no retira nada", async () => {
    const api = fake();
    await expect(disableTotp(api, "live", "000000")).rejects.toThrow();
    expect(api.calls.some((c) => c.startsWith("unenroll"))).toBe(false);
    await disableTotp(api, "live", "123456");
    expect(api.calls.at(-1)).toBe("unenroll:live");
  });

  it("cancelEnrollment retira el factor sin verificar", async () => {
    const api = fake();
    const spy = vi.spyOn(api, "unenroll");
    await cancelEnrollment(api, "new");
    expect(spy).toHaveBeenCalledWith({ factorId: "new" });
  });
});
