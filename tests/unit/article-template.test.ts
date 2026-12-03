import { describe, expect, it } from "vitest";
import { BLOG } from "@/content/blog";
import { catalog } from "@/content/catalog";
import { GUIDES } from "@/content/guides";
import { RESERVED_ANCHORS, countWords, readingMinutesFor, sectionAnchors, slugifyHeading } from "@/lib/article";
import { inlineLinkPaths } from "@/lib/inline-links";
import { ogFileName, ogImagePath, ogSlugFromFile } from "@/lib/og-image";

describe("Plantilla de artículo: anclas y lectura", () => {
  it("slugifyHeading da identificadores ASCII estables", () => {
    expect(slugifyHeading("¿Quién tiene que presentar la renta siendo autónomo?")).toBe("quien-tiene-que-presentar-la-renta-siendo-autonomo");
    expect(slugifyHeading("Cuota de autónomos: cambiar la base para 2027 en diciembre").length).toBeLessThanOrEqual(60);
    expect(slugifyHeading("???")).toBe("seccion");
  });

  it("sectionAnchors son únicas y no chocan con las anclas reservadas", () => {
    const secs = [{ heading: "Fuentes oficiales", body: [] }, { heading: "Plazos", body: [] }, { heading: "Plazos", body: [] }];
    const ids = sectionAnchors(secs, ["fuentes-oficiales"]);
    expect(ids).toEqual(["fuentes-oficiales-2", "plazos", "plazos-2"]);
  });

  it("ninguna sección de entradas o guías ocupa un ancla reservada de la plantilla (tras desambiguar sigue siendo única)", () => {
    for (const x of [...BLOG, ...GUIDES]) {
      for (const s of x.sections) expect(RESERVED_ANCHORS as readonly string[], `${x.slug}: ${s.heading}`).not.toContain(slugifyHeading(s.heading));
      const ids = sectionAnchors(x.sections, [...RESERVED_ANCHORS, "h-cierre"]);
      expect(new Set(ids).size, x.slug).toBe(ids.length);
      for (const id of ids) expect(id, x.slug).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    }
  });

  it("tiempo de lectura: 200 palabras por minuto, mínimo uno", () => {
    expect(readingMinutesFor(0)).toBe(1);
    expect(readingMinutesFor(201)).toBe(2);
    expect(countWords("uno, dos — tres 4")).toBe(4);
  });
});

describe("Imágenes Open Graph generadas", () => {
  it("el nombre de archivo es reversible y es un solo segmento", () => {
    for (const g of GUIDES) {
      const file = ogFileName(g.slug);
      expect(file).not.toContain("/");
      expect(ogSlugFromFile(file)).toBe(g.slug);
    }
    expect(ogImagePath("guia", "autonomos/irpf")).toBe("/og/guia/autonomos--irpf.png");
    expect(ogImagePath("blog", "verifactu-2027")).toBe("/og/blog/verifactu-2027.png");
  });
});

describe("SEO de blog y guías", () => {
  const paths = new Set(catalog().map((e) => e.path));

  it("title ≤ 60 y description ≤ 155 en cada entrada y cada guía", () => {
    for (const x of [...BLOG, ...GUIDES]) {
      expect(x.metaTitle.length, `${x.slug} title`).toBeLessThanOrEqual(60);
      expect(x.metaDescription.length, `${x.slug} description`).toBeLessThanOrEqual(155);
      expect(x.metaDescription.length, `${x.slug} description`).toBeGreaterThanOrEqual(100);
    }
  });

  it("los títulos del blog no usan la keyword de la guía-herramienta del cierre ni la de la cuota", () => {
    for (const p of BLOG) {
      expect(p.metaTitle.toLowerCase(), p.slug).not.toContain("checklist");
      expect(p.metaTitle, p.slug).not.toMatch(/cuota de 2027/i);
    }
  });

  it("los enlaces internos de guías (cuerpo, links y FAQ) apuntan a páginas del catálogo y ninguno a /precios/", () => {
    for (const g of GUIDES) {
      const inline = [...g.sections.flatMap((s) => [...s.body, ...(s.steps ?? []), ...(s.bullets ?? [])]), ...g.faq.map((f) => f.a)].flatMap(inlineLinkPaths);
      const all = [...inline, ...(g.links ?? []).map((l) => l.href)];
      for (const l of all) expect(paths.has(l), `${g.slug} → ${l}`).toBe(true);
      expect(all.some((l) => l.startsWith("/precios")), g.slug).toBe(false);
    }
  });

  it("cada entrada del blog lleva una llamada a la acción hacia una página del catálogo", () => {
    for (const p of BLOG) {
      expect(paths.has(p.cta.href), p.slug).toBe(true);
      expect(p.cta.href.startsWith("/precios")).toBe(false);
      expect(p.cta.label.length).toBeGreaterThan(5);
    }
  });
});
