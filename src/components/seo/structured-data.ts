import { SITE } from "@/content/site";
import type { ContentTable } from "@/content/tools";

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
    mainEntity: faq.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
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
    extra: { variableMeasured: table.rows.map((r) => `${r[0]}: ${r[1]}`) },
  });
}

export function articleLd({ headline, description, path, datePublished, dateModified }: { headline: string; description: string; path: string; datePublished: string; dateModified: string }) {
  return {
    "@context": "https://schema.org",
    "@type": "Article",
    headline,
    description,
    url: `${SITE.url}${path}`,
    mainEntityOfPage: `${SITE.url}${path}`,
    inLanguage: "es-ES",
    datePublished,
    dateModified,
    // Sin autor persona inventado (MASTER-PROMPT §17): firma la organización.
    author: ORG,
    publisher: ORG,
  };
}
