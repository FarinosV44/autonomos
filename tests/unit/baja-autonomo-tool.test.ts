import { describe, expect, it } from "vitest";
import { calculateTemporaryDisability, getCalculator } from "@cuadra/tax-engine";
import { TOOL_SERVICE } from "@/content/advisor";
import { AUTONOMOS_HUB_GROUPS, catalog } from "@/content/catalog";
import { getGuide } from "@/content/guides";
import { SERVICES } from "@/content/services";
import { NEW_TOOL_DAYS, TOOLS, defaultValues, getTool, isNewTool, toolPath } from "@/content/tools";
import { inlineLinkPaths } from "@/lib/inline-links";
import { llmsFullTxt, llmsTxt, pageMarkdown } from "@/server/agent-markdown";
import { PUBLIC_TOOLS, runPublicTool } from "@/server/public-tools";

const SLUG = "calculadora-baja-autonomo";
const PATH = "/calculadora-baja-autonomo/";
const tool = getTool(SLUG)!;
const text = JSON.stringify(tool);

describe("Calculadora de baja de autónomo: página", () => {
  it("existe, vive en la raíz y usa la calculadora del motor", () => {
    expect(tool).toBeTruthy();
    expect(toolPath(SLUG)).toBe(PATH);
    expect(tool.calculatorId).toBe("temporary-disability");
    expect(getCalculator(tool.calculatorId)!.run(defaultValues(tool))).toEqual(calculateTemporaryDisability(defaultValues(tool) as never));
  });

  it("título y descripción dentro de los límites y orientados a la keyword", () => {
    const e = catalog().find((x) => x.path === PATH)!;
    expect(e.kind).toBe("herramienta");
    expect(e.title.length).toBeLessThanOrEqual(60);
    expect(e.description.length).toBeGreaterThan(80);
    expect(e.description.length).toBeLessThanOrEqual(155);
    expect(tool.metaTitle.toLowerCase()).toContain("base reguladora");
    expect(tool.metaTitle.toLowerCase()).toContain("baja de autónomo");
  });

  it("preguntas frecuentes pedidas por las búsquedas", () => {
    const qs = tool.faq.map((f) => f.q);
    expect(qs).toContain("¿Cuánto es el 75 % de la base reguladora?");
    expect(qs).toContain("¿Cuánto cobra un autónomo de baja?");
    expect(qs).toContain("¿Cuánto es la base reguladora de 1.000 euros?");
  });

  it("las cifras de los textos salen del motor (33,33 € al día y 25 € al 75 % con 1.000 € de base)", () => {
    expect(text).toContain("33,33 €");
    expect(text).toContain("25 € al día");
    expect(text).toContain("590 €");
  });

  it("cita las normas verificadas y distingue la baja médica de darse de baja", () => {
    for (const s of ["art. 318.h", "Real Decreto-ley 31/2026", "Real Decreto 1273/2003", "art. 309.2", "art. 172", "art. 17.2.a.1.ª"]) expect(text, s).toContain(s);
    expect(text).toContain("[cómo darse de baja como autónomo](/baja-autonomo/)");
    expect(text).toContain("(/autonomos/base-de-cotizacion/)");
  });

  it("revisión: la mutua solo paga la cuota si hay derecho a la prestación; sin art. 6.2 del RD 1273/2003; 75 % de 30 días del motor", () => {
    expect(text).not.toContain("art. 6.2");
    const mutua = [...tool.explanation.flatMap((s) => s.body), ...tool.faq.map((f) => f.a)].filter((t) => /mutua/.test(t) && /309\.2/.test(t));
    expect(mutua.length).toBeGreaterThanOrEqual(2);
    for (const t of mutua) expect(t.toLowerCase(), t).toContain("si tienes derecho a la prestación");
    expect(tool.faq.find((f) => f.q === "¿Cuánto es el 75 % de la base reguladora?")!.a).toContain("en un mes de 30 días, 750 €");
    expect(JSON.stringify(getGuide("baja-autonomo"))).toContain("[calculadora de baja de autónomo](/calculadora-baja-autonomo/)");
  });

  it("enlaces internos a páginas del catálogo y nada fuera de la delimitación del negocio", () => {
    const paths = new Set(catalog().map((e) => e.path));
    for (const l of inlineLinkPaths(text)) expect(paths.has(l), l).toBe(true);
    expect(paths.has(tool.cta.href)).toBe(true);
    for (const banned of ["amazon", "marketplace", "oss", "ioss", "gpsr"]) expect(text.toLowerCase()).not.toMatch(new RegExp(`\\b${banned}\\b`));
  });

  it("servicio contextual del asesor existente en el catálogo", () => {
    expect(SERVICES.some((s) => s.id === TOOL_SERVICE[SLUG])).toBe(true);
  });
});

describe("Promoción: «Nuevo», enlaces y descubrimiento", () => {
  it("se marca como nueva durante NEW_TOOL_DAYS días desde addedAt (reloj inyectado)", () => {
    expect(tool.addedAt).toBe("2026-12-08");
    expect(isNewTool(tool, new Date("2026-12-08T10:00:00Z"))).toBe(true);
    expect(isNewTool(tool, new Date(Date.parse("2026-12-08T00:00:00Z") + (NEW_TOOL_DAYS - 1) * 86_400_000))).toBe(true);
    expect(isNewTool(tool, new Date(Date.parse("2026-12-08T00:00:00Z") + NEW_TOOL_DAYS * 86_400_000))).toBe(false);
    expect(isNewTool(tool, new Date("2026-12-01T00:00:00Z"))).toBe(false);
    expect(isNewTool(getTool("cuota-autonomos")!, new Date("2026-12-08T10:00:00Z"))).toBe(false);
  });

  it("la enlazan la cuota de autónomos, la tarifa plana, la guía de la base de cotización y el índice /autonomos/", () => {
    expect(getTool("cuota-autonomos")!.related).toContain(SLUG);
    expect(getTool("tarifa-plana-autonomos")!.related).toContain(SLUG);
    const guide = getGuide("autonomos/base-de-cotizacion")!;
    expect(JSON.stringify(guide.sections)).toContain(`(${PATH})`);
    expect(guide.links?.map((l) => l.href)).toContain(PATH);
    expect(guide.related).toContain(SLUG);
    expect(AUTONOMOS_HUB_GROUPS.flatMap((g) => g.paths)).toContain(PATH);
  });

  it("aparece en llms.txt, llms-full.txt y en su Markdown con la herramienta MCP", () => {
    expect(llmsTxt()).toContain(`${PATH})`);
    expect(llmsFullTxt()).toContain(tool.h1);
    const md = pageMarkdown(PATH)!;
    expect(md).toContain(`# ${tool.h1}`);
    expect(md).toContain("calculate_temporary_disability_benefit");
    expect(md).toContain("/tools/temporary-disability");
  });

  it("está en la API REST y en el MCP con esquema de salida, y rechaza entradas no válidas con 400", () => {
    const t = PUBLIC_TOOLS.find((x) => x.restId === "temporary-disability")!;
    expect(t.name).toBe("calculate_temporary_disability_benefit");
    expect(t.outputSchema).toBeTruthy();
    const ok = runPublicTool("temporary-disability", { contributionBase: 1000, leaveDays: 30 });
    expect(ok.ok).toBe(true);
    expect((ok as { data: { result: { totalGross: number } } }).data.result.totalGross).toBe(590);
    expect(runPublicTool("calculate_temporary_disability_benefit", { contributionBase: 1000, contingency: "profesional", leaveDays: 30 }).ok).toBe(true);
    for (const bad of [{ contributionBase: 100, leaveDays: 30 }, { contributionBase: 1000, leaveDays: 600 }, { contributionBase: 1000 }]) {
      const out = runPublicTool("temporary-disability", bad);
      expect(out.ok).toBe(false);
      expect((out as { status: number }).status).toBe(400);
    }
  });

  it("solo una herramienta por slug y el catálogo sigue con títulos únicos", () => {
    expect(TOOLS.filter((t) => t.slug === SLUG)).toHaveLength(1);
    const titles = catalog().map((e) => e.title.toLowerCase());
    expect(new Set(titles).size).toBe(titles.length);
  });
});
