import { describe, expect, it, vi } from "vitest";
import {
  ACCEPT_ALL,
  CONSENT_COOKIE,
  CONSENT_MAX_AGE_DAYS,
  CONSENT_VERSION,
  REJECT_ALL,
  cookieValue,
  parseConsent,
  serializeConsent,
} from "@/lib/consent/consent";
import { CONSENT_DEFAULT, GTM_ID, GTM_SRC, createGoogleConsent, consentUpdateFor, shouldLoadGtm, type GoogleEnv } from "@/lib/consent/google";
import { isAnalyticsExcludedPath } from "@/lib/security/csp";

const NOW = Date.UTC(2026, 11, 1, 12, 0, 0);
const DAY = 86_400_000;

describe("almacenamiento de la elección", () => {
  it("ida y vuelta con versión y fecha", () => {
    const raw = serializeConsent({ analytics: true, marketing: false }, NOW);
    expect(parseConsent(raw, NOW + 1000)).toEqual({ v: CONSENT_VERSION, analytics: true, marketing: false, t: NOW });
  });
  it("vigencia de 12 meses: vale a los 364 días y caduca a los 366", () => {
    expect(CONSENT_MAX_AGE_DAYS).toBe(365);
    const raw = serializeConsent(ACCEPT_ALL, NOW);
    expect(parseConsent(raw, NOW + 364 * DAY)).not.toBeNull();
    expect(parseConsent(raw, NOW + 366 * DAY)).toBeNull();
  });
  it("otra versión se ignora (hay que volver a preguntar)", () => {
    const old = encodeURIComponent(JSON.stringify({ v: CONSENT_VERSION - 1, analytics: true, marketing: true, t: NOW }));
    const future = encodeURIComponent(JSON.stringify({ v: CONSENT_VERSION + 1, analytics: true, marketing: true, t: NOW }));
    expect(parseConsent(old, NOW)).toBeNull();
    expect(parseConsent(future, NOW)).toBeNull();
  });
  it("rechaza valores ausentes, corruptos, mal tipados o con fecha futura", () => {
    for (const raw of [null, undefined, "", "no-json", "%E0%A4%A", encodeURIComponent("[]"), encodeURIComponent("null")]) {
      expect(parseConsent(raw, NOW)).toBeNull();
    }
    const bad = (o: object) => encodeURIComponent(JSON.stringify({ v: CONSENT_VERSION, analytics: true, marketing: false, t: NOW, ...o }));
    expect(parseConsent(bad({ analytics: "true" }), NOW)).toBeNull();
    expect(parseConsent(bad({ marketing: 1 }), NOW)).toBeNull();
    expect(parseConsent(bad({ t: "hoy" }), NOW)).toBeNull();
    expect(parseConsent(bad({ t: NOW + 30 * DAY }), NOW)).toBeNull();
  });
  it("extrae la cookie de document.cookie", () => {
    const raw = serializeConsent(REJECT_ALL, NOW);
    expect(cookieValue(`a=1; ${CONSENT_COOKIE}=${raw}; b=2`, CONSENT_COOKIE)).toBe(raw);
    expect(cookieValue("a=1; b=2", CONSENT_COOKIE)).toBeNull();
    expect(cookieValue("xafd_consent=1", CONSENT_COOKIE)).toBeNull();
  });
});

describe("Consent Mode v2", () => {
  it("por defecto todo denegado salvo funcionalidad y seguridad, con wait_for_update 500", () => {
    expect(CONSENT_DEFAULT).toEqual({
      ad_storage: "denied",
      ad_user_data: "denied",
      ad_personalization: "denied",
      analytics_storage: "denied",
      functionality_storage: "granted",
      security_storage: "granted",
      wait_for_update: 500,
    });
  });
  it("la actualización refleja las categorías", () => {
    expect(consentUpdateFor({ analytics: true, marketing: false })).toEqual({
      ad_storage: "denied",
      ad_user_data: "denied",
      ad_personalization: "denied",
      analytics_storage: "granted",
    });
    expect(consentUpdateFor({ analytics: false, marketing: true })).toMatchObject({ ad_storage: "granted", ad_user_data: "granted", ad_personalization: "granted", analytics_storage: "denied" });
  });
});

function fakeEnv() {
  const calls: string[] = [];
  const env: GoogleEnv = {
    gtag: vi.fn((...a: unknown[]) => void calls.push(`gtag:${a[0]}:${a[1] instanceof Date ? "date" : (a[1] as string)}`)),
    pushData: vi.fn(() => void calls.push("push")),
    loadScript: vi.fn((src: string) => void calls.push(`script:${src}`)),
    purgeCookies: vi.fn(() => void calls.push("purge")),
    now: () => NOW,
  };
  return { env, calls };
}

describe("carga de GTM en modo avanzado (todo denegado por defecto)", () => {
  it("antes de elegir: gtm.js se carga una vez, siempre DESPUÉS del consentimiento por defecto denegado", () => {
    const { env, calls } = fakeEnv();
    const g = createGoogleConsent(env);
    g.apply(null);
    g.apply(null);
    expect(env.loadScript).toHaveBeenCalledTimes(1);
    expect(g.isLoaded()).toBe(true);
    expect(calls[0]).toBe("gtag:consent:default");
    expect(calls.indexOf("gtag:consent:default")).toBeLessThan(calls.indexOf(`script:${GTM_SRC}`));
    expect(calls).not.toContain("gtag:consent:update");
  });
  it("rechazar: se mantiene denegado y se limpian las cookies de Google", () => {
    const { env } = fakeEnv();
    const g = createGoogleConsent(env);
    g.apply(REJECT_ALL);
    expect(env.gtag).toHaveBeenCalledWith("consent", "update", expect.objectContaining({ analytics_storage: "denied", ad_storage: "denied" }));
    expect(env.purgeCookies).toHaveBeenCalledWith({ analytics: true, marketing: true });
  });
  it("con una elección ya guardada al cargar la página, la actualización va ANTES de gtm.js (la página vista sale con el consentimiento real, no G100)", () => {
    const { env, calls } = fakeEnv();
    createGoogleConsent(env).apply(ACCEPT_ALL);
    expect(calls.indexOf("gtag:consent:default")).toBe(0);
    expect(calls.indexOf("gtag:consent:update")).toBeLessThan(calls.indexOf("push"));
    expect(calls.indexOf("push")).toBeLessThan(calls.indexOf(`script:${GTM_SRC}`));
  });
  it("aceptar analítica: carga gtm.js una sola vez, DESPUÉS del consentimiento por defecto y de la actualización", () => {
    const { env, calls } = fakeEnv();
    const g = createGoogleConsent(env);
    g.apply(null);
    g.apply({ analytics: true, marketing: false });
    g.apply(ACCEPT_ALL);
    expect(env.loadScript).toHaveBeenCalledTimes(1);
    expect(env.loadScript).toHaveBeenCalledWith(GTM_SRC);
    expect(GTM_SRC).toBe(`https://www.googletagmanager.com/gtm.js?id=${GTM_ID}`);
    const i = (s: string) => calls.indexOf(s);
    expect(i("gtag:consent:default")).toBe(0);
    expect(i("gtag:consent:default")).toBeLessThan(i("gtag:consent:update"));
    expect(calls.filter((c) => c === "gtag:consent:default")).toHaveLength(1);
  });
  it("retirar la analítica después de aceptar: actualiza a denegado y borra solo las cookies de analítica", () => {
    const { env } = fakeEnv();
    const g = createGoogleConsent(env);
    g.apply(ACCEPT_ALL);
    g.apply({ analytics: false, marketing: true });
    expect(env.gtag).toHaveBeenLastCalledWith("consent", "update", expect.objectContaining({ analytics_storage: "denied", ad_storage: "granted" }));
    expect(env.purgeCookies).toHaveBeenCalledWith({ analytics: true, marketing: false });
    expect(env.loadScript).toHaveBeenCalledTimes(1);
  });
  it("shouldLoadGtm exige alguna categoría concedida", () => {
    expect(shouldLoadGtm(null)).toBe(false);
    expect(shouldLoadGtm(REJECT_ALL)).toBe(false);
    expect(shouldLoadGtm({ analytics: true, marketing: false })).toBe(true);
  });
});

describe("alcance: rutas sin Google Tag Manager", () => {
  it.each(["/app/", "/app/facturas/", "/admin/", "/acceso/", "/acceso/mfa/", "/registro/", "/recuperar/", "/aceptar-condiciones/", "/auth/callback/", "/%61cceso/", "/ADMIN/", "//app/"])(
    "%s excluida",
    (p) => expect(isAnalyticsExcludedPath(p)).toBe(true),
  );
  it.each(["/", "/precios/", "/herramientas/", "/legal/cookies/", "/applet/", "/acceso-denegado/", "/autonomos/", "/ruta-que-no-existe/"])("%s incluida", (p) =>
    expect(isAnalyticsExcludedPath(p)).toBe(false),
  );
});
