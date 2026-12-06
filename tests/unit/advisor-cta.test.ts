import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AdvisorCta } from "@/components/advisory/AdvisorCta";
import { TOOL_SERVICE } from "@/content/advisor";
import { getPlan } from "@/content/pricing";
import { ACTIVE_SERVICES } from "@/content/services";
import { SITE } from "@/content/site";
import { advisorRequestHref, phoneHref, whatsappHref } from "@/lib/contact-links";
import { formatEur } from "@/lib/format";
import { TOOLS } from "@/content/tools";

const html = (servicio?: string | null) => renderToStaticMarkup(createElement(AdvisorCta, { servicio }));

describe("AdvisorCta", () => {
  it("lleva al formulario real (#solicitud) y muestra el precio más bajo del plan, el teléfono y el WhatsApp de la fuente única", () => {
    const h = html();
    expect(h).toContain("¿Prefieres que lo revise un asesor?");
    expect(h).toContain('href="/con-asesor/#solicitud"');
    const lowest = Math.min(...(getPlan("profesional").tiers ?? []).map((t) => t.monthly));
    expect(h).toContain(formatEur(lowest));
    expect(h).toContain(`href="${phoneHref()}"`);
    expect(h).toContain(`href="tel:${SITE.contact.phoneIntl}"`);
    expect(h).toContain(SITE.contact.phone);
    expect(h).toContain("https://wa.me/" + SITE.contact.whatsappIntl.replace("+", ""));
    expect(h).toContain("sin permanencia");
  });

  it("añade ?servicio= solo si el id está en el catálogo activo", () => {
    expect(html("trimestrales")).toContain('href="/con-asesor/?servicio=trimestrales#solicitud"');
    expect(html("no-existe")).toContain('href="/con-asesor/#solicitud"');
    expect(html("no-existe")).not.toContain("servicio=");
    expect(advisorRequestHref("x&y", ["x&y"])).toBe("/con-asesor/?servicio=x%26y#solicitud");
  });

  it("el WhatsApp abre en pestaña nueva y lo avisa a los lectores de pantalla", () => {
    expect(html()).toMatch(/rel="noopener noreferrer"[^>]*>.*se abre en una pestaña nueva/s);
  });
});

describe("servicios sugeridos desde las calculadoras", () => {
  it("cada entrada de TOOL_SERVICE es un servicio activo del catálogo", () => {
    const ids = ACTIVE_SERVICES().map((s) => s.id);
    for (const [slug, id] of Object.entries(TOOL_SERVICE)) expect(ids, `${slug} → ${id}`).toContain(id);
  });

  it("las calculadoras con entrada existen (herramienta o página propia)", () => {
    const own = new Set(["calendario-fiscal", "decisiones-autonomo-2027", "calculadora-amortizacion"]);
    for (const slug of Object.keys(TOOL_SERVICE)) expect(own.has(slug) || TOOLS.some((t) => t.slug === slug), slug).toBe(true);
  });
});
