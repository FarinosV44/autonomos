import "server-only";
import { RateLimiter, clientIp, rateLimitHeaders } from "@cuadra/shared";
import { PER_IP_PER_HOUR } from "./advisory/submit";
import { ASSISTANT_PER_MINUTE } from "./assistant/config";
import { RETRIES_PER_MINUTE, UPLOADS_PER_MINUTE, UPLOAD_VOLUME } from "./documents/config";

/** Límites anónimos (por IP). Los autenticados usan cuotas por plan (pendiente: fase 2). */
export const limiters = {
  api: new RateLimiter(Number(process.env.RATE_LIMIT_API_PER_MIN ?? 60), 60_000),
  mcp: new RateLimiter(Number(process.env.RATE_LIMIT_MCP_PER_MIN ?? 120), 60_000),
  /** Asistente fiscal: por USUARIO (clave assistant:<id>), además del cupo mensual en base de datos. */
  assistant: new RateLimiter(ASSISTANT_PER_MINUTE, 60_000),
  /** Subidas de documentos para leer con IA: por USUARIO (clave documents:<id>), además del cupo en base de datos. */
  documents: new RateLimiter(UPLOADS_PER_MINUTE, 60_000),
  /** Plan sin importación masiva: tope por minuto más bajo (clave documents-standard:<id>), además del anterior. */
  documentsStandard: new RateLimiter(UPLOAD_VOLUME.standard.perMinute, 60_000),
  /** Reanudar y reintentar lecturas: por USUARIO (clave documents-retry:<id>). */
  documentsRetry: new RateLimiter(RETRIES_PER_MINUTE, 60_000),
  /** Copia completa de los datos (ZIP): por USUARIO (clave data-export:<id>). Es una operación pesada. */
  dataExport: new RateLimiter(Number(process.env.RATE_LIMIT_DATA_EXPORT_PER_MIN ?? 2), 60_000),
  /** Borrado de cuenta: por USUARIO (clave account-delete:<id>); frena la adivinación de la contraseña o del código. */
  accountDelete: new RateLimiter(5, 60_000),
  /** Certificado VERI*FACTU (subir o borrar): por USUARIO (clave verifactu-cert:<id>); frena la adivinación del código o de la contraseña del .p12. */
  verifactuCertificate: new RateLimiter(5, 60_000),
  /** Cambio de contraseña y retirada del 2FA desde el servidor: las llamadas a Auth salen de la IP del servidor (compartida). */
  accountSecurity: new RateLimiter(5, 60_000),
  /** Correos de acceso (alta, reenvío, contraseña nueva): por IP (IPv6 por /48), 10 cada 15 min. */
  authEmailIp: new RateLimiter(10, 15 * 60_000),
  /** Correos de acceso: por operación y correo normalizado (sin +alias; Gmail sin puntos), 5 cada 15 min. */
  authEmailAddress: new RateLimiter(5, 15 * 60_000),
  /** Correos de acceso sin IP fiable (sin X-Forwarded-For): solo por correo y más estricto, 3 cada 15 min. */
  authEmailAddressNoIp: new RateLimiter(3, 15 * 60_000),
  /** Tope global de correos de acceso (todas las personas): 100 por hora; si se supera, no se envía (falla cerrado). */
  authEmailGlobal: new RateLimiter(Number(process.env.RATE_LIMIT_AUTH_EMAIL_PER_HOUR ?? 100), 60 * 60_000),
  /** Solicitudes del servicio profesional (/con-asesor/): por IP, 5 por hora. El límite por correo está en SQL. */
  advisoryRequest: new RateLimiter(PER_IP_PER_HOUR, 60 * 60_000),
  /** Aviso interno a comercial@ de nuevas solicitudes: 30 al día en total; por encima, la solicitud queda en /admin/solicitudes/ sin correo. */
  advisoryInternalNotice: new RateLimiter(30, 24 * 60 * 60_000),
};

export function checkRate(kind: keyof typeof limiters, req: Request) {
  const r = limiters[kind].check(`${kind}:${clientIp(req.headers)}`);
  return { ...r, headers: rateLimitHeaders(r) };
}

export const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, Idempotency-Key, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID",
  "Access-Control-Expose-Headers": "Mcp-Session-Id, RateLimit-Limit, RateLimit-Remaining, RateLimit-Reset, Retry-After",
  "Access-Control-Max-Age": "86400",
};

export function json(data: unknown, init: { status?: number; headers?: Record<string, string> } = {}) {
  return new Response(JSON.stringify(data), {
    status: init.status ?? 200,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...CORS_HEADERS, ...init.headers },
  });
}

/** Lee el cuerpo en streaming y corta en cuanto supera maxBytes (no se fía de Content-Length). */
export async function readCapped(req: Request, maxBytes: number): Promise<string | null> {
  if (!req.body) return "";
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const buf = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) {
    buf.set(c, o);
    o += c.byteLength;
  }
  return new TextDecoder().decode(buf);
}

/** Lee JSON con límite de tamaño (las calculadoras no necesitan más de 64 KB). */
export async function readJson(req: Request, maxBytes = 64 * 1024): Promise<{ ok: true; value: unknown } | { ok: false; message: string }> {
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > maxBytes) return { ok: false, message: "Cuerpo demasiado grande" };
  const text = await readCapped(req, maxBytes);
  if (text === null) return { ok: false, message: "Cuerpo demasiado grande" };
  if (!text) return { ok: true, value: {} };
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false, message: "JSON no válido" };
  }
}
