/**
 * Blog de temporada (/blog/). Mismo modelo de contenido que las guías (secciones, fuentes, enlaces internos
 * `[ancla](/ruta/)`), con categoría, palabra clave objetivo y tiempo de lectura. Los importes calculados, los
 * parámetros y los plazos de presentación salen del motor fiscal (`@cuadra/tax-engine`); las fechas y cifras
 * normativas que el motor no modela (p. ej. calendario de VeriFactu) se citan con su fuente oficial. Sin autores inventados: firma el
 * equipo editorial de la marca. Las entradas entran en el catálogo (sitemap, llms.txt y Markdown) y en el RSS.
 */
import { stripInlineLinks } from "@/lib/inline-links";
import { BLOG_POSTS } from "./blog-posts";
import type { ContentSection } from "./tools";

export const BLOG_PATH = `/blog/`;
export const BLOG_RSS_PATH = `/blog/rss.xml`;
export const BLOG_NAME = `Blog de Asesoría Fiscal Digital`;
export const BLOG_TITLE = `Blog fiscal para autónomos: plazos y novedades`;
export const BLOG_DESCRIPTION = `Artículos de temporada para autónomos y microempresas: cierre del año, plazos de enero, cuota de autónomos y facturación, con fuentes oficiales.`;
/** Firma editorial: la organización, nunca una persona inventada (MASTER-PROMPT §17). */
export const BLOG_AUTHOR = `Equipo editorial de Asesoría Fiscal Digital`;
/** Entradas por página del índice. */
export const BLOG_PAGE_SIZE = 5;
/** Palabras por minuto para el tiempo de lectura. */
const WPM = 200;

export const BLOG_CATEGORIES = {
  cierre: { label: `Cierre del año` },
  plazos: { label: `Plazos y modelos` },
  cotizacion: { label: `Cuota de autónomos` },
  facturacion: { label: `Facturación` },
} as const;
export type BlogCategoryId = keyof typeof BLOG_CATEGORIES;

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
  const parts = [p.lead];
  for (const s of p.sections) {
    parts.push(s.heading, ...s.body, ...(s.steps ?? []), ...(s.bullets ?? []));
    if (s.table) parts.push(s.table.caption, ...s.table.head, ...s.table.rows.flat());
  }
  return stripInlineLinks(parts.join(` `));
}

export function blogWordCount(p: BlogPost): number {
  return blogPlainText(p).split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

export function blogReadingMinutes(p: BlogPost): number {
  return Math.max(1, Math.ceil(blogWordCount(p) / WPM));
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
