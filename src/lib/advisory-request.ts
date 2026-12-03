/**
 * Solicitud del servicio profesional «Con asesor» (y de los servicios del catálogo): campos, límites y validación.
 * Función pura que comparten el formulario (/con-asesor/) y el servidor; el servidor vuelve a validar siempre.
 */
import { getPlan } from "@/content/pricing";
import { ACTIVE_SERVICES } from "@/content/services";
import { checkSpanishTaxId } from "@/lib/tax-id";
import { validateEmail } from "@/lib/form-validation";
// Función pura (sin dependencias de servidor): la misma regla que aplica el envío de correos y la columna en SQL.
import { isValidAddress } from "@/server/email/resend";

/** Versión del texto de consentimiento que acepta quien envía la solicitud (se guarda con ella). */
export const ADVISORY_CONSENT_VERSION = "2026-12-03";

/** Nivel elegido (los de pricing.ts) o «aún no lo sé». */
export const TIER_IDS = ["esencial", "completo", "avanzado", "sin_decidir"] as const;
export type TierChoice = (typeof TIER_IDS)[number];

/** Servicio del catálogo o «solo el plan Con asesor». */
export const PLAN_ONLY = "plan";

export const LIMITS = { name: 120, email: 254, phone: 30, taxId: 20, message: 2000, messageMin: 15 } as const;

/** Estados de una solicitud en el backoffice (mismo orden que el flujo). */
export const REQUEST_STATUSES = ["nueva", "contactada", "encargo_enviado", "activa", "cerrada", "descartada"] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];
export const REQUEST_STATUS_LABEL: Record<RequestStatus, string> = {
  nueva: "Nueva",
  contactada: "Contactada",
  encargo_enviado: "Hoja de encargo enviada",
  activa: "Activa",
  cerrada: "Cerrada (encargo terminado)",
  descartada: "Descartada",
};

export interface AdvisoryDraft {
  tier: string;
  service: string;
  name: string;
  email: string;
  phone: string;
  taxId: string;
  message: string;
  consent: boolean;
}

export type AdvisoryErrors = Partial<Record<keyof AdvisoryDraft, string>>;

export interface AdvisoryRequestInput {
  tier: TierChoice;
  /** id de un servicio activo o null («solo el plan Con asesor»). */
  serviceId: string | null;
  name: string;
  email: string;
  phone: string | null;
  taxId: string | null;
  message: string;
}

export const EMPTY_DRAFT: AdvisoryDraft = { tier: "", service: "", name: "", email: "", phone: "", taxId: "", message: "", consent: false };

export function tierOptions(): Array<{ value: TierChoice; label: string }> {
  const tiers = getPlan("profesional").tiers ?? [];
  const fmt = (n: number) => new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR" }).format(n);
  return [...tiers.map((t) => ({ value: t.id as TierChoice, label: `${t.name}: ${fmt(t.monthly)} al mes + IVA` })), { value: "sin_decidir", label: "Aún no lo sé: quiero que me orientéis" }];
}

export function serviceOptions(): Array<{ value: string; label: string }> {
  return [{ value: PLAN_ONLY, label: "Plan Con asesor (cuota mensual)" }, ...ACTIVE_SERVICES().map((s) => ({ value: s.id, label: s.name }))];
}

// Caracteres de control (incluidos los separadores de línea Unicode): fuera de nombre, correo, teléfono y NIF.
const CONTROL = new RegExp("[\\u0000-\\u001f\\u007f\\u2028\\u2029]", "g");
const oneLine = (s: string) => s.replace(CONTROL, " ").replace(/\s+/g, " ").trim();
/** Mensaje: se conservan los saltos de línea; fuera el resto de controles. */
const MESSAGE_CONTROL = new RegExp("[\\u0000-\\u0008\\u000b\\u000c\\u000e-\\u001f\\u007f]", "g");
const PHONE = /^\+?[0-9 ().-]{6,30}$/;

export function validateAdvisory(d: AdvisoryDraft): AdvisoryErrors {
  const e: AdvisoryErrors = {};
  if (!(TIER_IDS as readonly string[]).includes(d.tier)) e.tier = "Elige un nivel del plan o «Aún no lo sé».";
  if (!serviceOptions().some((o) => o.value === d.service)) e.service = "Elige qué necesitas.";
  const name = oneLine(d.name);
  if (name.length < 2) e.name = "Dinos cómo te llamas.";
  else if (name.length > LIMITS.name) e.name = `El nombre admite hasta ${LIMITS.name} caracteres.`;
  const email = validateEmail(d.email);
  if (email) e.email = email;
  else if (d.email.trim().length > LIMITS.email || !isValidAddress(d.email.trim())) e.email = "Revisa el correo: debe tener el formato nombre@dominio.es, sin espacios, comas ni comillas.";
  const phone = oneLine(d.phone);
  if (phone && !PHONE.test(phone)) e.phone = "Revisa el teléfono: solo números, espacios y el prefijo +34 si quieres.";
  const taxId = oneLine(d.taxId);
  if (taxId && (taxId.length > LIMITS.taxId || !checkSpanishTaxId(taxId).valid)) e.taxId = "Revisa el NIF: la letra o el dígito de control no cuadran. Si prefieres, déjalo en blanco.";
  const msg = d.message.trim();
  if (msg.length < LIMITS.messageMin) e.message = `Cuéntanos un poco más (al menos ${LIMITS.messageMin} caracteres).`;
  else if (msg.length > LIMITS.message) e.message = `El mensaje admite hasta ${LIMITS.message.toLocaleString("es-ES")} caracteres.`;
  if (!d.consent) e.consent = "Necesitamos tu consentimiento para tratar tus datos y comunicárselos a Praetoria Abogados.";
  return e;
}

/** Valida y normaliza. Lo que devuelve es lo único que se guarda. */
export function parseAdvisory(raw: unknown): { ok: true; value: AdvisoryRequestInput } | { ok: false; errors: AdvisoryErrors } {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const str = (k: string, max = 4000) => (typeof o[k] === "string" ? (o[k] as string).slice(0, max) : "");
  const d: AdvisoryDraft = {
    tier: str("tier", 40),
    service: str("service", 60),
    name: str("name", 400),
    email: str("email", 400),
    phone: str("phone", 100),
    taxId: str("taxId", 100),
    message: str("message", LIMITS.message + 200),
    consent: o.consent === true,
  };
  const errors = validateAdvisory(d);
  if (Object.keys(errors).length) return { ok: false, errors };
  const phone = oneLine(d.phone);
  const taxId = oneLine(d.taxId);
  return {
    ok: true,
    value: {
      tier: d.tier as TierChoice,
      serviceId: d.service === PLAN_ONLY ? null : d.service,
      name: oneLine(d.name),
      email: d.email.trim().toLowerCase(),
      phone: phone || null,
      taxId: taxId ? checkSpanishTaxId(taxId).normalized : null,
      message: d.message.replace(MESSAGE_CONTROL, "").trim(),
    },
  };
}

const GMAIL = new Set(["gmail.com", "googlemail.com"]);

/**
 * Clave del correo para los límites (no para escribir al cliente): minúsculas, sin el «+alias» y, en Gmail, sin puntos
 * en la parte local y con googlemail.com como gmail.com. Así los alias cuentan como el mismo buzón.
 */
export function emailKey(email: string): string {
  const e = email.trim().toLowerCase();
  const at = e.lastIndexOf("@");
  if (at < 1) return e;
  let local = e.slice(0, at).split("+")[0];
  let domain = e.slice(at + 1);
  if (GMAIL.has(domain)) {
    local = local.replaceAll(".", "");
    domain = "gmail.com";
  }
  return `${local}@${domain}`;
}

export function tierLabel(t: string): string {
  if (t === "sin_decidir") return "Sin decidir";
  return getPlan("profesional").tiers?.find((x) => x.id === t)?.name ?? t;
}

export function serviceLabel(id: string | null): string {
  if (!id) return "Plan Con asesor";
  return ACTIVE_SERVICES().find((s) => s.id === id)?.name ?? id;
}
