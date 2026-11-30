// Cabeceras de seguridad del navegador (issue #238, Epic #235). Se aplican
// a TODA respuesta vía `headers()` en `next.config.ts`.
//
// Sobre el CSP: `script-src`/`style-src` llevan `'unsafe-inline'` porque
// Next.js App Router inyecta scripts de arranque/hidratación inline y este
// código usa `style={{...}}` de React por todas partes. Endurecer
// `script-src` a un nonce requiere generar el nonce en `middleware.ts` y
// propagarlo (patrón documentado de Next) — es un seguimiento de esta
// issue, con QA real en navegador. Lo que YA aporta valor real aquí y
// ahora: `object-src 'none'`, `base-uri 'self'`, `frame-ancestors 'none'`,
// y `connect-src`/`img-src`/`worker-src` acotados a orígenes concretos
// (limita canales de exfiltración y el clickjacking sin depender de nada
// más).

interface OpcionesCSP {
  supabaseUrl?: string;
  desarrollo?: boolean;
}

function origenSupabase(supabaseUrl: string | undefined): string | null {
  if (!supabaseUrl) return null;
  try {
    return new URL(supabaseUrl).origin;
  } catch {
    return null;
  }
}

export function construirCSP({ supabaseUrl, desarrollo = false }: OpcionesCSP = {}): string {
  const supa = origenSupabase(supabaseUrl);
  const supaWss = supa ? supa.replace(/^https:/, "wss:") : null;

  const connect = [
    "'self'",
    supa,
    supaWss,
    // Cualquier proyecto Supabase (storage/REST) — dominio SaaS concreto,
    // nunca un `*` amplio.
    "https://*.supabase.co",
    "wss://*.supabase.co",
    desarrollo ? "ws://localhost:*" : null,
  ].filter(Boolean);

  const img = ["'self'", "data:", "blob:", "https://*.supabase.co"];

  const script = [
    "'self'",
    "'unsafe-inline'", // scripts de arranque/hidratación de Next (ver cabecera)
    desarrollo ? "'unsafe-eval'" : null, // React Fast Refresh / Next dev
  ].filter(Boolean);

  const directivas: Record<string, string[] | null> = {
    "default-src": ["'self'"],
    "base-uri": ["'self'"],
    "object-src": ["'none'"],
    "frame-ancestors": ["'none'"],
    "form-action": ["'self'"],
    "script-src": script as string[],
    "style-src": ["'self'", "'unsafe-inline'"],
    "img-src": img,
    "font-src": ["'self'"],
    "connect-src": connect as string[],
    "worker-src": ["'self'", "blob:"], // browser-image-compression (useWebWorker)
    "manifest-src": ["'self'"],
    "frame-src": ["'none'"],
    "upgrade-insecure-requests": desarrollo ? null : [],
  };

  return Object.entries(directivas)
    .filter(([, v]) => v !== null)
    .map(([k, v]) => (v && v.length > 0 ? `${k} ${v.join(" ")}` : k))
    .join("; ");
}

// Issue #242 — cabeceras EXTRA para las superficies del dossier compartido
// (la página pública y su API). El token vive en la URL, así que se trata
// como un enlace de capacidad sensible: nunca indexable, nunca cacheable
// por un intermediario compartido, y sin `Referer` a ningún tercero.
export function cabecerasDossierPublico(): { key: string; value: string }[] {
  return [
    { key: "Cache-Control", value: "no-store, private" },
    { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
    { key: "Referrer-Policy", value: "no-referrer" },
  ];
}

export function cabecerasDeSeguridad(opciones: OpcionesCSP = {}): { key: string; value: string }[] {
  return [
    { key: "Content-Security-Policy", value: construirCSP(opciones) },
    {
      key: "Strict-Transport-Security",
      value: "max-age=63072000; includeSubDomains",
    },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    {
      key: "Permissions-Policy",
      value: [
        "accelerometer=()",
        "autoplay=()",
        "camera=()",
        "display-capture=()",
        "geolocation=()",
        "gyroscope=()",
        "magnetometer=()",
        "microphone=()",
        "payment=()",
        "usb=()",
      ].join(", "),
    },
    { key: "X-DNS-Prefetch-Control", value: "off" },
  ];
}
