/**
 * Buscadores y asistentes de IA que pueden leer y citar el sitio (SEO-STRATEGY §4.1). Todos
 * reciben la señal de contenido search=yes, ai-input=yes, ai-train=no.
 */
export const AI_AND_SEARCH_BOTS = ["Googlebot", "Bingbot", "OAI-SearchBot", "ChatGPT-User", "PerplexityBot", "ClaudeBot", "Claude-User", "Claude-SearchBot", "Applebot"];

const CONTENT_SIGNAL = "Content-Signal: search=yes, ai-input=yes, ai-train=no";

/** Reglas comunes: público todo salvo el área privada, la autenticación y la API (menos su documentación). */
const RULES = [
  CONTENT_SIGNAL,
  "Allow: /",
  "Allow: /api/v1/openapi.json$",
  "Allow: /api/v1/tools$",
  "Allow: /api/md/",
  "Disallow: /api/",
  "Disallow: /app/",
  "Disallow: /admin/",
  "Disallow: /auth/",
];

/**
 * robots.txt como texto porque los metadatos de Next no admiten Content-Signal (mismo patrón que
 * European Commerce Compliance). Fuera de producción, cerrado a todos.
 */
export function robotsTxt(isProduction: boolean, siteUrl: string): string {
  if (!isProduction) return "User-Agent: *\nDisallow: /\n";
  return [
    "# Asesoría Fiscal Digital. Las señales de contenido (contentsignals.org) expresan nuestras preferencias:",
    "# search: indexar y mostrar en resultados; ai-input: usar en respuestas de IA con cita; ai-train: entrenar modelos.",
    "",
    ...AI_AND_SEARCH_BOTS.map((b) => `User-Agent: ${b}`),
    ...RULES,
    "",
    "User-Agent: *",
    ...RULES,
    "",
    `Sitemap: ${siteUrl}/sitemap.xml`,
    "",
  ].join("\n");
}

