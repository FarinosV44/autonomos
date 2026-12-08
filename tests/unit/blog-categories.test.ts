import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import sitemap from "@/app/sitemap";
import { ArticleCard } from "@/components/content/article/ArticleCard";
import { ArticleLayout, type ArticleLayoutProps } from "@/components/content/article/ArticleLayout";
import { BlogCategoryChips } from "@/components/content/article/BlogCategoryChips";
import { blogCategoryMetadata } from "@/components/content/BlogPage";
import { BLOG, BLOG_CATEGORIES, BLOG_CATEGORY_PATH, BLOG_PATH, type BlogPost, blogCategoriesWithPosts, blogCategory, blogCategoryFromPath, blogCategoryPath, blogPostPath } from "@/content/blog";
import { catalog } from "@/content/catalog";
import { SITE } from "@/content/site";
import { llmsTxt, pageMarkdown } from "@/server/agent-markdown";

describe(`Categorías del blog: datos derivados de las entradas`, () => {
  const cats = blogCategoriesWithPosts();

  it(`solo hay página y chip para las categorías con entradas; los recuentos suman todas las entradas`, () => {
    expect(cats.length).toBeGreaterThan(0);
    for (const c of cats) {
      expect(c.posts.length, c.id).toBeGreaterThan(0);
      expect(c.path).toBe(`${BLOG_CATEGORY_PATH}${c.id}/`);
      expect(c.posts.every((p) => p.category === c.id)).toBe(true);
    }
    expect(cats.reduce((n, c) => n + c.posts.length, 0)).toBe(BLOG.length);
    const empty = blogCategoriesWithPosts([]);
    expect(empty).toEqual([]);
  });

  it(`una entrada nueva en una categoría ya existente cambia su recuento sin tocar nada más`, () => {
    const extra: BlogPost = { ...BLOG[0]!, slug: `entrada-de-prueba`, category: `facturacion` };
    const before = blogCategory(`facturacion`).posts.length;
    expect(blogCategory(`facturacion`, [...BLOG, extra]).posts.length).toBe(before + 1);
    expect(blogCategoriesWithPosts([extra]).map((c) => c.id)).toEqual([`facturacion`]);
  });

  it(`título ≤ 60, descripción de 80 a 155, h1 y títulos únicos`, () => {
    for (const id of Object.keys(BLOG_CATEGORIES) as Array<keyof typeof BLOG_CATEGORIES>) {
      const c = blogCategory(id);
      expect(c.metaTitle.length, c.metaTitle).toBeLessThanOrEqual(60);
      expect(c.metaTitle.length, c.metaTitle).toBeGreaterThanOrEqual(25);
      expect(c.metaDescription.length, `${id}: ${c.metaDescription.length}`).toBeGreaterThanOrEqual(80);
      expect(c.metaDescription.length, `${id}: ${c.metaDescription.length}`).toBeLessThanOrEqual(155);
    }
    const all = (Object.keys(BLOG_CATEGORIES) as Array<keyof typeof BLOG_CATEGORIES>).map((id) => blogCategory(id));
    expect(new Set(all.map((c) => c.metaTitle)).size).toBe(all.length);
    expect(new Set(all.map((c) => c.h1)).size).toBe(all.length);
    const taken = new Set(catalog().filter((e) => !e.path.startsWith(BLOG_CATEGORY_PATH)).map((e) => e.title.toLowerCase()));
    for (const c of all) expect(taken.has(c.metaTitle.toLowerCase()), c.metaTitle).toBe(false);
  });

  it(`blogCategoryFromPath solo resuelve categorías con entradas`, () => {
    for (const c of cats) expect(blogCategoryFromPath(c.path)?.id).toBe(c.id);
    expect(blogCategoryFromPath(`${BLOG_CATEGORY_PATH}no-existe/`)).toBeUndefined();
    expect(blogCategoryFromPath(`${BLOG_CATEGORY_PATH}__proto__/`)).toBeUndefined();
    expect(blogCategoryFromPath(`/blog/`)).toBeUndefined();
  });
});

describe(`Categorías del blog: sitemap, catálogo, llms.txt y Markdown`, () => {
  it(`cada categoría con entradas está en el catálogo, el sitemap, llms.txt y tiene Markdown`, () => {
    const entries = catalog();
    const urls = new Set(sitemap().map((s) => s.url));
    const txt = llmsTxt();
    for (const c of blogCategoriesWithPosts()) {
      const e = entries.find((x) => x.path === c.path);
      expect(e, c.path).toBeTruthy();
      expect(e!.updatedAt).toBe(c.updatedAt);
      expect(urls.has(`${SITE.url}${c.path}`), c.path).toBe(true);
      expect(txt).toContain(`(${SITE.url}${c.path})`);
      const md = pageMarkdown(c.path)!;
      expect(md).toContain(`# ${c.h1}`);
      for (const p of c.posts) expect(md).toContain(`(${SITE.url}${blogPostPath(p.slug)})`);
    }
  });

  it(`una categoría sin entradas no tiene página ni chip`, () => {
    const sin = blogCategoriesWithPosts(BLOG.filter((p) => p.category !== `facturacion`));
    expect(sin.map((c) => c.id)).not.toContain(`facturacion`);
    expect(sin.length).toBe(blogCategoriesWithPosts().length - 1);
  });

  it(`las categorías sin entradas no se publican`, () => {
    const published = new Set(catalog().map((e) => e.path));
    const withPosts = new Set(blogCategoriesWithPosts().map((c) => c.id));
    for (const id of Object.keys(BLOG_CATEGORIES) as Array<keyof typeof BLOG_CATEGORIES>) {
      if (!withPosts.has(id)) expect(published.has(blogCategoryPath(id)), id).toBe(false);
    }
  });

  it(`metadatos: canónica propia, Markdown y Open Graph completo`, () => {
    for (const c of blogCategoriesWithPosts()) {
      const m = blogCategoryMetadata(c);
      expect(m.alternates?.canonical).toBe(c.path);
      expect(m.alternates?.types?.[`text/markdown`]).toBe(`${c.path.slice(0, -1)}.md`);
      const og = m.openGraph as unknown as Record<string, unknown>;
      expect(og.url).toBe(c.path);
      expect(og.type).toBe(`website`);
      expect(og.siteName).toBe(SITE.brand);
      expect(og.locale).toBe(`es_ES`);
      expect((og.images as unknown[]).length).toBeGreaterThan(0);
      expect(m.twitter).toBeTruthy();
    }
  });
});

describe(`Chips y tarjetas del blog (HTML de servidor, sin JavaScript)`, () => {
  it(`los chips son enlaces simples con recuento; «Todos» y la categoría actual van marcados`, () => {
    const all = renderToStaticMarkup(createElement(BlogCategoryChips, { current: `todos`, total: BLOG.length }));
    expect(all).toContain(`aria-label="Categorías del blog"`);
    // En la prueba, `next/link` no conoce `trailingSlash` y escribe las rutas sin la barra final.
    const bare = (p: string) => p.replace(/\/$/, ``);
    expect(all).toContain(`href="${bare(BLOG_PATH)}"`);
    expect(all.match(/aria-current="page"/g)).toHaveLength(1);
    expect(all).toMatch(new RegExp(`aria-current="page"[^>]*>Todos<span[^>]*>${BLOG.length}<`));
    for (const c of blogCategoriesWithPosts()) {
      expect(all).toContain(`href="${bare(c.path)}"`);
      expect(all).toContain(`>${c.label}<span`);
    }
    const first = blogCategoriesWithPosts()[0]!;
    const one = renderToStaticMarkup(createElement(BlogCategoryChips, { current: first.id, total: BLOG.length }));
    expect(one.match(/aria-current="page"/g)).toHaveLength(1);
    expect(one).toMatch(new RegExp(`aria-current="page"[^>]*href="${bare(first.path)}"`));
    expect(one).not.toContain(`<button`);
    expect(one).not.toContain(`<script`);
  });

  it(`la tarjeta pone insignia y titular sobre la portada (decorativa) y un solo encabezado accesible`, () => {
    const h = renderToStaticMarkup(createElement(ArticleCard, { href: `/blog/x/`, title: `Título de prueba`, excerpt: `Extracto`, category: `Facturación`, date: `2026-12-01`, minutes: 5 }));
    expect(h).toContain(`aria-hidden="true" class="trama-marino`);
    expect(h).toContain(SITE.domain);
    expect(h.match(/<h2/g)).toHaveLength(1);
    expect(h).toContain(`5 min de lectura`);
    expect(h).toContain(`Leer artículo`);
  });
});

describe(`ArticleLayout: la variante blog no cambia las guías`, () => {
  const sections = Array.from({ length: 5 }, (_, i) => ({ heading: `Apartado ${i + 1}`, body: [`Texto del apartado ${i + 1}.`] }));
  const base: ArticleLayoutProps = {
    crumbs: [
      { href: `/`, label: `Inicio` },
      { href: `/blog/`, label: `Blog` },
      { href: `/blog/x/`, label: `X` },
    ],
    jsonLd: [],
    h1: `Titular de prueba`,
    lead: `Entradilla.`,
    category: `Facturación`,
    publishedAt: `2026-12-01`,
    reviewedAt: `2026-12-02`,
    readingMinutes: 6,
    wordCount: 1200,
    cta: { href: `/herramientas/`, label: `Ir`, text: `Texto` },
    sections,
    sectionContext: `t`,
    sources: [{ title: `BOE`, url: `https://www.boe.es/x` }],
    ctaCard: null,
    moreReading: [],
    relatedGroups: [],
  };
  const render = (o: Partial<ArticleLayoutProps>) => renderToStaticMarkup(createElement(ArticleLayout, { ...base, ...o }));

  it(`por defecto (guías): sin banda de marca, índice «En esta página» y franja editorial`, () => {
    const h = render({});
    expect(h).not.toContain(`trama-marino`);
    expect(h).toContain(`aria-label="En esta página"`);
    expect(h).not.toContain(`En este artículo`);
    expect(h).toContain(`Última revisión`);
    expect(h).toContain(`Lectura`);
  });

  it(`variante blog: banda de marca con categoría, firma y lectura, índice «En este artículo» y caja de autoría`, () => {
    const h = render({ variant: `blog`, categoryHref: `/blog/categoria/facturacion/` });
    expect(h).toContain(`trama-marino`);
    expect(h.match(/<h1/g)).toHaveLength(1);
    expect(h).toContain(`href="/blog/categoria/facturacion"`);
    expect(h).toContain(`Equipo editorial de Asesoría Fiscal Digital`);
    expect(h).toContain(`Publicado el <time dateTime="2026-12-01">`);
    expect(h).toContain(`6 min de lectura`);
    expect(h).toContain(`aria-label="En este artículo"`);
    expect(h).not.toContain(`aria-label="En esta página"`);
    expect(h).toContain(`Por el equipo editorial de Asesoría Fiscal Digital`);
    expect(h).toContain(`pendiente de revisión profesional`);
  });
});
