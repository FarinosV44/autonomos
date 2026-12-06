/**
 * Host canónico: www.<dominio> → https://<dominio> en un solo salto (301). http → https en el dominio raíz lo hace el hosting.
 * Devuelve la URL de destino o null si la petición ya es canónica. Se construye desde `siteUrl` (SITE.url),
 * nunca desde la cabecera Host (ADR 0001). La barra final se añade en el mismo salto a las páginas (trailingSlash),
 * con la misma regla que el resto del proxy: ni APIs ni ficheros ni métodos que no sean de lectura.
 */
export function canonicalHostRedirect(input: { siteUrl: string; host: string | null; proto: string | null; pathname: string; search: string; method: string }): { url: string; status: 301 | 308 } | null {
  let site: URL;
  try {
    site = new URL(input.siteUrl);
  } catch {
    return null;
  }
  const rootHost = site.hostname.toLowerCase();
  if (rootHost === "localhost" || rootHost.startsWith("www.") || /^[\d.]+$/.test(rootHost)) return null;
  const host = (input.host ?? "").toLowerCase().replace(/:\d+$/, "");
  // http → https NO se hace aquí: Next rellena X-Forwarded-Proto con «http» si el proxy de Hostinger no la envía, y
  // redirigir por ella provocaría un bucle 301 en todo el sitio. Lo hacen Hostinger (301) y HSTS. `proto` se ignora.
  const isWww = host === `www.${rootHost}`;
  if (!isWww) return null;

  const isRead = input.method === "GET" || input.method === "HEAD";
  let pathname = input.pathname;
  const isApi = pathname.startsWith("/api/");
  const isFile = /\.[a-z0-9]+$/i.test(pathname);
  if (isRead && !isApi && !isFile && !pathname.endsWith("/")) pathname += "/";
  return { url: `${site.origin}${pathname}${input.search}`, status: isRead ? 301 : 308 };
}
