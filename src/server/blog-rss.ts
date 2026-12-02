import { BLOG, BLOG_CATEGORIES, BLOG_DESCRIPTION, BLOG_NAME, BLOG_PATH, BLOG_RSS_PATH, BLOG_UPDATED, blogPostPath } from "@/content/blog";
import { SITE } from "@/content/site";

/** Escapa texto para XML (también comillas, por si acaban en atributos). */
export function xmlEscape(s: string): string {
  return s.replace(/&/g, `&amp;`).replace(/</g, `&lt;`).replace(/>/g, `&gt;`).replace(/"/g, `&quot;`).replace(/'/g, `&apos;`);
}

/** Fecha AAAA-MM-DD en formato RFC 822 (RSS 2.0), a las 08:00 UTC. */
export function rfc822(isoDate: string): string {
  return new Date(`${isoDate}T08:00:00Z`).toUTCString();
}

/** RSS 2.0 del blog, de la entrada más reciente a la más antigua. */
export function blogRss(): string {
  const self = `${SITE.url}${BLOG_RSS_PATH}`;
  const last = BLOG.length ? BLOG_UPDATED : undefined;
  const items = BLOG.map((p) => {
    const url = `${SITE.url}${blogPostPath(p.slug)}`;
    return [
      `    <item>`,
      `      <title>${xmlEscape(p.h1)}</title>`,
      `      <link>${xmlEscape(url)}</link>`,
      `      <guid isPermaLink="true">${xmlEscape(url)}</guid>`,
      `      <pubDate>${rfc822(p.publishedAt)}</pubDate>`,
      `      <category>${xmlEscape(BLOG_CATEGORIES[p.category].label)}</category>`,
      `      <description>${xmlEscape(p.metaDescription)}</description>`,
      `    </item>`,
    ].join(`\n`);
  });
  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">`,
    `  <channel>`,
    `    <title>${xmlEscape(BLOG_NAME)}</title>`,
    `    <link>${xmlEscape(`${SITE.url}${BLOG_PATH}`)}</link>`,
    `    <description>${xmlEscape(BLOG_DESCRIPTION)}</description>`,
    `    <language>es-ES</language>`,
    ...(last ? [`    <lastBuildDate>${rfc822(last)}</lastBuildDate>`] : []),
    `    <atom:link href="${xmlEscape(self)}" rel="self" type="application/rss+xml" />`,
    ...items,
    `  </channel>`,
    `</rss>`,
    ``,
  ].join(`\n`);
}
