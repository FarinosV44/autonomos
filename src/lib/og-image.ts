/**
 * Imágenes Open Graph generadas (src/app/og/[kind]/[file]/route.tsx): una por entrada del blog y por guía.
 * La ruta es un archivo (`.png`) para que el proxy no le añada la barra final.
 */
export type OgKind = "blog" | "guia";

export const OG_SIZE = { width: 1200, height: 630 } as const;

/** `autonomos/irpf` → `autonomos--irpf` (un solo segmento de ruta). */
export const ogFileName = (slug: string) => `${slug.replace(/\//g, "--")}.png`;
export const ogSlugFromFile = (file: string) => file.replace(/\.png$/, "").replace(/--/g, "/");

export const ogImagePath = (kind: OgKind, slug: string) => `/og/${kind}/${ogFileName(slug)}`;
