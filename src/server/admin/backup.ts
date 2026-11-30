import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Contraseña de emergencia del backoffice (patrón de «contraseña de respaldo» de DECA profesional): una vía fuera de
 * banda para el paso del segundo factor de /admin cuando no se puede usar el TOTP. Sustituye SOLO ese paso, nunca el
 * inicio de sesión: quien la usa ya tiene sesión válida de un staff admin activo con correo confirmado.
 *
 * - El secreto vive solo en ADMIN_BACKUP_PASSWORD (servidor; no va al cliente, a los registros ni al bundle).
 *   Con menos de 16 caracteres, o sin clave HMAC, la opción NO existe.
 * - Clave HMAC: ADMIN_BACKUP_HMAC_KEY (≥ 32 caracteres) o, si falta, derivada de SUPABASE_SERVICE_ROLE_KEY. Con ella se
 *   comparan las contraseñas (HMAC de ambos lados + timingSafeEqual: tiempo constante y sin revelar la longitud) y se
 *   firma la cookie.
 * - Cookie propia: httpOnly, Secure, SameSite=Strict, path=/admin, ligada al user_id y a la contraseña vigente
 *   (cambiar la variable invalida las cookies emitidas) y con caducidad corta.
 * Puro (sin Next ni Supabase): lo prueba vitest. Las funciones reciben `env` para poder probarlas.
 */
/** Variables de entorno (process.env o un objeto de prueba). Solo se leen ADMIN_BACKUP_PASSWORD, ADMIN_BACKUP_HMAC_KEY y SUPABASE_SERVICE_ROLE_KEY. */
export type BackupEnv = Record<string, string | undefined>;

export const BACKUP_COOKIE = "afd_admin_bk";
export const BACKUP_MIN_LENGTH = 16;
export const BACKUP_COOKIE_TTL_S = 4 * 60 * 60;
/** Tope absoluto de la caducidad aceptada al verificar (≤ 12 h), aunque la cookie diga otra cosa. */
export const BACKUP_COOKIE_MAX_S = 12 * 60 * 60;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const mac = (key: Buffer | string, data: string) => createHmac("sha256", key).update(data).digest();

/** Clave de trabajo, o null si no hay material para derivarla. */
function workingKey(env: BackupEnv): Buffer | null {
  const explicit = env.ADMIN_BACKUP_HMAC_KEY;
  if (explicit && explicit.length >= 32) return mac(explicit, "afd-admin-backup/key/v1");
  const service = env.SUPABASE_SERVICE_ROLE_KEY;
  if (service && service.length >= 20) return mac(service, "afd-admin-backup/derived-key/v1");
  return null;
}

export function backupPasswordConfigured(env: BackupEnv): boolean {
  return typeof env.ADMIN_BACKUP_PASSWORD === "string" && env.ADMIN_BACKUP_PASSWORD.length >= BACKUP_MIN_LENGTH && workingKey(env) !== null;
}

/** Comparación en tiempo constante y sin revelar la longitud (se comparan los HMAC de ambas). */
export function checkBackupPassword(given: unknown, env: BackupEnv): boolean {
  const key = workingKey(env);
  if (!backupPasswordConfigured(env) || !key || typeof given !== "string" || given.length === 0 || given.length > 512) return false;
  return timingSafeEqual(mac(key, `cmp|${given}`), mac(key, `cmp|${env.ADMIN_BACKUP_PASSWORD}`));
}

/** Huella de la contraseña vigente: cambiarla invalida las cookies ya emitidas. */
const fingerprint = (key: Buffer, env: BackupEnv) => mac(key, `fp|${env.ADMIN_BACKUP_PASSWORD}`).toString("hex").slice(0, 16);

function signature(key: Buffer, userId: string, exp: number, fp: string): string {
  return mac(key, `cookie|v1|${userId}|${exp}|${fp}`).toString("base64url");
}

/** Valor de la cookie: `v1.<user_id>.<caducidad>.<firma>`. Null si la opción no está configurada. */
export function signBackupCookie(userId: string, env: BackupEnv, nowSec: number, ttlS = BACKUP_COOKIE_TTL_S): string | null {
  const key = workingKey(env);
  if (!key || !backupPasswordConfigured(env) || !UUID.test(userId)) return null;
  const exp = nowSec + Math.min(ttlS, BACKUP_COOKIE_MAX_S);
  return `v1.${userId.toLowerCase()}.${exp}.${signature(key, userId.toLowerCase(), exp, fingerprint(key, env))}`;
}

/** ¿Cookie válida PARA ESTE usuario? Rechaza manipulada, de otro usuario, caducada o con caducidad excesiva. */
export function verifyBackupCookie(value: string | undefined | null, userId: string, env: BackupEnv, nowSec: number): boolean {
  const key = workingKey(env);
  if (!value || !key || !backupPasswordConfigured(env) || !UUID.test(userId)) return false;
  const parts = value.split(".");
  if (parts.length !== 4 || parts[0] !== "v1") return false;
  const [, uid, expRaw, sig] = parts;
  if (!UUID.test(uid) || uid.toLowerCase() !== userId.toLowerCase() || !/^\d{1,12}$/.test(expRaw)) return false;
  const exp = Number(expRaw);
  if (exp <= nowSec || exp > nowSec + BACKUP_COOKIE_MAX_S) return false;
  const expected = Buffer.from(signature(key, uid.toLowerCase(), exp, fingerprint(key, env)));
  const given = Buffer.from(sig);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** Origen de la petición = el propio sitio (comprobación explícita añadida a la protección CSRF de las server actions). */
export function sameOriginRequest(origin: string | null, host: string | null): boolean {
  if (!origin || !host) return false;
  try {
    return new URL(origin).host.toLowerCase() === host.toLowerCase();
  } catch {
    return false;
  }
}
