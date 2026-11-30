import type { MetadataRoute } from "next";
import { SITE } from "@/content/site";
import { TOOLS, toolPath } from "@/content/tools";

export default function sitemap(): MetadataRoute.Sitemap {
  const pages = ["/", "/herramientas/", "/calendario-fiscal/", "/precios/", "/servicios/", "/mcp/", "/developers/", "/metodologia/", "/seguridad/", "/contacto/"];
  return [
    ...pages.map((p) => ({ url: `${SITE.url}${p}`, changeFrequency: "weekly" as const, priority: p === "/" ? 1 : 0.7 })),
    ...TOOLS.map((t) => ({ url: `${SITE.url}${toolPath(t.slug)}`, lastModified: t.updatedAt, changeFrequency: "monthly" as const, priority: 0.9 })),
  ];
}
