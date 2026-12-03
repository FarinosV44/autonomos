/**
 * Verificación en dos pasos (TOTP) con Supabase Auth. Lógica sin React ni Next: recibe la parte `auth.mfa` del
 * cliente de Supabase, así que se prueba con un doble. La usan /acceso/mfa/, /app/ajustes/seguridad/ y el login.
 */

/** Lo mínimo que usamos de `supabase.auth.mfa` (el cliente real lo cumple de forma estructural). */
export interface MfaApi {
  listFactors(): Promise<{ data: { all: MfaFactor[] } | null; error: { message: string } | null }>;
  enroll(p: { factorType: "totp"; friendlyName?: string }): Promise<{ data: { id: string; totp: { qr_code: string; secret: string; uri: string } } | null; error: { message: string } | null }>;
  challengeAndVerify(p: { factorId: string; code: string }): Promise<{ error: { message: string } | null }>;
  unenroll(p: { factorId: string }): Promise<{ error: { message: string } | null }>;
  getAuthenticatorAssuranceLevel(): Promise<{ data: { currentLevel: string | null; nextLevel: string | null } | null; error: { message: string } | null }>;
}

export interface MfaFactor {
  id: string;
  factor_type: string;
  status: "verified" | "unverified";
  friendly_name?: string | null;
  created_at?: string | null;
}

export const TOTP_FRIENDLY_NAME = "Aplicación de autenticación";

/** Quita espacios y guiones que los usuarios copian junto al código («123 456»). */
export function normalizeTotp(code: string): string {
  return code.replace(/[\s-]/g, "");
}

export function validateTotp(code: string): string | null {
  const c = normalizeTotp(code);
  if (c === "") return "Escribe el código de 6 dígitos de tu aplicación.";
  if (!/^\d{6}$/.test(c)) return "El código tiene 6 dígitos, sin letras.";
  return null;
}

/** Clave manual en bloques de 4 para leerla y teclearla con comodidad. */
export function formatSecret(secret: string): string {
  return (secret.replace(/\s/g, "").match(/.{1,4}/g) ?? []).join(" ");
}

/** ¿Tras la contraseña falta el segundo factor? (tiene un factor verificado y la sesión aún es aal1). */
export function needsMfaChallenge(aal: { currentLevel: string | null; nextLevel: string | null } | null | undefined): boolean {
  return aal?.nextLevel === "aal2" && aal.currentLevel !== "aal2";
}

/** Traduce los errores de Supabase sin filtrar el texto original. */
export function translateMfaError(msg: string): string {
  if (/invalid totp|invalid code|code.*(incorrect|invalid)|verification failed/i.test(msg)) return "El código no es correcto o ha caducado. Espera al siguiente y vuelve a probar.";
  if (/rate|too many|over_request/i.test(msg)) return "Demasiados intentos. Espera unos minutos.";
  if (/aal2|assurance/i.test(msg)) return "Confirma tu identidad con un código para hacer este cambio.";
  return "No se ha podido completar. Inténtalo de nuevo.";
}

export const verifiedTotp = (all: MfaFactor[]) => all.find((f) => f.factor_type === "totp" && f.status === "verified") ?? null;

export type MfaStatus = { kind: "off" } | { kind: "on"; factorId: string };

export async function loadMfaStatus(mfa: MfaApi): Promise<MfaStatus> {
  const { data, error } = await mfa.listFactors();
  if (error || !data) throw new Error(error?.message ?? "listFactors");
  const f = verifiedTotp(data.all);
  return f ? { kind: "on", factorId: f.id } : { kind: "off" };
}

export interface Enrollment {
  factorId: string;
  /** Data URL SVG listo para <img>, o null si no es utilizable. */
  qr: string | null;
  secret: string;
}

/**
 * Empieza la inscripción. Un intento anterior sin terminar deja un factor «unverified» que impediría repetir con el
 * mismo nombre: se retiran antes (solo los no verificados; nunca uno activo).
 */
export async function startEnrollment(mfa: MfaApi): Promise<Enrollment> {
  const list = await mfa.listFactors();
  if (list.error || !list.data) throw new Error(list.error?.message ?? "listFactors");
  for (const f of list.data.all) if (f.factor_type === "totp" && f.status === "unverified") await mfa.unenroll({ factorId: f.id });
  // GoTrue no siempre lista los factores sin verificar, así que un intento a medias puede seguir ocupando el nombre y no se
  // puede retirar desde aquí: cada intento lleva un nombre propio (el nombre solo se ve en la propia app de autenticación).
  const stamp = new Date().toISOString().slice(0, 16).replace("T", " ");
  let last: { message: string } | null = null;
  for (let i = 0; i < 3; i++) {
    const friendlyName = `${TOTP_FRIENDLY_NAME} (${stamp}${i ? `-${i}` : ""})`;
    const { data, error } = await mfa.enroll({ factorType: "totp", friendlyName });
    if (data && !error) return { factorId: data.id, qr: qrDataUrl(data.totp.qr_code), secret: data.totp.secret };
    last = error;
    if (!/friendly name|already exists/i.test(error?.message ?? "")) break;
  }
  throw new Error(last?.message ?? "enroll");
}

/** Confirma la inscripción (o supera el desafío) con el código. Lanza con el mensaje de Supabase si falla. */
export async function verifyCode(mfa: MfaApi, factorId: string, code: string): Promise<void> {
  const { error } = await mfa.challengeAndVerify({ factorId, code: normalizeTotp(code) });
  if (error) throw new Error(error.message);
}

/** Desactiva el 2FA: pide un código vigente (Supabase exige aal2 para retirar un factor verificado). */
export async function disableTotp(mfa: MfaApi, factorId: string, code: string): Promise<void> {
  await verifyCode(mfa, factorId, code);
  const { error } = await mfa.unenroll({ factorId });
  if (error) throw new Error(error.message);
}

/** Cancela una inscripción a medias (factor aún sin verificar). */
export async function cancelEnrollment(mfa: MfaApi, factorId: string): Promise<void> {
  await mfa.unenroll({ factorId });
}

/**
 * El QR de Supabase llega como `data:image/svg+xml;utf-8,<svg …>` sin codificar (los navegadores no siempre lo
 * aceptan). Se re-codifica como data URL válido; solo se admiten imágenes SVG en data URL (si no, null y la pantalla
 * muestra únicamente la clave manual). El `img-src` de la CSP ya permite data:.
 */
export function qrDataUrl(qr: string): string | null {
  if (/^data:image\/svg\+xml;base64,[A-Za-z0-9+/=]+$/.test(qr)) return qr;
  const m = /^data:image\/svg\+xml;(?:charset=)?utf-8,([\s\S]+)$/i.exec(qr);
  // Versiones actuales de Supabase: el SVG llega en bruto, sin el prefijo data: (su documentación pide añadirlo en la app).
  if (!m && !/^\s*<(\?xml|svg)/i.test(qr)) return null;
  let svg = m ? m[1]! : qr;
  try {
    svg = decodeURIComponent(svg);
  } catch {
    // ya venía sin codificar
  }
  // Dentro de <img> un SVG no ejecuta scripts; aun así solo se acepta si es un SVG (con o sin cabecera XML).
  return /^\s*(<\?xml[^>]*\?>\s*)?<svg[\s/>]/i.test(svg) ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}` : null;
}
