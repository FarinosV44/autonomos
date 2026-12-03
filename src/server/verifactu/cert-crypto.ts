import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * Cifrado en reposo de la clave privada y del certificado del titular: AES-256-GCM con la clave VERIFACTU_CERT_KEY (32 bytes en
 * base64, fuera de la base de datos). Formato «v1.» + base64(iv de 12 bytes | etiqueta de 16 | cifrado). Los datos asociados
 * (AAD) atan cada valor a su titular y a su campo: un cifrado copiado a otra fila u otra columna no se descifra.
 * Sin clave válida no se cifra ni se descifra nada (falla cerrado).
 */
const VERSION = "v1";
const IV_BYTES = 12;
const TAG_BYTES = 16;

export class CertKeyMissingError extends Error {
  constructor() {
    super("VERIFACTU_CERT_KEY no está configurada o no son 32 bytes en base64");
    this.name = "CertKeyMissingError";
  }
}

/** Clave de 32 bytes desde el entorno, o null si falta o no es válida. */
export function certKeyFromEnv(env: NodeJS.ProcessEnv = process.env): Buffer | null {
  const raw = env.VERIFACTU_CERT_KEY?.trim();
  if (!raw || !/^[A-Za-z0-9+/]+={0,2}$/.test(raw)) return null;
  const key = Buffer.from(raw, "base64");
  return key.length === 32 ? key : null;
}

/** AAD de un campo de un titular. */
export const certAad = (ownerId: string, field: "key" | "cert") => `verifactu-cert:${VERSION}:${ownerId}:${field}`;

export function sealSecret(key: Buffer, plaintext: string, aad: string): string {
  if (key.length !== 32) throw new CertKeyMissingError();
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, iv, { authTagLength: TAG_BYTES });
  cipher.setAAD(Buffer.from(aad, "utf8"));
  const ct = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return `${VERSION}.${Buffer.concat([iv, cipher.getAuthTag(), ct]).toString("base64")}`;
}

/** Descifra; lanza si el formato, la clave, los datos asociados o el contenido no cuadran (GCM detecta cualquier cambio). */
export function openSecret(key: Buffer, sealed: string, aad: string): string {
  if (key.length !== 32) throw new CertKeyMissingError();
  const [version, body] = sealed.split(".", 2);
  if (version !== VERSION || !body) throw new Error("verifactu: cifrado con formato desconocido");
  const buf = Buffer.from(body, "base64");
  if (buf.length < IV_BYTES + TAG_BYTES + 1) throw new Error("verifactu: cifrado demasiado corto");
  const decipher = createDecipheriv("aes-256-gcm", key, buf.subarray(0, IV_BYTES), { authTagLength: TAG_BYTES });
  decipher.setAAD(Buffer.from(aad, "utf8"));
  decipher.setAuthTag(buf.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));
  return Buffer.concat([decipher.update(buf.subarray(IV_BYTES + TAG_BYTES)), decipher.final()]).toString("utf8");
}
