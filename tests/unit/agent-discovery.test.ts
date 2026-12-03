import { describe, expect, it } from "vitest";
import { catalog } from "@/content/catalog";
import { SITE } from "@/content/site";
import { llmsFullTxt, llmsTxt, pageMarkdown } from "@/server/agent-markdown";
import { mcpServerCard } from "@/server/mcp-info";
import { PUBLIC_TOOLS } from "@/server/public-tools";
import { AI_AND_SEARCH_BOTS, robotsTxt } from "@/server/robots";

describe("llms.txt y Markdown por ruta", () => {
  it("llms.txt enlaza todo el catálogo (el mismo que el sitemap), el MCP y la API", () => {
    const txt = llmsTxt();
    expect(txt.startsWith(`# ${SITE.brand}`)).toBe(true);
    for (const e of catalog()) expect(txt, e.path).toContain(`(${SITE.url}${e.path})`);
    expect(txt).toContain("/.well-known/mcp/server-card.json");
    expect(txt).toContain("/api/v1/openapi.json");
    expect(txt).toContain(SITE.mcpUrl);
  });
  it("llms-full.txt contiene el contenido de calculadoras, modelos y guías", () => {
    const full = llmsFullTxt();
    for (const h of ["# Calculadora de IVA", "# Modelo 303: simulador del IVA trimestral", "# Modelo 390", "# Modelo 347", "# Cómo darse de alta como autónomo", "# Cómo darse de baja como autónomo"]) {
      expect(full).toContain(h);
    }
  });
  it("Markdown de una herramienta: contenido, API y MCP", () => {
    const md = pageMarkdown("/calculadora-factura/")!;
    expect(md).toContain("# Calculadora de factura con IVA e IRPF");
    expect(md).toContain("calculate_invoice");
    expect(md).toContain("## Preguntas frecuentes");
  });
  it("Markdown de una guía con sus fuentes oficiales", () => {
    const md = pageMarkdown("/baja-autonomo")!;
    expect(md).toContain("## Fuentes oficiales");
    expect(md).toContain("https://www.boe.es/");
    // Cambio de requisito (2026-12-03): los servicios están abiertos y se solicitan en /con-asesor/.
    expect(md).toContain("Lo presta Praetoria Abogados con hoja de encargo");
    expect(md).toContain("/con-asesor/");
    expect(md).not.toContain("Contratación próximamente");
  });
  it("solo sirve páginas del catálogo", () => {
    expect(pageMarkdown("/app/")).toBeNull();
    expect(pageMarkdown("/no-existe/")).toBeNull();
  });
});

describe("robots.txt", () => {
  const prod = robotsTxt(true, "https://asesoriafiscaldigital.es");
  it("producción: buscadores y asistentes de IA con Content-Signal sin entrenamiento", () => {
    for (const bot of AI_AND_SEARCH_BOTS) expect(prod).toContain(`User-Agent: ${bot}`);
    expect(prod).toContain("Content-Signal: search=yes, ai-input=yes, ai-train=no");
    for (const d of ["Disallow: /app/", "Disallow: /api/", "Disallow: /auth/"]) expect(prod).toContain(d);
    expect(prod).toContain("Allow: /api/v1/openapi.json$");
    expect(prod).toContain("Sitemap: https://asesoriafiscaldigital.es/sitemap.xml");
  });
  it("cada grupo repite las reglas (un bot con grupo propio ignora el de *)", () => {
    const groups = prod.split("\n\n").filter((g) => g.includes("User-Agent:"));
    expect(groups).toHaveLength(2);
    for (const g of groups) expect(g).toContain("Disallow: /app/");
  });
  it("fuera de producción, cerrado", () => {
    expect(robotsTxt(false, "https://x")).toBe("User-Agent: *\nDisallow: /\n");
  });
});

describe("MCP server card", () => {
  it("nombre, endpoint y herramientas generadas desde PUBLIC_TOOLS", () => {
    const card = mcpServerCard();
    expect(card.name).toBe("asesoria-fiscal-digital");
    expect(card.endpoint).toBe(SITE.mcpUrl);
    expect(card.transport).toEqual({ type: "streamable-http", endpoint: SITE.mcpUrl });
    expect(card.authentication.required).toBe(false);
    expect(card.tools.map((t) => t.name)).toEqual(PUBLIC_TOOLS.map((t) => t.name));
    expect(card.tools.find((t) => t.name === "calculate_vat")!.inputSchema).toHaveProperty("properties.amount");
  });
});
