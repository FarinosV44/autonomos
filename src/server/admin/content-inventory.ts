import { catalog, type CatalogEntry, type CatalogKind } from "@/content/catalog";
import { SITE } from "@/content/site";

/**
 * Inventario del contenido público para /admin/contenido, sacado del MISMO catálogo que alimenta el
 * sitemap, /llms.txt y las versiones Markdown (src/content/catalog.ts): lo que aquí aparece es lo que se
 * anuncia a buscadores. Función pura sobre el catálogo (se prueba con vitest).
 */
export const KIND_LABEL: Record<CatalogKind, string> = {
  inicio: "Inicio",
  herramienta: "Calculadoras y herramientas",
  modelo: "Modelos de Hacienda",
  guia: "Guías",
  glosario: "Glosario",
  blog: "Blog",
  seccion: "Secciones",
  desarrolladores: "Desarrolladores",
  pagina: "Páginas",
};

export const KIND_ORDER: CatalogKind[] = ["inicio", "seccion", "herramienta", "modelo", "guia", "glosario", "blog", "desarrolladores", "pagina"];

export interface ContentInventory {
  total: number;
  byKind: { kind: CatalogKind; label: string; count: number }[];
  entries: CatalogEntry[];
  sitemapUrl: string;
  sitemapEntries: number;
  duplicatePaths: string[];
  newest: string | null;
}

export function contentInventory(entries: CatalogEntry[] = catalog(), kind: CatalogKind | null = null): ContentInventory {
  const seen = new Set<string>();
  const duplicatePaths = new Set<string>();
  for (const e of entries) (seen.has(e.path) ? duplicatePaths : seen).add(e.path);
  const byKind = KIND_ORDER.map((k) => ({ kind: k, label: KIND_LABEL[k], count: entries.filter((e) => e.kind === k).length })).filter((k) => k.count > 0);
  const shown = kind ? entries.filter((e) => e.kind === kind) : entries;
  return {
    total: entries.length,
    byKind,
    entries: [...shown].sort((a, b) => a.path.localeCompare(b.path, "es")),
    sitemapUrl: `${SITE.url}/sitemap.xml`,
    // El sitemap sale 1:1 del catálogo (src/app/sitemap.ts).
    sitemapEntries: entries.length,
    duplicatePaths: [...duplicatePaths],
    newest: entries.reduce<string | null>((m, e) => (m === null || e.updatedAt > m ? e.updatedAt : m), null),
  };
}

export function parseKind(v: string | string[] | undefined): CatalogKind | null {
  const s = Array.isArray(v) ? v[0] : v;
  return KIND_ORDER.includes(s as CatalogKind) ? (s as CatalogKind) : null;
}

/** Rangos orientativos habituales de SEO on-page (no son una regla de docs/SEO-STRATEGY.md): título hasta 60 caracteres, descripción de 70 a 160. */
export const SEO_LIMITS = { titleMax: 60, descMin: 70, descMax: 160 } as const;

export function seoFlags(e: Pick<CatalogEntry, "title" | "description">): { title: boolean; description: boolean; titleLen: number; descLen: number } {
  const titleLen = e.title.length;
  const descLen = e.description.length;
  return { titleLen, descLen, title: titleLen > SEO_LIMITS.titleMax, description: descLen < SEO_LIMITS.descMin || descLen > SEO_LIMITS.descMax };
}
