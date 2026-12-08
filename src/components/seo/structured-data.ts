import { SITE } from "@/content/site";
import type { ContentTable } from "@/content/tools";
import { stripInlineLinks } from "@/lib/inline-links";

/**
 * Constructores de datos estructurados (SEO-STRATEGY §4). Las preguntas de FAQPage deben ser
 * las mismas, palabra por palabra, que las que se ven en la página.
 */
export type Crumb = { href: string; label: string };

const ORG = { "@type": "Organization", name: SITE.brand, url: SITE.url } as const;

export function breadcrumbLd(crumbs: Crumb[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: crumbs.map((c, i) => ({ "@type": "ListItem", position: i + 1, name: c.label, item: `${SITE.url}${c.href}` })),
  };
}

export function faqLd(faq: Array<{ q: string; a: string }>) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faq.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: plainText(f.a) } })),
  };
}

export function webApplicationLd({ name, path, description, updatedAt }: { name: string; path: string; description: string; updatedAt: string }) {
  return {
    "@context": "https://schema.org",
    "@type": "WebApplication",
    name,
    description,
    url: `${SITE.url}${path}`,
    applicationCategory: "FinanceApplication",
    operatingSystem: "Web",
    inLanguage: "es-ES",
    isAccessibleForFree: true,
    offers: { "@type": "Offer", price: "0", priceCurrency: "EUR" },
    dateModified: updatedAt,
    publisher: ORG,
  };
}

export function datasetLd({ name, description, path, updatedAt, keywords, extra }: { name: string; description: string; path: string; updatedAt: string; keywords?: string[]; extra?: Record<string, unknown> }) {
  return {
    "@context": "https://schema.org",
    "@type": "Dataset",
    name,
    description,
    url: `${SITE.url}${path}`,
    inLanguage: "es-ES",
    isAccessibleForFree: true,
    dateModified: updatedAt,
    creator: ORG,
    spatialCoverage: { "@type": "Place", name: "España" },
    ...(keywords ? { keywords } : {}),
    ...extra,
  };
}

/** Dataset de una tabla de contenido, con las filas como variables medidas legibles. */
export function tableDatasetLd(table: ContentTable, path: string, updatedAt: string) {
  if (!table.dataset) return null;
  return datasetLd({
    name: table.dataset.name,
    description: table.dataset.description,
    path,
    updatedAt,
    extra: { variableMeasured: table.rows.map((r) => `${r[0]}: ${table.head.slice(1).map((h, i) => `${h} ${r[i + 1]}`).join("; ")}`) },
  });
}

export function articleLd({ headline, description, path, datePublished, dateModified, image, wordCount, section }: { headline: string; description: string; path: string; datePublished: string; dateModified: string; image?: string; wordCount?: number; section?: string }) {
  return {
    "@context": "https://schema.org",
    "@type": "Article",
    headline,
    description,
    url: `${SITE.url}${path}`,
    mainEntityOfPage: { "@type": "WebPage", "@id": `${SITE.url}${path}` },
    inLanguage: "es-ES",
    datePublished,
    dateModified,
    ...(image ? { image: `${SITE.url}${image}` } : {}),
    ...(wordCount ? { wordCount } : {}),
    ...(section ? { articleSection: section } : {}),
    // Sin autor persona inventado (MASTER-PROMPT §17): firma la organización.
    author: ORG,
    publisher: ORG,
  };
}

/** Entrada del blog. Autor y editor: la organización (sin personas inventadas). */
export function blogPostingLd(p: {
  headline: string;
  description: string;
  path: string;
  datePublished: string;
  dateModified: string;
  section: string;
  wordCount: number;
  readingMinutes: number;
  keywords: string[];
  /** Ruta de la imagen Open Graph de la entrada. */
  image: string;
  blog: { name: string; path: string };
}) {
  const url = `${SITE.url}${p.path}`;
  return {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: p.headline,
    description: p.description,
    url,
    mainEntityOfPage: { "@type": "WebPage", "@id": url },
    inLanguage: "es-ES",
    datePublished: p.datePublished,
    dateModified: p.dateModified,
    articleSection: p.section,
    wordCount: p.wordCount,
    timeRequired: `PT${p.readingMinutes}M`,
    keywords: p.keywords,
    image: `${SITE.url}${p.image}`,
    author: ORG,
    publisher: ORG,
    isPartOf: { "@type": "Blog", name: p.blog.name, url: `${SITE.url}${p.blog.path}` },
  };
}

/** Índice del blog con sus entradas. */
export function blogLd(b: { name: string; description: string; path: string; posts: Array<{ headline: string; path: string; datePublished: string }> }) {
  return {
    "@context": "https://schema.org",
    "@type": "Blog",
    name: b.name,
    description: b.description,
    url: `${SITE.url}${b.path}`,
    inLanguage: "es-ES",
    publisher: ORG,
    blogPost: b.posts.map((x) => ({ "@type": "BlogPosting", headline: x.headline, url: `${SITE.url}${x.path}`, datePublished: x.datePublished, author: ORG })),
  };
}

/** Página de categoría del blog: CollectionPage con la lista de sus entradas, dentro del Blog. */
export function blogCategoryLd(c: { name: string; description: string; path: string; blog: { name: string; path: string }; posts: Array<{ headline: string; path: string; datePublished: string }> }) {
  return {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: c.name,
    description: c.description,
    url: `${SITE.url}${c.path}`,
    inLanguage: "es-ES",
    isPartOf: { "@type": "Blog", name: c.blog.name, url: `${SITE.url}${c.blog.path}` },
    publisher: ORG,
    mainEntity: {
      "@type": "ItemList",
      numberOfItems: c.posts.length,
      itemListElement: c.posts.map((x, i) => ({ "@type": "ListItem", position: i + 1, url: `${SITE.url}${x.path}`, name: x.headline })),
    },
    hasPart: c.posts.map((x) => ({ "@type": "BlogPosting", headline: x.headline, url: `${SITE.url}${x.path}`, datePublished: x.datePublished, author: ORG })),
  };
}

/** Quita los enlaces internos `[ancla](/ruta/)` de un texto y deja solo el ancla (JSON-LD y texto plano). */
export function plainText(text: string): string {
  return stripInlineLinks(text);
}

export type TermSetRef = { name: string; path: string };

/** DefinedTermSet del glosario con todos sus términos (SEO-STRATEGY §4.8). */
export function definedTermSetLd(set: TermSetRef & { description: string; updatedAt: string; terms: Array<{ name: string; description: string; path: string }> }) {
  return {
    [`@context`]: `https://schema.org`,
    [`@type`]: `DefinedTermSet`,
    name: set.name,
    description: set.description,
    url: `${SITE.url}${set.path}`,
    inLanguage: `es-ES`,
    dateModified: set.updatedAt,
    publisher: ORG,
    hasDefinedTerm: set.terms.map((t) => ({ [`@type`]: `DefinedTerm`, name: t.name, description: t.description, url: `${SITE.url}${t.path}` })),
  };
}

/** DefinedTerm de una entrada del glosario, enlazado a su DefinedTermSet. */
export function definedTermLd(t: { name: string; description: string; path: string; updatedAt: string; set: TermSetRef }) {
  return {
    [`@context`]: `https://schema.org`,
    [`@type`]: `DefinedTerm`,
    name: t.name,
    description: t.description,
    url: `${SITE.url}${t.path}`,
    inLanguage: `es-ES`,
    dateModified: t.updatedAt,
    inDefinedTermSet: { [`@type`]: `DefinedTermSet`, name: t.set.name, url: `${SITE.url}${t.set.path}` },
  };
}
