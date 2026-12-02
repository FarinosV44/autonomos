import { describe, expect, it } from "vitest";
import { periodDeadlines } from "@cuadra/tax-engine";
import { BLOG, BLOG_PAGE_SIZE, BLOG_PATH, BLOG_RSS_PATH, blogPage, blogPageCount, blogPlainText, blogPostPath, blogReadingMinutes, blogWordCount, getBlogPost } from "@/content/blog";
import { BLOG_EXAMPLE_130, BLOG_EXAMPLES, WINTER_DEADLINES } from "@/content/blog-posts";
import { AUTONOMOS_HUB_GROUPS, catalog } from "@/content/catalog";
import { GUIDES } from "@/content/guides";
import { SITE } from "@/content/site";
import { inlineLinkPaths } from "@/lib/inline-links";
import { formatDate } from "@/lib/format";
import { llmsFullTxt, llmsTxt, pageMarkdown } from "@/server/agent-markdown";
import { blogRss, xmlEscape } from "@/server/blog-rss";

const ISO = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const validDate = (s: string) => ISO.test(s) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
const OFFICIAL = /^https:\/\/(www\.boe\.es|sede\.agenciatributaria\.gob\.es|portal\.seg-social\.gob\.es|www\.seg-social\.es)\//;

describe(`Catálogo del blog`, () => {
  const paths = new Set(catalog().map((e) => e.path));

  it(`al menos seis entradas con slugs únicos y aptos para URL`, () => {
    expect(BLOG.length).toBeGreaterThanOrEqual(6);
    const slugs = BLOG.map((p) => p.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const s of slugs) expect(s).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    expect(new Set(BLOG.map((p) => p.keyword.term.toLowerCase())).size).toBe(BLOG.length);
  });

  it(`fechas válidas: publicación ≤ revisión y fuentes consultadas desde la publicación`, () => {
    for (const p of BLOG) {
      for (const d of [p.publishedAt, p.reviewedAt, p.consultedAt, p.keyword.consultedAt]) expect(validDate(d), `${p.slug} ${d}`).toBe(true);
      expect(p.publishedAt <= p.reviewedAt, p.slug).toBe(true);
      expect(p.consultedAt >= p.publishedAt, p.slug).toBe(true);
    }
  });

  it(`title ≤ 60, meta description de 140 a 155 caracteres, h1 único por entrada`, () => {
    for (const p of BLOG) {
      expect(p.metaTitle.length, p.slug).toBeLessThanOrEqual(60);
      expect(p.metaDescription.length, `${p.slug}: ${p.metaDescription.length}`).toBeGreaterThanOrEqual(140);
      expect(p.metaDescription.length, `${p.slug}: ${p.metaDescription.length}`).toBeLessThanOrEqual(155);
    }
    const titles = catalog().map((e) => e.title.toLowerCase());
    expect(new Set(titles).size).toBe(titles.length);
    expect(new Set(BLOG.map((p) => p.h1)).size).toBe(BLOG.length);
  });

  it(`entre 900 y 1.500 palabras y tiempo de lectura coherente`, () => {
    const counts = BLOG.map((p) => `${p.slug}: ${blogWordCount(p)}`).join(`, `);
    for (const p of BLOG) {
      const w = blogWordCount(p);
      expect(w, counts).toBeGreaterThanOrEqual(900);
      expect(w, counts).toBeLessThanOrEqual(1500);
      expect(blogReadingMinutes(p)).toBe(Math.ceil(w / 200));
    }
  });

  it(`fuentes oficiales (BOE, AEAT, Seguridad Social) en cada entrada`, () => {
    for (const p of BLOG) {
      expect(p.sources.length, p.slug).toBeGreaterThanOrEqual(3);
      for (const s of p.sources) expect(s.url, `${p.slug} → ${s.url}`).toMatch(OFFICIAL);
      expect(new Set(p.sources.map((s) => s.url)).size, p.slug).toBe(p.sources.length);
    }
  });

  it(`enlaces internos a páginas del catálogo, a guías o herramientas, y ninguno a /precios/`, () => {
    for (const p of BLOG) {
      const inline = p.sections.flatMap((s) => [...s.body, ...(s.steps ?? []), ...(s.bullets ?? [])]).flatMap(inlineLinkPaths);
      const all = [...inline, ...p.relatedLinks.map((l) => l.href)];
      for (const l of all) expect(paths.has(l), `${p.slug} → ${l}`).toBe(true);
      expect(all.some((l) => l === `/precios/` || l.startsWith(`/precios`)), p.slug).toBe(false);
      expect(inline.filter((l) => !l.startsWith(BLOG_PATH)).length, p.slug).toBeGreaterThanOrEqual(3);
      for (const r of p.relatedPosts) {
        expect(getBlogPost(r), `${p.slug} → ${r}`).toBeTruthy();
        expect(r).not.toBe(p.slug);
      }
    }
  });

  it(`ninguna entrada huérfana: cada una recibe un enlace desde una guía existente; el blog no entra en los grupos del hub`, () => {
    const guideText = GUIDES.map((g) => JSON.stringify(g)).join(` `);
    for (const p of BLOG) expect(guideText.includes(blogPostPath(p.slug)), p.slug).toBe(true);
    // Las guías no deben listar el blog dentro de los grupos del hub (tiene su propia sección).
    for (const g of AUTONOMOS_HUB_GROUPS) for (const path of g.paths) expect(path.startsWith(BLOG_PATH)).toBe(false);
  });

  it(`paginación: cada entrada aparece en una sola página y fuera de rango no hay nada`, () => {
    const pages = blogPageCount();
    expect(pages).toBe(Math.ceil(BLOG.length / BLOG_PAGE_SIZE));
    const seen = Array.from({ length: pages }, (_, i) => blogPage(i + 1)).flat().map((p) => p.slug);
    expect(seen).toEqual(BLOG.map((p) => p.slug));
    expect(blogPage(0)).toEqual([]);
    expect(blogPage(pages + 1)).toEqual([]);
    expect(blogPage(1.5)).toEqual([]);
    for (let i = 1; i < BLOG.length; i++) expect(BLOG[i - 1]!.publishedAt >= BLOG[i]!.publishedAt).toBe(true);
  });

  it(`sitemap, llms.txt, llms-full.txt y Markdown incluyen el blog`, () => {
    const txt = llmsTxt();
    const full = llmsFullTxt();
    expect(paths.has(BLOG_PATH)).toBe(true);
    expect(txt).toContain(`(${SITE.url}${BLOG_RSS_PATH})`);
    for (const p of BLOG) {
      const path = blogPostPath(p.slug);
      expect(paths.has(path)).toBe(true);
      expect(txt).toContain(`(${SITE.url}${path})`);
      expect(full).toContain(`# ${p.h1}`);
      const md = pageMarkdown(path)!;
      expect(md).toContain(`# ${p.h1}`);
      expect(md).toContain(`## Fuentes oficiales`);
      expect(md).toContain(`Equipo editorial de Asesoría Fiscal Digital`);
    }
    expect(pageMarkdown(BLOG_PATH)).toContain(`Blog para autónomos`);
  });

  it(`RSS 2.0 con todas las entradas, enlaces absolutos y texto escapado`, () => {
    const rss = blogRss();
    expect(rss.startsWith(`<?xml version="1.0" encoding="UTF-8"?>`)).toBe(true);
    expect(rss).toContain(`<rss version="2.0"`);
    expect(rss.match(/<item>/g)).toHaveLength(BLOG.length);
    for (const p of BLOG) expect(rss).toContain(`<link>${SITE.url}${blogPostPath(p.slug)}</link>`);
    expect(rss).not.toMatch(/&(?!amp;|lt;|gt;|quot;|apos;)/);
    expect(xmlEscape(`a & <b> "c"`)).toBe(`a &amp; &lt;b&gt; &quot;c&quot;`);
  });

  it(`los plazos de enero salen del calendario del motor (303 y 390 pasan al 1 de febrero de 2027)`, () => {
    const cal = periodDeadlines(2026, { year: 2026, vat: true, employees: true, rentsPremises: true, operations3005: true }).filter((d) => d.date >= `2027-01-01` && d.date < `2027-03-02` && d.model !== `100`);
    expect(WINTER_DEADLINES).toEqual(cal);
    const post = getBlogPost(`declaraciones-enero-cuarto-trimestre`)!;
    const rows = post.sections.flatMap((s) => s.table?.rows ?? []);
    expect(rows.map((r) => r[3])).toEqual(cal.map((d) => formatDate(d.date)));
    const d303 = cal.find((d) => d.model === `303`)!;
    expect(d303.date).toBe(`2027-02-01`);
    expect(post.lead).toContain(formatDate(d303.date));
    // Las fechas del texto también salen del motor (nada de «en febrero» o «diez días» a mano).
    const text = blogPlainText(post);
    const d347 = cal.find((d) => d.model === `347`)!;
    expect(text).toContain(`Modelo 347: hasta el ${formatDate(d347.date)}`);
    expect(text).not.toMatch(/347[^.]*en febrero/);
    const d111 = cal.find((d) => d.model === `111`)!;
    const gap = Math.round((Date.parse(d303.date) - Date.parse(d111.date)) / 86_400_000);
    expect(text).toContain(`vencen ${gap} días antes que el 303`);
  });

  it(`los ejemplos numéricos salen del motor y siguen ilustrando lo que dice el texto`, () => {
    expect(BLOG_EXAMPLES.REG.outcome).toBe(`a_pagar`);
    expect(BLOG_EXAMPLES.REG_LOW.outcome).toBe(`a_devolver`);
    expect(BLOG_EXAMPLE_130).toBeGreaterThan(0);
    expect(BLOG_EXAMPLE_130).toBeLessThan(200);
  });

  it(`si una entrada cita el RDL 43/2026 o la DA 67.ª, avisa de la convalidación y lo cita como fuente`, () => {
    for (const p of BLOG) {
      const t = blogPlainText(p);
      if (!/43\/2026|67\.ª/.test(t)) continue;
      expect(t, p.slug).toMatch(/convalida/);
      expect(p.sources.some((s) => s.url.includes(`BOE-A-2026-24701`)), p.slug).toBe(true);
    }
  });

  it(`lo no publicado se dice como tal y no hay fechas de VeriFactu de 2027`, () => {
    const cuota = blogPlainText(getBlogPost(`regularizacion-cuota-autonomos`)!);
    expect(cuota).toMatch(/no se ha publicado en el BOE/);
    const vf = blogPlainText(getBlogPost(`verifactu-2027`)!);
    expect(vf).toContain(`6 de octubre de 2028`);
    expect(vf).not.toMatch(/(1 de enero|1 de julio) de 2027/);
    expect(vf).toMatch(/no es un programa de facturación/i);
  });

  it(`ninguna entrada trata temas de European Commerce Compliance`, () => {
    const t = BLOG.map(blogPlainText).join(` `).toLowerCase();
    for (const banned of [`amazon`, `marketplace`, ` oss`, `ioss`, `gpsr`, ` epr `, `intracomunitari`, `ventas internacionales`]) expect(t, banned).not.toContain(banned);
  });
});
