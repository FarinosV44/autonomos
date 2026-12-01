import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { DataProtectionNotice } from "@/components/auth/DataProtectionNotice";
import { GoogleButton, OrDivider } from "@/components/auth/GoogleButton";
import { TermsAcceptance } from "@/components/auth/TermsAcceptance";
import { VerifyEmailScreen, webmailUrl } from "@/components/auth/VerifyEmailScreen";
import { SITE } from "@/content/site";
import { AUTH_ERRORS, CONSENT_COOKIE, authErrorMessage, callbackUrl, consentCookie, googleAuthEnabled, hasConsentCookie, startGoogleSignIn } from "@/lib/auth/google";
import { buildCsp } from "@/lib/security/csp";

describe("bandera NEXT_PUBLIC_AUTH_GOOGLE_ENABLED", () => {
  it("solo el literal «true» muestra el botón", () => {
    const env = (v?: string) => ({ NEXT_PUBLIC_AUTH_GOOGLE_ENABLED: v }) as unknown as NodeJS.ProcessEnv;
    expect(googleAuthEnabled(env("true"))).toBe(true);
    for (const v of [undefined, "", "false", "TRUE", "1", "yes", " true"]) expect(googleAuthEnabled(env(v)), String(v)).toBe(false);
  });
});

describe("inicio del flujo OAuth", () => {
  it("pide Google con la URL de retorno del propio sitio y el destino codificado", async () => {
    const signInWithOAuth = vi.fn(async () => ({ error: null }));
    const err = await startGoogleSignIn({ signInWithOAuth }, "https://asesoriafiscaldigital.es", "/app/libros/?a=1&b=2");
    expect(err).toBeNull();
    expect(signInWithOAuth).toHaveBeenCalledWith({
      provider: "google",
      options: { redirectTo: "https://asesoriafiscaldigital.es/auth/callback/?next=%2Fapp%2Flibros%2F%3Fa%3D1%26b%3D2", queryParams: { prompt: "select_account" } },
    });
  });

  it("un fallo se traduce a un mensaje sin filtrar el texto de Supabase", async () => {
    const msg = await startGoogleSignIn({ signInWithOAuth: async () => ({ error: { message: "Unsupported provider: provider is not enabled" } }) }, "http://localhost:3217", "/app/");
    expect(msg).toMatch(/No hemos podido abrir Google/);
    expect(msg).not.toMatch(/provider/i);
  });

  it("callbackUrl no deja pasar un destino con parámetros sin codificar", () => {
    expect(callbackUrl("http://localhost:3217", "/app/?x=1&y=2")).toBe("http://localhost:3217/auth/callback/?next=%2Fapp%2F%3Fx%3D1%26y%3D2");
  });
});

describe("marca de aceptación y mensajes de error", () => {
  it("la cookie es de 10 min, SameSite=Lax y Secure solo en https", () => {
    expect(consentCookie(true)).toBe(`${CONSENT_COOKIE}=1; Path=/; Max-Age=600; SameSite=Lax; Secure`);
    expect(consentCookie(false)).not.toContain("Secure");
    expect(hasConsentCookie(`a=b; ${CONSENT_COOKIE}=1; c=d`)).toBe(true);
    expect(hasConsentCookie(`${CONSENT_COOKIE}=0`)).toBe(false);
    expect(hasConsentCookie(null)).toBe(false);
  });

  it("solo los códigos conocidos muestran mensaje (nada de texto arbitrario de la URL)", () => {
    for (const k of Object.keys(AUTH_ERRORS)) expect(authErrorMessage(k)).toBe(AUTH_ERRORS[k]);
    expect(authErrorMessage("<script>alert(1)</script>")).toBeNull();
    expect(authErrorMessage("constructor")).toBeNull();
    expect(authErrorMessage("__proto__")).toBeNull();
    expect(authErrorMessage(null)).toBeNull();
  });
});

describe("la CSP no necesita cambios para OAuth", () => {
  it("el redirect a Google/Supabase es una navegación del navegador (signInWithOAuth → location.assign): form-action y connect-src siguen sin Google", () => {
    const csp = buildCsp({ nonce: "AAAAAAAAAAAAAAAAAAAAAA==", dev: false, production: true, supabaseUrl: "https://abc.supabase.co" });
    expect(csp).not.toMatch(/accounts\.google\.com/);
    expect(csp).toMatch(/form-action 'self' https:\/\/checkout\.stripe\.com https:\/\/billing\.stripe\.com(;|$)/);
    expect(csp).toContain("connect-src 'self' https://abc.supabase.co");
    expect(csp).toMatch(/script-src 'self' 'nonce-[^']+' 'strict-dynamic'(;|$)/);
  });
});

describe("componentes de la pantalla de acceso", () => {
  it("botón de Google: texto oficial en español, G decorativa y nombre accesible por el texto", () => {
    const html = renderToStaticMarkup(createElement(GoogleButton, { onClick: () => {} }));
    expect(html).toContain("Continuar con Google");
    expect(html).toMatch(/<svg[^>]*aria-hidden="true"/);
    expect(html).toContain('type="button"');
    expect(html).not.toMatch(/ disabled=/);
    expect(renderToStaticMarkup(createElement(GoogleButton, { onClick: () => {}, busy: true }))).toMatch(/ disabled=""/);
  });

  it("separador «o con tu correo»", () => {
    expect(renderToStaticMarkup(createElement(OrDivider, null, "o con tu correo"))).toContain('role="separator"');
  });

  it("aviso de protección de datos: responsable, finalidad, base, derechos y enlace a privacidad", () => {
    const html = renderToStaticMarkup(createElement(DataProtectionNotice));
    for (const t of ["Responsable", "Finalidad", "Base jurídica", "Derechos", SITE.brand, "/legal/privacidad/", `mailto:${SITE.contact.email}`]) expect(html, t).toContain(t);
  });

  it("casilla de aceptación: enlaces a páginas legales que existen y aria-invalid con error", () => {
    const html = renderToStaticMarkup(createElement(TermsAcceptance, { checked: false, onChange: () => {}, error: "Falta aceptar" }));
    for (const href of ["/legal/condiciones/", "/legal/aviso-legal/", "/legal/privacidad/"]) expect(html).toContain(`href="${href}"`);
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain("Falta aceptar");
  });

  it("«revisa tu correo»: muestra la dirección escapada, reenvío con espera y acceso a la bandeja", () => {
    const html = renderToStaticMarkup(createElement(VerifyEmailScreen, { email: "ana@gmail.com", redirectTo: "http://x/auth/callback/", onChangeEmail: () => {} }));
    expect(html).toContain("Revisa tu correo");
    expect(html).toContain("ana@gmail.com");
    expect(html).toContain("https://mail.google.com/mail/u/0/");
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*data-testid="resend"/);
    expect(html).toContain("spam");
    const xss = renderToStaticMarkup(createElement(VerifyEmailScreen, { email: '"><img src=x onerror=alert(1)>@x.es', redirectTo: "http://x/", onChangeEmail: () => {} }));
    expect(xss).not.toContain("<img");
  });

  it("webmailUrl: solo proveedores conocidos", () => {
    expect(webmailUrl("a@outlook.es")).toContain("outlook.live.com");
    expect(webmailUrl("a@empresa.es")).toBeNull();
    expect(webmailUrl("sin-arroba")).toBeNull();
  });
});
