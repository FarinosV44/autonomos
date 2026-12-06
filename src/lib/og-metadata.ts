import type { Metadata } from "next";
import { SITE } from "@/content/site";
import { OG_SIZE } from "@/lib/og-image";

/**
 * Open Graph y Twitter de una página. Next.js REEMPLAZA (no fusiona) el `openGraph` del layout cuando una página define el
 * suyo, así que cada página que lo declare debe volver a poner tipo, sitio, idioma e imagen: con este ayudante no se
 * puede olvidar ninguno. Sin `image`, la imagen genérica de la marca (src/app/opengraph-image.tsx).
 */
export function socialMetadata(o: {
  title: string;
  description: string;
  path: string;
  type?: "website" | "article";
  image?: { url: string; alt: string };
  /** Campos propios de `article` (fechas, autores, sección). */
  article?: { publishedTime?: string; modifiedTime?: string; section?: string; authors?: string[] };
}): Pick<Metadata, "openGraph" | "twitter"> {
  const image = { url: o.image?.url ?? "/opengraph-image", ...OG_SIZE, alt: o.image?.alt ?? SITE.brand };
  const type = o.type ?? "website";
  return {
    openGraph: {
      type,
      title: o.title,
      description: o.description,
      url: o.path,
      siteName: SITE.brand,
      locale: "es_ES",
      images: [image],
      ...(type === "article" ? o.article : {}),
    } as NonNullable<Metadata["openGraph"]>,
    twitter: { card: "summary_large_image", title: o.title, description: o.description, images: [image] },
  };
}
