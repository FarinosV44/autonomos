/**
 * Elección de cookies del visitante (LSSI art. 22.2, RGPD, guía de cookies de la AEPD 2023).
 * Módulo puro: sin React ni Next. Las funciones de navegador (readConsent / writeConsent) tocan
 * `document.cookie` solo cuando se llaman.
 *
 * La elección se guarda en una cookie propia («afd_consent», técnica: recuerda la decisión) con versión y
 * fecha. Caduca a los 12 meses (la guía de la AEPD admite hasta 24 como máximo). Si sube CONSENT_VERSION
 * (cambian las categorías o los fines), las elecciones anteriores dejan de valer y se vuelve a preguntar.
 */

/** Súbela cuando cambien las categorías, los proveedores o los fines: obliga a pedir consentimiento otra vez. */
export const CONSENT_VERSION = 1;
export const CONSENT_COOKIE = "afd_consent";
/** Vigencia de la elección: 12 meses. */
export const CONSENT_MAX_AGE_DAYS = 365;
const DAY_MS = 86_400_000;

/** Categorías opcionales; las necesarias están siempre activas y no se guardan. */
export interface ConsentChoice {
  analytics: boolean;
  marketing: boolean;
}

export interface StoredConsent extends ConsentChoice {
  v: number;
  /** Momento de la elección (ms desde 1970). */
  t: number;
}

export const REJECT_ALL: ConsentChoice = { analytics: false, marketing: false };
export const ACCEPT_ALL: ConsentChoice = { analytics: true, marketing: true };

export function serializeConsent(choice: ConsentChoice, now: number = Date.now()): string {
  const stored: StoredConsent = { v: CONSENT_VERSION, analytics: choice.analytics === true, marketing: choice.marketing === true, t: now };
  return encodeURIComponent(JSON.stringify(stored));
}

/** Devuelve la elección vigente o null (ausente, mal formada, de otra versión, caducada o con fecha futura). */
export function parseConsent(raw: string | null | undefined, now: number = Date.now()): StoredConsent | null {
  if (!raw) return null;
  let data: unknown;
  try {
    data = JSON.parse(decodeURIComponent(raw));
  } catch {
    return null;
  }
  if (typeof data !== "object" || data === null) return null;
  const d = data as Record<string, unknown>;
  if (d.v !== CONSENT_VERSION) return null;
  if (typeof d.analytics !== "boolean" || typeof d.marketing !== "boolean") return null;
  if (typeof d.t !== "number" || !Number.isFinite(d.t)) return null;
  if (d.t > now + DAY_MS) return null; // fecha futura: reloj manipulado o dato corrupto
  if (now - d.t > CONSENT_MAX_AGE_DAYS * DAY_MS) return null;
  return { v: CONSENT_VERSION, analytics: d.analytics, marketing: d.marketing, t: d.t };
}

/** Valor de una cookie en una cadena `document.cookie`. */
export function cookieValue(cookieString: string, name: string): string | null {
  for (const part of cookieString.split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    if (part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}

export function readConsent(now: number = Date.now()): StoredConsent | null {
  if (typeof document === "undefined") return null;
  return parseConsent(cookieValue(document.cookie, CONSENT_COOKIE), now);
}

export function writeConsent(choice: ConsentChoice, now: number = Date.now()): StoredConsent {
  const value = serializeConsent(choice, now);
  const secure = typeof location !== "undefined" && location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${CONSENT_COOKIE}=${value}; Path=/; Max-Age=${CONSENT_MAX_AGE_DAYS * 86_400}; SameSite=Lax${secure}`;
  return { v: CONSENT_VERSION, analytics: choice.analytics === true, marketing: choice.marketing === true, t: now };
}

/** Evento con el que el enlace «Configurar cookies» del pie pide abrir el panel. */
export const OPEN_SETTINGS_EVENT = "afd:cookie-settings";
export function openCookieSettings(): void {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(OPEN_SETTINGS_EVENT));
}
