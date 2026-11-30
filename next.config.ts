import type { NextConfig } from "next";

const isProduction = (process.env.SITE_ENV ?? "staging") === "production";

/** CSP: sin terceros por defecto. Stripe se añade cuando se active el checkout. */
const csp = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'" + (process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""),
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  `connect-src 'self' ${process.env.NEXT_PUBLIC_SUPABASE_URL ?? ""}`.trim(),
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join("; ");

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
      { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=()" },
      { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
      { key: "Content-Security-Policy", value: csp },
      { key: "X-Frame-Options", value: "DENY" },
    ];
    if (!isProduction) base.push({ key: "X-Robots-Tag", value: "noindex, nofollow" });
    return [{ source: "/:path*", headers: base }];
  },
};

export default nextConfig;
