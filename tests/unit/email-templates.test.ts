import { describe, expect, it } from "vitest";
import { escapeHtml, oneLine } from "@/server/email/escape";
import { renderEmailHtml, renderEmailText, emailBaseUrl } from "@/server/email/layout";
import { EMAIL_KINDS, formatMadridDateTime, renderLoginAlertEmail, renderWelcomeEmail, sampleEmail } from "@/server/email/templates";
import { describeUserAgent, UNKNOWN_DEVICE } from "@/server/email/user-agent";

const XSS = `<script>alert("x")</script><img src=x onerror=alert(1)>`;

describe("escape", () => {
  it("escapa los cinco caracteres peligrosos", () => {
    expect(escapeHtml(`<a href="x" onclick='y'>&</a>`)).toBe("&lt;a href=&quot;x&quot; onclick=&#39;y&#39;&gt;&amp;&lt;/a&gt;");
  });
  it("oneLine quita saltos y controles", () => {
    expect(oneLine("Ana\r\nBcc: x@y.es z")).toBe("Ana Bcc: x@y.es z");
  });
});

describe("plantillas de correo", () => {
  it("un nombre con HTML se escapa en el HTML y no inventa líneas en el texto", () => {
    const e = renderWelcomeEmail({ name: `${XSS}\nAsunto falso` });
    expect(e.html).not.toContain("<script>");
    expect(e.html).not.toMatch(/<img src=x/);
    expect(e.html).toContain("&lt;script&gt;");
    expect(e.text).not.toContain("\nAsunto falso");
  });

  it("el User-Agent nunca llega al correo: solo textos fijos", () => {
    expect(describeUserAgent(XSS)).toBe(UNKNOWN_DEVICE);
    expect(describeUserAgent(`Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 ${XSS}`)).toBe("Chrome en Windows");
    expect(describeUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1")).toBe("Safari en iPhone");
    expect(describeUserAgent("Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:133.0) Gecko/20100101 Firefox/133.0")).toBe("Firefox en macOS");
    expect(describeUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 Edg/131.0")).toBe("Edge en Windows");
    expect(describeUserAgent(null)).toBe(UNKNOWN_DEVICE);
    // Aunque la plantilla recibiera un dispositivo hostil, se escapa.
    const e = renderLoginAlertEmail({ at: new Date(), method: "password", device: XSS });
    expect(e.html).not.toContain("<script>");
  });

  it("aviso de inicio de sesión: hora de Madrid, método, sin IP, enlaces a seguridad y a cambiar la contraseña", () => {
    const e = renderLoginAlertEmail({ at: new Date("2026-07-01T10:05:00Z"), method: "google", device: "Chrome en Android" }, { baseUrl: "https://asesoriafiscaldigital.es" });
    expect(e.text).toContain("1 de julio de 2026, 12:05 (hora de Madrid)");
    expect(e.text).toContain("Google");
    expect(e.text).toContain("Chrome en Android (aproximado)");
    expect(e.text).toContain("https://asesoriafiscaldigital.es/app/ajustes/seguridad/");
    expect(e.text).toContain("https://asesoriafiscaldigital.es/recuperar/");
    expect(e.text).toMatch(/no has sido tú/i);
    expect(e.text).not.toMatch(/\bIP\b|\d+\.\d+\.\d+\.\d+/);
  });

  it("todas: documento completo, preheader, colores de la marca, logotipo PNG con origen absoluto y texto plano sin HTML", () => {
    for (const kind of EMAIL_KINDS) {
      const e = sampleEmail(kind, { baseUrl: "https://asesoriafiscaldigital.es" });
      expect(e.subject.length, kind).toBeGreaterThan(5);
      expect(e.subject, kind).not.toMatch(/[\r\n]/);
      expect(e.html.startsWith("<!doctype html>"), kind).toBe(true);
      expect(e.html, kind).toContain('lang="es"');
      expect(e.html, kind).toContain("#0c1c3d");
      expect(e.html, kind).toContain("#1f6f5c");
      expect(e.html, kind).toContain('src="https://asesoriafiscaldigital.es/icons/email-96/"');
      expect(e.html, kind).toContain("prefers-color-scheme: dark");
      expect(e.html, kind).toContain("comercial@asesoriafiscaldigital.es");
      expect(e.text, kind).not.toMatch(/<[a-z!/]/i);
      expect(e.text, kind).toContain("comercial@asesoriafiscaldigital.es");
      expect(e.text.split("\n")[0], kind).toBe(e.html.match(/<h1[^>]*>([^<]+)<\/h1>/)![1]);
      // Nada de teléfonos ni promesas comerciales en correos de servicio.
      expect(e.text, kind).not.toMatch(/960 382 362|687 128 139|gratis|garantizad/i);
    }
  });

  it("el preheader va oculto al principio del cuerpo", () => {
    const html = renderEmailHtml({ preheader: "Vista previa <b>", heading: "Título", paragraphs: ["Uno"] });
    expect(html).toMatch(/<body[^>]*>\s*<div style="display:none;[^"]*">Vista previa &lt;b&gt;/);
  });

  it("texto plano: título, párrafos, ficha y enlaces", () => {
    const t = renderEmailText({ preheader: "p", heading: "Título", paragraphs: ["Uno", "Dos"], card: { rows: [{ label: "Fecha", value: "hoy" }] }, primary: { label: "Ir", href: "https://x.es/a" } });
    expect(t).toContain("Título\n\nUno\n\nDos\n\n- Fecha: hoy\n\nIr: https://x.es/a");
  });

  it("solo admite un origen http(s) como base de los enlaces", () => {
    expect(emailBaseUrl({ baseUrl: "javascript:alert(1)" })).toBe("https://asesoriafiscaldigital.es");
    expect(emailBaseUrl({ baseUrl: "https://staging.example.es/" })).toBe("https://staging.example.es");
  });

  it("la hora de Madrid respeta el horario de invierno y de verano", () => {
    expect(formatMadridDateTime(new Date("2026-01-15T23:30:00Z"))).toBe("16 de enero de 2026, 00:30 (hora de Madrid)");
    expect(formatMadridDateTime(new Date("2026-08-15T22:30:00Z"))).toBe("16 de agosto de 2026, 00:30 (hora de Madrid)");
  });
});
