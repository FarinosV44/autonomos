import { describe, expect, it } from "vitest";
import { getScriptNonceFromHeader } from "next/dist/server/app-render/get-script-nonce-from-header";
import { buildCsp, createNonce, isPrivateAreaPath, isStrictCspPath } from "@/lib/security/csp";

const directive = (csp: string, name: string) => csp.split(";").map((d) => d.trim()).find((d) => d.split(" ")[0] === name);
const SUPABASE = "https://proyecto.supabase.co";

describe("createNonce", () => {
  it("son 16 bytes en base64 (24 caracteres con relleno)", () => {
    const n = createNonce();
    expect(n).toMatch(/^[A-Za-z0-9+/]{22}==$/);
    expect(Buffer.from(n, "base64")).toHaveLength(16);
  });
  it("es distinto en cada llamada", () => {
    const all = new Set(Array.from({ length: 500 }, () => createNonce()));
    expect(all.size).toBe(500);
  });
});

describe("buildCsp estricta (con nonce)", () => {
  const nonce = createNonce();
  const csp = buildCsp({ nonce, dev: false, production: false, supabaseUrl: SUPABASE });

  it("script-src: self, nonce y strict-dynamic, sin unsafe-inline ni unsafe-eval", () => {
    expect(directive(csp, "script-src")).toBe(`script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`);
  });
  it("style-src sigue con unsafe-inline y SIN nonce (un nonce anularía unsafe-inline)", () => {
    expect(directive(csp, "style-src")).toBe("style-src 'self' 'unsafe-inline'");
    expect(csp.match(/nonce-/g)).toHaveLength(1);
  });
  it("sin handlers en línea, formularios solo a self y Stripe, resto de directivas de base", () => {
    expect(directive(csp, "script-src-attr")).toBe("script-src-attr 'none'");
    expect(directive(csp, "form-action")).toBe("form-action 'self' https://checkout.stripe.com https://billing.stripe.com");
    expect(directive(csp, "default-src")).toBe("default-src 'self'");
    expect(directive(csp, "frame-ancestors")).toBe("frame-ancestors 'none'");
    expect(directive(csp, "object-src")).toBe("object-src 'none'");
    expect(directive(csp, "base-uri")).toBe("base-uri 'none'");
    expect(directive(csp, "connect-src")).toBe(`connect-src 'self' ${SUPABASE}`);
  });
  it("unsafe-eval solo en desarrollo", () => {
    expect(directive(buildCsp({ nonce, dev: true, production: false }), "script-src")).toContain("'unsafe-eval'");
    expect(csp).not.toContain("unsafe-eval");
  });
  it("rechaza un nonce que pueda inyectar fuentes en la cabecera", () => {
    for (const bad of ["a' 'unsafe-inline", 'a"b', "a b", "a;b", ""]) {
      expect(() => buildCsp({ nonce: bad, dev: false, production: false })).toThrow();
    }
  });
  it("el extractor de Next (get-script-nonce-from-header) devuelve exactamente nuestro nonce", () => {
    // Fija el contrato con Next: si una actualización cambia cómo lee el nonce, este test falla antes que producción.
    // `script-src-attr` va DESPUÉS de `script-src`: Next elige la primera directiva que empieza por "script-src".
    expect(getScriptNonceFromHeader(csp)).toBe(nonce);
    expect(csp.indexOf("script-src ")).toBeLessThan(csp.indexOf("script-src-attr"));
  });
});

describe("buildCsp laxa (línea base de next.config)", () => {
  const csp = buildCsp({ dev: false, production: false, supabaseUrl: SUPABASE });
  it("script-src con unsafe-inline y sin nonce; style-src igual que la estricta", () => {
    expect(directive(csp, "script-src")).toBe("script-src 'self' 'unsafe-inline'");
    expect(directive(csp, "style-src")).toBe("style-src 'self' 'unsafe-inline'");
    expect(csp).not.toContain("nonce-");
    expect(getScriptNonceFromHeader(csp)).toBeUndefined();
  });
  it("mantiene script-src-attr none y form-action de Stripe", () => {
    expect(directive(csp, "script-src-attr")).toBe("script-src-attr 'none'");
    expect(directive(csp, "form-action")).toContain("https://checkout.stripe.com");
  });
});

describe("upgrade-insecure-requests", () => {
  it("solo con SITE_ENV=production", () => {
    expect(directive(buildCsp({ dev: false, production: true }), "upgrade-insecure-requests")).toBeDefined();
    expect(buildCsp({ dev: false, production: false })).not.toContain("upgrade-insecure-requests");
    expect(buildCsp({ nonce: createNonce(), dev: false, production: true })).toContain("upgrade-insecure-requests");
  });
});

describe("isStrictCspPath", () => {
  it.each([
    "/app/", "/app", "/app/facturas/nueva/", "/admin/", "/admin/usuarios/", "/acceso/", "/registro/", "/recuperar/", "/precios/", "/precios", "/aceptar-condiciones/", "/auth/confirm/",
  ])("%s es estricta", (p) => expect(isStrictCspPath(p)).toBe(true));

  it.each([
    "/", "/herramientas/", "/calculadora-autonomos/", "/modelos/modelo-303/", "/legal/privacidad/", "/mcp/", "/api/v1/vat",
    "/applet/", "/application/", "/administracion/", "/acceso-denegado/", "/precios-autonomos/", "/auth/callback/", "/x/app/",
  ])("%s es laxa", (p) => expect(isStrictCspPath(p)).toBe(false));
});

describe("rutas codificadas, con mayúsculas o con barras repetidas (falla cerrado)", () => {
  it.each(["/%61cceso/", "/acce%73o/", "/%41cceso/", "/ACCESO/", "//acceso/", "/%61pp/facturas/", "/%70recios/", "/Registro/", "/%61CCESO/"])(
    "%s es estricta",
    (p) => expect(isStrictCspPath(p)).toBe(true),
  );
  it("una secuencia % mal formada no lanza y se evalúa en bruto", () => {
    expect(isStrictCspPath("/acceso/%E0%A4%A/")).toBe(true);
    expect(isStrictCspPath("/herramientas/%E0%A4%A/")).toBe(false);
  });
  it("isPrivateAreaPath cubre /app y /admin en todas sus variantes y nada más", () => {
    for (const p of ["/app", "/app/", "/admin/x/", "/%61pp/", "/%41dmin/", "//app/"]) expect(isPrivateAreaPath(p)).toBe(true);
    for (const p of ["/", "/applet/", "/acceso/", "/precios/", "/administracion/"]) expect(isPrivateAreaPath(p)).toBe(false);
  });
});

describe("buildCsp con analytics (Google Tag Manager tras consentimiento)", () => {
  const nonce = createNonce();
  const GTM = "https://www.googletagmanager.com";
  const base = buildCsp({ nonce, dev: false, production: false, supabaseUrl: SUPABASE });
  const lax = buildCsp({ dev: false, production: false, supabaseUrl: SUPABASE, analytics: true });
  const strict = buildCsp({ nonce, dev: false, production: false, supabaseUrl: SUPABASE, analytics: true });

  it("por defecto no se abre ningún origen de Google (rutas excluidas)", () => {
    expect(base).not.toMatch(/google/);
  });
  it("laxa: añade el origen a script-src, connect-src e img-src y nada más", () => {
    expect(directive(lax, "script-src")).toBe(`script-src 'self' 'unsafe-inline' ${GTM}`);
    expect(directive(lax, "connect-src")).toBe(
      `connect-src 'self' ${SUPABASE} https://www.google-analytics.com https://*.google-analytics.com https://*.analytics.google.com ${GTM}`,
    );
    expect(directive(lax, "img-src")).toBe(`img-src 'self' data: blob: ${GTM} https://*.google-analytics.com`);
  });
  it("estricta: mantiene nonce y strict-dynamic, sin unsafe-inline, y el extractor de Next sigue viendo el nonce", () => {
    expect(directive(strict, "script-src")).toBe(`script-src 'self' 'nonce-${nonce}' 'strict-dynamic' ${GTM}`);
    expect(strict).not.toMatch(/script-src[^;]*'unsafe-inline'/);
    expect(getScriptNonceFromHeader(strict)).toBe(nonce);
  });
  it("sin iframe de GTM (el noscript cargaría sin consentimiento): no hay frame-src y default-src sigue en self", () => {
    expect(directive(lax, "frame-src")).toBeUndefined();
    expect(directive(strict, "frame-src")).toBeUndefined();
    expect(directive(strict, "default-src")).toBe("default-src 'self'");
  });
  it("el resto de directivas no cambia", () => {
    const rest = (c: string) => c.split(";").map((d) => d.trim()).filter((d) => !/^(script-src|connect-src|img-src) /.test(d));
    expect(rest(strict)).toEqual(rest(base));
  });
});
