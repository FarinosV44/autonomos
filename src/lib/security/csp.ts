/**
 * Política de seguridad de contenido (CSP). Módulo sin imports de Next: lo usan `next.config.ts`
 * (importado por ruta relativa), `src/proxy.ts` y los tests.
 *
 * Dos políticas:
 *  - Estricta (fase 1): rutas con sesión o datos personales. `script-src` con nonce por petición y
 *    'strict-dynamic'; sin 'unsafe-inline' en scripts. El nonce lo genera el proxy y Next lo lee de la
 *    cabecera `content-security-policy` de la PETICIÓN (get-script-nonce-from-header) para marcar
 *    sus scripts. Exige render dinámico en esas rutas.
 *  - Laxa (línea base de next.config): el resto del sitio es estático y cacheable, así que no puede
 *    llevar nonce; conserva 'unsafe-inline' en scripts (los de hidratación de Next).
 *
 * `style-src` NUNCA lleva nonce: un nonce en style-src anula 'unsafe-inline' y rompe los estilos en
 * línea (InvoiceSplit, gráfico de la home, la 404 por defecto de Next).
 */

/** Prefijos (por segmento) que reciben la política estricta. */
const STRICT_PREFIXES = ["/app", "/admin", "/acceso", "/registro", "/recuperar", "/precios", "/aceptar-condiciones"] as const;

/** Variantes de la ruta que Next podría enrutar: tal cual, decodificada una vez (Next decodifica antes de enrutar), sin minúsculas y sin barras repetidas. */
function pathVariants(pathname: string): string[] {
  let decoded = pathname;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    // Secuencia mal formada: se queda la ruta en bruto.
  }
  return [pathname, decoded].flatMap((p) => [p, p.toLowerCase().replace(/\/{2,}/g, "/")]);
}

/**
 * ¿Esta ruta recibe la política estricta con nonce? Coincide por segmento: `/applet/` no cuenta.
 * Falla cerrado: basta que la ruta en bruto O decodificada (`/%61cceso/`) o sin mayúsculas coincida.
 */
export function isStrictCspPath(pathname: string): boolean {
  return pathVariants(pathname).some((v) => STRICT_PREFIXES.some((p) => v === p || v.startsWith(`${p}/`)));
}

/** ¿Es el área privada (/app, /admin)? Mismas variantes que isStrictCspPath. */
export function isPrivateAreaPath(pathname: string): boolean {
  return pathVariants(pathname).some((v) => v === "/app" || v.startsWith("/app/") || v === "/admin" || v.startsWith("/admin/"));
}

/**
 * ¿Es el backoffice (/admin)? Mismas variantes que isStrictCspPath. Sus rutas NO redirigen al anónimo a
 * /acceso/ (eso delataría que existen): la propia página responde 404 a quien no es admin.
 */
export function isAdminAreaPath(pathname: string): boolean {
  return pathVariants(pathname).some((v) => v === "/admin" || v.startsWith("/admin/"));
}

/** Nonce de 128 bits, aleatorio por petición, en base64 (Web Crypto: válido en Node y en Edge). */
export function createNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

export interface CspOptions {
  /** Si se indica, política estricta con ese nonce; si no, la laxa. */
  nonce?: string;
  /** Desarrollo: React/Next necesitan 'unsafe-eval'. */
  dev: boolean;
  /** SITE_ENV=production: añade upgrade-insecure-requests. */
  production: boolean;
  /** Origen de Supabase para connect-src. Por defecto, NEXT_PUBLIC_SUPABASE_URL. */
  supabaseUrl?: string;
}

/** Destinos permitidos para formularios: Stripe Checkout y portal de facturación. */
const FORM_ACTION = "'self' https://checkout.stripe.com https://billing.stripe.com";

export function buildCsp({ nonce, dev, production, supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "" }: CspOptions): string {
  if (nonce !== undefined && !/^[A-Za-z0-9+/]+={0,2}$/.test(nonce)) {
    // Un nonce con comillas o espacios permitiría inyectar fuentes en la cabecera.
    throw new Error("Nonce de CSP no válido");
  }
  const evalSrc = dev ? " 'unsafe-eval'" : "";
  const script =
    nonce !== undefined ? `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${evalSrc}` : `script-src 'self' 'unsafe-inline'${evalSrc}`;
  const directives = [
    "default-src 'self'",
    script,
    "script-src-attr 'none'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src 'self' ${supabaseUrl}`.trim(),
    "frame-ancestors 'none'",
    "base-uri 'none'",
    `form-action ${FORM_ACTION}`,
    "object-src 'none'",
  ];
  if (production) directives.push("upgrade-insecure-requests");
  return directives.join("; ");
}
