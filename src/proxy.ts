import { NextResponse, type NextRequest } from "next/server";
import { SITE } from "@/content/site";
import { canonicalHostRedirect } from "@/lib/security/canonical-host";
import { buildCsp, createNonce, isAdminAreaPath, isAnalyticsExcludedPath, isPrivateAreaPath, isStrictCspPath } from "@/lib/security/csp";
import { privateAreaProxy } from "@/lib/supabase/proxy";

/** Cabeceras de petición con las que un cliente podría colar su propia CSP o su propio nonce. */
const SPOOFABLE_REQUEST_HEADERS = ["content-security-policy", "content-security-policy-report-only", "x-nonce"];

/** La CSP del proxy SUSTITUYE a la de next.config: la respuesta lleva una sola cabecera. */
function withCsp<T extends NextResponse>(response: T, csp: string | null): T {
  if (csp) response.headers.set("content-security-policy", csp);
  return response;
}

/**
 * Enrutado por host (una sola app Next en Hostinger, ver docs/adr/0001):
 *   mcp.<dominio>/mcp      → /api/mcp      (hoy no existen en DNS: la API y el MCP se anuncian en el dominio raíz)
 *   api.<dominio>/v1/...   → /api/v1/...
 * Además añade la barra final a las páginas (trailingSlash) sin redirigir las APIs,
 * porque un 308 sobre POST rompe algunos clientes MCP.
 */
export async function proxy(req: NextRequest) {
  const url = req.nextUrl;
  const host = (req.headers.get("host") ?? "").toLowerCase();
  const path = url.pathname;

  // www → raíz e http → https en un solo salto (301). Antes de cualquier otra lógica.
  const canonical = canonicalHostRedirect({ siteUrl: SITE.url, host, proto: req.headers.get("x-forwarded-proto"), pathname: path, search: url.search, method: req.method });
  if (canonical) return NextResponse.redirect(canonical.url, canonical.status);

  if (host.startsWith("mcp.")) {
    if (path === "/mcp" || path === "/mcp/") return NextResponse.rewrite(new URL("/api/mcp", url));
    if (path === "/" || path === "") return NextResponse.redirect(new URL("/mcp/", SITE.url), 302);
    return NextResponse.rewrite(new URL(`/api/mcp-not-found`, url));
  }

  if (host.startsWith("api.")) {
    if (path.startsWith("/v1")) return NextResponse.rewrite(new URL(`/api${path.replace(/\/$/, "")}`, url));
    return NextResponse.rewrite(new URL(`/api/v1/openapi.json`, url));
  }

  // CSP (ver src/lib/security/csp.ts). Nunca se confía en una CSP o un nonce que venga del cliente.
  // Rutas estrictas: nonce nuevo por petición. Next lo lee de la CSP de la PETICIÓN para marcar sus
  // scripts (no hace falta una cabecera x-nonce: nada la lee), y la misma CSP viaja en la respuesta.
  // El resto del sitio conserva la CSP laxa de next.config. Las comprobaciones de ruta fallan cerrado:
  // cuentan la ruta en bruto y la decodificada (/%61cceso/), porque Next decodifica antes de enrutar.
  for (const h of SPOOFABLE_REQUEST_HEADERS) req.headers.delete(h);
  let csp: string | null = null;
  if (isStrictCspPath(path)) {
    const nonce = createNonce();
    // GTM solo en las rutas públicas estrictas (/precios/); nunca en /app, /admin ni en los flujos de acceso.
    csp = buildCsp({ nonce, dev: process.env.NODE_ENV === "development", production: SITE.isProduction, analytics: !isAnalyticsExcludedPath(path) });
    req.headers.set("content-security-policy", csp);
  }

  // Áreas privadas: sesión obligatoria (primera barrera; la real es RLS + comprobaciones en servidor).
  if (isPrivateAreaPath(path)) {
    if (!path.endsWith("/")) return NextResponse.redirect(new URL(`${path}/`, req.url).toString(), 308);
    // /admin no redirige al anónimo a /acceso/ (delataría que existe): refresca la sesión y deja pasar;
    // la comprobación real (requireAdmin) responde 404 a quien no sea admin.
    return withCsp(await privateAreaProxy(req, { redirectAnonymous: !isAdminAreaPath(path) }), csp);
  }

  const isApi = path.startsWith("/api/");
  const isFile = /\.[a-z0-9]+$/i.test(path);
  const isRead = req.method === "GET" || req.method === "HEAD";

  // Agentes de IA: versión Markdown solo en `<ruta>.md`. Sin negociación por Accept en la URL HTML,
  // para que ninguna caché sirva Markdown a un navegador (o al revés) en la misma URL.
  // Solo se sirven páginas del catálogo público (src/server/agent-markdown.ts); el resto da 404.
  if (isRead && !isApi) {
    if (path.endsWith(".md")) {
      const base = path.replace(/\.md$/, "").replace(/\/+$/, "");
      const target = base === "" || base === "/index" ? "/api/md/index/" : `/api/md${base}/`;
      return NextResponse.rewrite(new URL(target, req.url));
    }
  }
  if (!isApi && !isFile && !path.endsWith("/") && isRead) {
    // URL nativa: NextURL normaliza la barra final según la configuración y la perdería.
    const to = new URL(req.url);
    to.pathname = `${path}/`;
    return NextResponse.redirect(to.toString(), 308);
  }
  return withCsp(NextResponse.next({ request: { headers: req.headers } }), csp);
}

export const config = {
  // La subida de documentos (fotos y PDF de hasta 15 MB) no pasa por el proxy: su tope de cuerpo (1 MB) la cortaría.
  // La ruta comprueba sesión, segundo factor y origen por sí misma (src/server/documents/upload.ts).
  matcher: ["/((?!_next/|favicon|icons/|opengraph-image|manifest.webmanifest|robots.txt|sitemap.xml|api/documentos/subir).*)"],
};
