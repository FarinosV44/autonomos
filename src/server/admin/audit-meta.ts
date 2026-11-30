/**
 * Metadatos de una entrada de auditoría: solo valores simples y cortos (filtros usados, nº de filas).
 * Nunca datos fiscales ni correos: el texto de búsqueda se registra solo como longitud.
 */
export type AuditMeta = Record<string, string | number | boolean | null | undefined>;

const MAX_KEYS = 12;
const MAX_STRING = 80;

export function sanitizeAuditMeta(meta: AuditMeta | undefined): Record<string, string | number | boolean | null> {
  const out: Record<string, string | number | boolean | null> = {};
  if (!meta) return out;
  for (const [k, v] of Object.entries(meta).slice(0, MAX_KEYS)) {
    if (!/^[a-z][a-z0-9_]{0,30}$/.test(k) || v === undefined) continue;
    out[k] = typeof v === "string" ? v.slice(0, MAX_STRING) : v;
  }
  return out;
}
