import type { NextConfig } from "next";
import { buildCsp } from "./src/lib/security/csp";

const isProduction = (process.env.SITE_ENV ?? "staging") === "production";

/**
 * CSP base (laxa) para todo el sitio. Las rutas con sesión (isStrictCspPath) reciben desde
 * src/proxy.ts una política estricta con nonce que SUSTITUYE a esta cabecera.
 * `analytics: true` permite los orígenes de Google Tag Manager (solo se cargan tras el consentimiento).
 */
const csp = buildCsp({ dev: process.env.NODE_ENV === "development", production: isProduction, analytics: true });

const nextConfig: NextConfig = {
  poweredByHeader: false,
  trailingSlash: true,
  // La barra final de las páginas la añade src/proxy.ts; las APIs (MCP) no se redirigen.
  skipTrailingSlashRedirect: true,
  // Hostinger limita hilos por proceso: con demasiados workers el build aborta (lección de Mobility L-014).
  experimental: {
    cpus: Number(process.env.NEXT_BUILD_CPUS) || 4,
    // Tope de cuerpo que el proxy reenvía a las rutas (API y MCP leen como mucho 256 KB).
    proxyClientMaxBodySize: "1mb",
  },
  async headers() {
    const base = [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()" },
      { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
      { key: "Content-Security-Policy", value: csp },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
    ];
    if (!isProduction) base.push({ key: "X-Robots-Tag", value: "noindex, nofollow" });
    return [{ source: "/:path*", headers: base }];
  },
};

export default nextConfig;
