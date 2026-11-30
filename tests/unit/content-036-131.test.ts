import { describe, expect, it } from "vitest";
import { getCalculator } from "@cuadra/tax-engine";
import { catalog } from "@/content/catalog";
import { GLOSSARY } from "@/content/glossary";
import { GUIDES } from "@/content/guides";
import { defaultValues, getTool, toolPath } from "@/content/tools";
import { upcomingDeadlines } from "@/lib/deadlines";
import { inlineLinkPaths } from "@/lib/inline-links";

/**
 * Modelos 036 (guía, con el 037 suprimido por la Orden HAC/1526/2024) y 131 (calculadora de módulos).
 * Normativa consultada en el BOE y en la sede de la AEAT el 30/11/2026.
 */
describe("Modelos 036 y 131", () => {
  const paths = catalog().map((e) => e.path);
  const tool131 = getTool("modelo-131")!;
  const guide036 = GUIDES.find((g) => g.slug === "modelos/modelo-036")!;
  const json = (v: unknown) => JSON.stringify(v);

  it("están en el catálogo (sitemap, llms.txt y Markdown) con su ruta", () => {
    expect(paths).toContain("/modelos/modelo-036/");
    expect(paths).toContain("/modelos/modelo-131/");
    expect(toolPath("modelo-131")).toBe("/modelos/modelo-131/");
    expect(tool131.calculatorId).toBe("modelo-131");
    expect(tool131.model).toBe("131");
    expect(guide036.model).toBe("036");
    expect(guide036.parent).toEqual({ href: "/modelos/", label: "Modelos" });
  });

  it("131: los campos del formulario son entradas válidas del motor y calcula con los valores por defecto", () => {
    const calc = getCalculator("modelo-131")!;
    const shape = Object.keys(calc.inputSchema.shape);
    for (const f of tool131.fields) expect(shape, f.name).toContain(f.name);
    expect(() => calc.run(defaultValues(tool131))).not.toThrow();
  });

  it("131: porcentajes del art. 110.1.b RIRPF y casillas, con las cifras del motor", () => {
    const t = json(tool131);
    expect(t).toContain("110.1.b");
    for (const p of ["2 %", "3 %", "4 %"]) expect(t).toContain(p);
    expect(t).toContain("Orden EHA/672/2007");
    expect(t).toContain("Casillas del modelo 131");
    expect(t).toContain("art. 68.4");
    // El ejemplo sale del motor: 3 % de 20.000 € = 600 €.
    expect(t).toContain("600");
  });

  it("131: no promete lo que el motor no hace (la casilla 01 se introduce ya calculada)", () => {
    const t = json(tool131);
    expect(t).toContain("no lo calcula el motor");
    const calc = getCalculator("modelo-131")!.run({ quarter: 1, netIncome: 1000 }) as { limitations: string[] };
    expect(calc.limitations.join(" ")).toContain("casilla 12");
  });

  it("131: el plazo sale del calendario del motor en régimen de módulos", () => {
    expect(upcomingDeadlines("131", "2026-11-30")[0]).toMatchObject({ period: "4T 2026", date: "2027-02-01" });
    expect(upcomingDeadlines("131", "2026-03-01")[0]).toMatchObject({ period: "1T 2026", date: "2026-04-20" });
  });

  it("036: el modelo 037 ya no existe (Orden HAC/1526/2024, en vigor desde el 3 de febrero de 2025)", () => {
    const t = json(guide036);
    expect(t).toContain("HAC/1526/2024");
    expect(t).toContain("3 de febrero de 2025");
    expect(t).toContain("suprimió el modelo 037");
    expect(guide036.metaTitle).toContain("037");
  });

  it("036: plazos de alta (antes de empezar), modificación y baja (un mes) y fallecimiento (seis meses)", () => {
    const rows = guide036.sections.flatMap((s) => s.table?.rows ?? []).map((r) => r.join(" | "));
    const find = (start: string) => rows.find((r) => r.startsWith(start))!;
    expect(find("Alta |")).toContain("Antes de iniciar");
    expect(find("Modificación |")).toContain("Un mes");
    expect(find("Baja por cese")).toContain("Un mes");
    expect(find("Baja por fallecimiento")).toContain("Seis meses");
  });

  it("036: enlaza al alta y a la baja de autónomo y cita fuentes oficiales suficientes", () => {
    const t = json(guide036);
    expect(t).toContain("/alta-autonomo/");
    expect(t).toContain("/baja-autonomo/");
    expect(guide036.sources.length).toBeGreaterThanOrEqual(6);
    expect(guide036.consultedAt).toBe("2026-11-30");
  });

  it("enlaces internos de las páginas nuevas y de las que las enlazan apuntan al catálogo", () => {
    const set = new Set(paths);
    const sources: unknown[] = [
      tool131,
      guide036,
      getTool("modelo-130"),
      getTool("modelo-303"),
      getTool("modelo-111"),
      getTool("modelo-115"),
      getTool("calculadora-autonomos"),
      getTool("calculadora-factura"),
      getTool("cuanto-reservar-para-hacienda"),
      ...GUIDES,
      ...GLOSSARY,
    ];
    for (const s of sources) for (const l of inlineLinkPaths(json(s))) expect(set.has(l), l).toBe(true);
  });

  it("todos los href de los `links` de todas las guías existen en el catálogo", () => {
    const set = new Set(paths);
    for (const g of GUIDES) for (const l of g.links ?? []) expect(set.has(l.href), `${g.slug} → ${l.href}`).toBe(true);
  });

  it("las guías con modelo llevan su ficha del hub /modelos/ en el propio GuideDef", () => {
    for (const g of GUIDES.filter((x) => x.model)) {
      expect(g.hub, g.slug).toBeTruthy();
      expect(g.hub!.summary.length).toBeGreaterThan(40);
      expect(g.hub!.summary).toContain("037");
    }
  });

  it("036: no cita plazos sin fuente oficial (diez días hábiles, cambio del periodo de liquidación)", () => {
    const t = json(guide036);
    expect(t).not.toContain("Diez días hábiles");
    expect(t).not.toContain("periodo de liquidación");
    expect(t).toContain("otros datos identificativos, datos de la actividad");
  });

  it("131: La Palma y minoración compartida con el 130 en los campos y el texto", () => {
    expect(tool131.fields.map((f) => f.name)).toEqual(expect.arrayContaining(["laPalma", "minorationUsedInModelo130"]));
    const t = json(tool131);
    expect(t).toContain("disposición adicional 57.ª");
    expect(t).toContain("minoración única por pago");
  });

  it("enlaces entrantes: alta, baja, calculadora de autónomos, 130 y pilares apuntan a los modelos 036 y 131", () => {
    const g = (slug: string) => json(GUIDES.find((x) => x.slug === slug));
    expect(g("alta-autonomo")).toContain("/modelos/modelo-036/");
    expect(g("alta-autonomo")).toContain("/modelos/modelo-131/");
    expect(g("baja-autonomo")).toContain("/modelos/modelo-036/");
    expect(g("autonomos/impuestos")).toContain("/modelos/modelo-131/");
    expect(g("autonomos/impuestos")).toContain("/modelos/modelo-036/");
    expect(json(getTool("modelo-130"))).toContain("/modelos/modelo-131/");
    const calc = json(getTool("calculadora-autonomos"));
    for (const l of ["/gastos-deducibles-autonomos/", "/autonomos/impuestos/", "/modelos/modelo-036/", "/alta-autonomo/"]) expect(calc, l).toContain(l);
    expect(json(GLOSSARY.find((e) => e.slug === "regimen-de-modulos"))).toContain("/modelos/modelo-131/");
    expect(json(GLOSSARY.find((e) => e.slug === "epigrafe-iae"))).toContain("/modelos/modelo-036/");
  });

  it("las páginas nuevas enlazan a los pilares y al glosario con ancla descriptiva", () => {
    const t = json(tool131);
    for (const l of ["/gastos-deducibles-autonomos/", "/autonomos/impuestos/", "/glosario/regimen-de-modulos/", "/modelos/modelo-036/"]) expect(t, l).toContain(l);
    const g = json(guide036);
    for (const l of ["/gastos-deducibles-autonomos/", "/autonomos/impuestos/", "/glosario/epigrafe-iae/", "/glosario/regimen-de-modulos/"]) expect(g, l).toContain(l);
    for (const s of [t, g]) for (const m of s.matchAll(/\[([^\]]+)\]\(\//g)) expect(m[1].length, m[1]).toBeGreaterThan(8);
  });

  it("no tratan temas de European Commerce Compliance", () => {
    const all = (json(tool131) + json(guide036)).toLowerCase();
    for (const banned of ["amazon", "marketplace", "ioss", "gpsr", "epr ", "oss ", "representación fiscal"]) expect(all).not.toContain(banned);
  });
});
