import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { catalog } from "@/content/catalog";
import { SITE } from "@/content/site";
import { socialMetadata } from "@/lib/og-metadata";
import { GET as openapi } from "@/app/api/v1/openapi.json/route";
import { llmsFullTxt, llmsTxt } from "@/server/agent-markdown";
import { mcpServerCard } from "@/server/mcp-info";
import { securityTxt } from "@/server/security-txt";

const envOverrides = Boolean(process.env.NEXT_PUBLIC_MCP_URL || process.env.NEXT_PUBLIC_API_URL);

describe("API y MCP en el dominio raíz (los subdominios mcp. y api. no existen en DNS)", () => {
  it.skipIf(envOverrides)("por defecto apuntan a /api/mcp y /api/v1 del dominio raíz", () => {
    expect(SITE.mcpUrl).toBe("https://asesoriafiscaldigital.es/api/mcp");
    expect(SITE.apiUrl).toBe("https://asesoriafiscaldigital.es/api/v1");
  });
  it("llms.txt, llms-full.txt, la server card y OpenAPI usan esas direcciones", async () => {
    const spec = await (openapi() as Response).json();
    expect(spec.servers).toEqual([{ url: SITE.apiUrl }]);
    expect(llmsTxt()).toContain(SITE.mcpUrl);
    expect(llmsFullTxt()).toContain(SITE.apiUrl);
    expect(mcpServerCard().endpoint).toBe(SITE.mcpUrl);
  });
  it.skipIf(envOverrides)("ninguna salida anuncia un subdominio mcp. o api.", async () => {
    const spec = await (openapi() as Response).json();
    for (const text of [llmsTxt(), llmsFullTxt(), JSON.stringify(mcpServerCard()), JSON.stringify(spec)]) {
      expect(text).not.toMatch(/\/\/(mcp|api)\.asesoriafiscaldigital\.es/);
    }
  });
});

describe("socialMetadata (Open Graph y Twitter de cada página)", () => {
  it("siempre lleva tipo, sitio, idioma e imagen, y la card de Twitter con imagen", () => {
    const m = socialMetadata({ title: "T", description: "D", path: "/x/" });
    expect(m.openGraph).toMatchObject({ type: "website", siteName: SITE.brand, locale: "es_ES", url: "/x/", title: "T", description: "D" });
    expect(m.openGraph).toHaveProperty("images.0.url", "/opengraph-image");
    expect(m.openGraph).toHaveProperty("images.0.width", 1200);
    expect(m.twitter).toMatchObject({ card: "summary_large_image", title: "T", description: "D" });
    expect(m.twitter).toHaveProperty("images.0.url", "/opengraph-image");
  });
  it("artículo con imagen propia y datos de artículo", () => {
    const m = socialMetadata({ type: "article", title: "T", description: "D", path: "/g/", image: { url: "/og/guia/x.png", alt: "A" }, article: { publishedTime: "2026-12-01" } });
    expect(m.openGraph).toMatchObject({ type: "article", publishedTime: "2026-12-01" });
    expect(m.openGraph).toHaveProperty("images.0.url", "/og/guia/x.png");
  });
});

/** Next REEMPLAZA el openGraph del layout: toda página que declare el suyo debe traer sitio, idioma e imagen. */
describe("ninguna página declara openGraph sin sitio, idioma e imagen", () => {
  const walk = (dir: string): string[] => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? walk(join(dir, f)) : [join(dir, f)]));
  const files = [...walk("src/app"), ...walk("src/components")].filter((f) => /\.(ts|tsx)$/.test(f));
  it("los archivos con openGraph usan socialMetadata o lo completan a mano", () => {
    const offenders = files.filter((f) => {
      const src = readFileSync(f, "utf8");
      if (!/\bopenGraph\b/.test(src)) return false;
      if (f.replace(/\\/g, "/").endsWith("src/app/layout.tsx")) return false; // el layout es la base heredada
      return !src.includes("socialMetadata(") && !(src.includes("siteName") && src.includes("locale") && src.includes("images"));
    });
    expect(offenders).toEqual([]);
  });
});

describe("security.txt (RFC 9116)", () => {
  it("contacto del sitio y Expires a un año", () => {
    const txt = securityTxt(new Date("2026-12-06T10:00:00Z"));
    expect(txt).toContain(`Contact: mailto:${SITE.contact.email}`);
    expect(txt).toContain("Expires: 2027-12-06T10:00:00.000Z");
    expect(txt).toContain(`Canonical: ${SITE.url}/.well-known/security.txt`);
    expect(txt.endsWith("\n")).toBe(true);
  });
});

describe("títulos del catálogo", () => {
  it("ninguna entrada del catálogo supera los 65 caracteres", () => {
    for (const e of catalog()) {
      expect(e.title.length, `${e.path}: ${e.title}`).toBeLessThanOrEqual(65);
    }
  });
});
