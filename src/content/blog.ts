/**
 * Blog de temporada (/blog/). Mismo modelo de contenido que las guías (secciones, fuentes, enlaces internos
 * `[ancla](/ruta/)`), con categoría, palabra clave objetivo y tiempo de lectura. Los importes calculados, los
 * parámetros y los plazos de presentación salen del motor fiscal (`@cuadra/tax-engine`); las fechas y cifras
 * normativas que el motor no modela (p. ej. calendario de VeriFactu) se citan con su fuente oficial. Sin autores inventados: firma el
 * equipo editorial de la marca. Las entradas entran en el catálogo (sitemap, llms.txt y Markdown) y en el RSS.
 */
import { countWords, readingMinutesFor, sectionsPlainText } from "@/lib/article";
import { BLOG_POSTS } from "./blog-posts";
import type { ContentSection } from "./tools";

export const BLOG_PATH = `/blog/`;
export const BLOG_RSS_PATH = `/blog/rss.xml`;
export const BLOG_NAME = `Blog de Asesoría Fiscal Digital`;
export const BLOG_TITLE = `Blog fiscal para autónomos: plazos y novedades`;
export const BLOG_DESCRIPTION = `Artículos de temporada para autónomos y microempresas: cierre del año, plazos de enero, cuota de autónomos y facturación, con fuentes oficiales.`;
/** Firma editorial: la organización, nunca una persona inventada (MASTER-PROMPT §17). */
export const BLOG_AUTHOR = `Equipo editorial de Asesoría Fiscal Digital`;
/** Entradas por página del índice (dos filas de la rejilla de tres columnas). */
export const BLOG_PAGE_SIZE = 6;

export const BLOG_CATEGORIES = {
  cierre: { label: `Cierre del año` },
  plazos: { label: `Plazos y modelos` },
  cotizacion: { label: `Cuota de autónomos` },
  facturacion: { label: `Facturación` },
} as const;
export type BlogCategoryId = keyof typeof BLOG_CATEGORIES;

/** Ruta de las páginas de categoría (`/blog/categoria/<id>/`). */
export const BLOG_CATEGORY_PATH = `${BLOG_PATH}categoria/`;

export interface BlogPost {
  slug: string;
  /** Nombre corto (migas de pan, tarjetas relacionadas). */
  title: string;
  h1: string;
  metaTitle: string;
  metaDescription: string;
  /** Primer párrafo: la respuesta directa. */
  lead: string;
  category: BlogCategoryId;
  /** Palabra clave objetivo y volumen mensual en España según DinoRANK (null = sin volumen medible). */
  keyword: { term: string; volume: number | null; consultedAt: string };
  publishedAt: string;
  /** Última revisión editorial del texto y de sus fuentes. */
  reviewedAt: string;
  /** Fecha en que se consultaron las fuentes oficiales. */
  consultedAt: string;
  sections: ContentSection[];
  sources: Array<{ title: string; url: string }>;
  /** Guías, modelos y calculadoras relacionadas (anclas descriptivas). */
  relatedLinks: Array<{ href: string; label: string }>;
  /** Otras entradas del blog relacionadas (slugs). */
  relatedPosts: string[];
  /** Llamada a la acción (arriba y al final): una herramienta o guía existente, nunca /precios/. */
  cta: { href: string; label: string; text: string };
}

export const BLOG: BlogPost[] = [...BLOG_POSTS].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt) || a.slug.localeCompare(b.slug));

/** Última revisión de cualquier entrada (sitemap del índice y RSS). */
export const BLOG_UPDATED = BLOG.map((p) => p.reviewedAt).sort().at(-1) ?? `2026-12-02`;

export const blogPostPath = (slug: string) => `${BLOG_PATH}${slug}/`;
export const blogPagePath = (page: number) => (page <= 1 ? BLOG_PATH : `${BLOG_PATH}pagina/${page}/`);

export function getBlogPost(slug: string): BlogPost | undefined {
  return BLOG.find((p) => p.slug === slug);
}

/** Texto visible de la entrada (sin la sintaxis de enlaces), para contar palabras. */
export function blogPlainText(p: BlogPost): string {
  return sectionsPlainText(p.sections, [p.lead]);
}

export function blogWordCount(p: BlogPost): number {
  return countWords(blogPlainText(p));
}

export function blogReadingMinutes(p: BlogPost): number {
  return readingMinutesFor(blogWordCount(p));
}

export function blogPageCount(total = BLOG.length): number {
  return Math.max(1, Math.ceil(total / BLOG_PAGE_SIZE));
}

/** Entradas de la página `page` (empieza en 1) del índice, de la más reciente a la más antigua. */
export function blogPage(page: number, posts: BlogPost[] = BLOG): BlogPost[] {
  if (!Number.isInteger(page) || page < 1 || page > blogPageCount(posts.length)) return [];
  return posts.slice((page - 1) * BLOG_PAGE_SIZE, page * BLOG_PAGE_SIZE);
}

export function relatedBlogPosts(p: BlogPost): BlogPost[] {
  return p.relatedPosts.map(getBlogPost).filter((x): x is BlogPost => Boolean(x));
}

/* ---------- Categorías: chips del índice y páginas /blog/categoria/<id>/ (se derivan de las entradas) ---------- */

export const blogCategoryPath = (id: BlogCategoryId) => `${BLOG_CATEGORY_PATH}${id}/`;

/** Texto propio de una categoría; si no lo tiene, se genera uno a partir de su nombre (una categoría nueva ya funciona). */
const CATEGORY_DESCRIPTIONS: Partial<Record<BlogCategoryId, string>> = {
  cierre: `Qué revisar antes del 31 de diciembre: gastos que adelantar, módulos, cierre del año fiscal y papeles que ordenar, con la norma oficial en cada paso.`,
  plazos: `Plazos y modelos de Hacienda que vencen en el trimestre: 303, 130, 111, 390 y más, con las fechas del calendario del motor fiscal y fuentes oficiales.`,
  cotizacion: `Cómo funciona la cuota de autónomos por ingresos reales: tramos, regularización, cambios de base y qué se sabe de 2027, con fuentes de la Seguridad Social.`,
  facturacion: `Facturación para autónomos: VeriFactu, factura electrónica y requisitos de los programas de facturación, con los plazos que de verdad te afectan.`,
};

export interface BlogCategoryView {
  id: BlogCategoryId;
  label: string;
  path: string;
  /** Titular (h1) de la página de categoría. */
  h1: string;
  metaTitle: string;
  metaDescription: string;
  /** Entradas de la categoría, de la más reciente a la más antigua. */
  posts: BlogPost[];
  updatedAt: string;
}

export function blogCategoryIds(): BlogCategoryId[] {
  return Object.keys(BLOG_CATEGORIES) as BlogCategoryId[];
}

export function isBlogCategoryId(id: string): id is BlogCategoryId {
  return Object.hasOwn(BLOG_CATEGORIES, id);
}

export function blogCategory(id: BlogCategoryId, posts: BlogPost[] = BLOG): BlogCategoryView {
  const label = BLOG_CATEGORIES[id].label;
  const mine = posts.filter((p) => p.category === id);
  return {
    id,
    label,
    path: blogCategoryPath(id),
    h1: `Blog de ${label.toLowerCase()}`,
    metaTitle: `${label} · Blog para autónomos`,
    metaDescription: CATEGORY_DESCRIPTIONS[id] ?? `Artículos del blog sobre ${label.toLowerCase()} para autónomos y microempresas, con fuentes oficiales y enlaces a la guía o la calculadora que lo desarrolla.`,
    posts: mine,
    updatedAt: mine.map((p) => p.reviewedAt).sort().at(-1) ?? BLOG_UPDATED,
  };
}

/** Categorías con al menos una entrada (las únicas con página y chip), en el orden de `BLOG_CATEGORIES`. */
export function blogCategoriesWithPosts(posts: BlogPost[] = BLOG): BlogCategoryView[] {
  return blogCategoryIds()
    .map((id) => blogCategory(id, posts))
    .filter((c) => c.posts.length > 0);
}

/** `/blog/categoria/<id>/` → la categoría con entradas, o undefined. */
export function blogCategoryFromPath(path: string): BlogCategoryView | undefined {
  if (!path.startsWith(BLOG_CATEGORY_PATH)) return undefined;
  const id = path.slice(BLOG_CATEGORY_PATH.length).replace(/\/$/, ``);
  return isBlogCategoryId(id) ? blogCategoriesWithPosts().find((c) => c.id === id) : undefined;
}
