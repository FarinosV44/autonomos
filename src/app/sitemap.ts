import type { MetadataRoute } from "next";
import { catalog } from "@/content/catalog";
import { SITE } from "@/content/site";

/** Sale del mismo catálogo que /llms.txt (SEO-STRATEGY §4.10: sin changeFrequency ni priority). */
export default function sitemap(): MetadataRoute.Sitemap {
  return catalog().map((e) => ({ url: `${SITE.url}${e.path}`, lastModified: e.updatedAt }));
}
