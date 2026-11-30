import { isIP } from "node:net";
/**
 * IP del cliente para rate limiting. Se toma el valor añadido por el último proxy de
 * confianza (el más a la derecha de X-Forwarded-For), no el primero, que el cliente
 * puede falsificar. TRUSTED_PROXY_HOPS permite ajustar si hay más de un proxy.
 */
export function clientIp(headers: Headers): string {
  return rateLimitKeyForIp(rawClientIp(headers));
}

/**
 * Un cliente IPv6 suele disponer de un /64 completo: se agrupa por prefijo para que no
 * pueda esquivar el límite cambiando de dirección.
 */
export function rateLimitKeyForIp(ip: string): string {
  if (!ip.includes(":")) return ip;
  if (/^::ffff:\d+\.\d+\.\d+\.\d+$/i.test(ip)) return ip.slice(7);
  const [head, tail = ""] = ip.toLowerCase().split("::");
  const h = head ? head.split(":") : [];
  const t = tail ? tail.split(":") : [];
  const groups = [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill("0"), ...t];
  return `${groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, "")).join(":")}::/64`;
}

/**
 * Sin cabecera de proxy (desarrollo local o despliegue sin proxy) todas las peticiones
 * comparten la clave "unknown". En producción el proxy de Hostinger debe fijar
 * X-Forwarded-For; si no lo hace, el límite pasa a ser global (más restrictivo, no más laxo).
 */
function rawClientIp(headers: Headers): string {
  const n = Number(process.env.TRUSTED_PROXY_HOPS ?? 1);
  const hops = Number.isInteger(n) && n >= 1 && n <= 5 ? n : 1;
  // Cabecera de confianza configurable (por defecto X-Forwarded-For, la que fija el proxy).
  const header = (process.env.TRUSTED_IP_HEADER ?? "x-forwarded-for").toLowerCase();
  const value = headers.get(header);
  if (value) {
    const parts = value.split(",").map((p) => p.trim()).filter(Boolean);
    const ip = normalizeIp(parts[Math.max(0, parts.length - hops)] ?? "");
    if (ip) return ip;
    return "invalid"; // Valor no reconocible: todos comparten un cubo (falla cerrado).
  }
  return "unknown";
}

/** Quita corchetes y puerto y valida que sea una IP; si no lo es, null. */
export function normalizeIp(raw: string): string | null {
  let v = raw.trim().slice(0, 64);
  const bracket = v.match(/^\[([^\]]+)\](?::\d+)?$/);
  if (bracket) v = bracket[1];
  else if (/^\d{1,3}(\.\d{1,3}){3}:\d+$/.test(v)) v = v.slice(0, v.lastIndexOf(":"));
  v = v.replace(/%.*$/, ""); // zona IPv6 (fe80::1%eth0)
  return isIP(v) ? v.toLowerCase() : null;
}
