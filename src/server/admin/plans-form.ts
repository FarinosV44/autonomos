import { LIMIT_KEYS, type LimitKey } from "@/content/pricing";
import type { PartialLimits } from "@/server/billing/entitlements";

/**
 * Lectura y validación de los formularios de /admin/planes/ (sin acceso a datos: se prueba aparte).
 * Cada función devuelve `{ ok: true, ... }` o `{ ok: false, error }` con un texto para mostrar.
 */
type Parsed<T> = ({ ok: true } & T) | { ok: false; error: string };

const str = (v: FormDataEntryValue | null | undefined) => (typeof v === "string" ? v.trim() : "");

/** «9,90» o «9.90» → 990 céntimos. Vacío → null (usa el valor del código). */
export function parseEuroToCents(raw: string, max = 10_000): Parsed<{ cents: number | null }> {
  const v = raw.trim().replace(/\s/g, "").replace(",", ".");
  if (v === "") return { ok: true, cents: null };
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(v)) return { ok: false, error: "El precio debe ser un importe en euros, p. ej. 9,90." };
  const n = Math.round(Number(v) * 100);
  if (n > max * 100) return { ok: false, error: "El precio es demasiado alto." };
  return { ok: true, cents: n };
}

/** Entero ≥ 0 hasta 10 millones. Vacío → undefined (usa el valor del código). «sin» / «ilimitado» → null cuando se admite. */
export function parseLimitField(key: LimitKey, raw: string): Parsed<{ value: number | null | undefined }> {
  const v = raw.trim().toLowerCase();
  if (v === "") return { ok: true, value: undefined };
  const unlimitedAllowed = key === "savedSimulations" || key === "manualOperationsPerMonth";
  if (v === "sin" || v === "ilimitado" || v === "∞") {
    return unlimitedAllowed ? { ok: true, value: null } : { ok: false, error: "Este límite no admite «sin límite»: escribe un número." };
  }
  if (!/^\d{1,8}$/.test(v)) return { ok: false, error: "Los límites son números enteros (o «sin» donde se admite)." };
  const n = Number(v);
  if (n > 10_000_000) return { ok: false, error: "El límite es demasiado alto." };
  return { ok: true, value: n };
}

export const LIMIT_LABEL: Record<LimitKey, string> = {
  aiDocumentsPerMonth: "Documentos leídos con IA",
  assistantMessagesPerMonth: "Mensajes al asistente por mes",
  mcpCallsPerDay: "Llamadas MCP por día",
  storageMb: "Almacenamiento (MB)",
  savedSimulations: "Simulaciones guardadas",
  manualOperationsPerMonth: "Operaciones manuales por mes",
};

/** Límites que hoy NINGÚN código hace cumplir: se guardan pero no tienen efecto todavía (el admin lo avisa). La cuota de lectura con IA sí se aplica (src/server/documents/process.ts). */
export const NOT_APPLIED_LIMITS: readonly LimitKey[] = ["mcpCallsPerDay"];

/** Límites del formulario (campos `limit_<clave>` y `mcpPrivate`): solo los que se rellenan. */
export function parseLimitsForm(form: FormData, opts: { mcpPrivate?: boolean } = {}): Parsed<{ limits: PartialLimits }> {
  const limits: Record<string, number | null | boolean> = {};
  for (const key of LIMIT_KEYS) {
    const r = parseLimitField(key, str(form.get(`limit_${key}`)));
    if (!r.ok) return { ok: false, error: `${LIMIT_LABEL[key]}: ${r.error}` };
    if (r.value !== undefined) limits[key] = r.value;
  }
  // La casilla «MCP privado» solo cuenta si el formulario la muestra como parte de la configuración.
  const mcp = str(form.get("mcpPrivate"));
  if (opts.mcpPrivate !== false && (mcp === "on" || mcp === "off")) limits.mcpPrivate = mcp === "on";
  return { ok: true, limits: limits as PartialLimits };
}

export function parseExpiry(raw: string): Parsed<{ iso: string | null }> {
  if (raw === "") return { ok: true, iso: null };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return { ok: false, error: "La fecha de caducidad no es válida." };
  const d = new Date(`${raw}T23:59:59+01:00`);
  if (Number.isNaN(d.getTime())) return { ok: false, error: "La fecha de caducidad no es válida." };
  return { ok: true, iso: d.toISOString() };
}

export function parseEmail(raw: string): Parsed<{ email: string }> {
  const v = raw.trim().toLowerCase();
  if (v.length > 320 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return { ok: false, error: "Escribe un correo válido." };
  return { ok: true, email: v };
}

/** Paquete adicional del formulario: identificador, texto, cantidad, precio en euros (obligatorio), validez en días (vacío = no caduca) y activo. */
export interface PackFormValues {
  id: string;
  label: string;
  quantity: number;
  priceCents: number;
  validityDays: number | null;
  active: boolean;
}

export function parsePackForm(form: FormData): Parsed<{ pack: PackFormValues }> {
  const id = str(form.get("pack_id")).toLowerCase();
  if (!/^[a-z][a-z0-9_]{1,39}$/.test(id)) return { ok: false, error: "El identificador va en minúsculas, números y guion bajo (2 a 40 caracteres)." };
  const label = str(form.get("label"));
  if (label.length < 1 || label.length > 80) return { ok: false, error: "El texto del paquete tiene entre 1 y 80 caracteres." };
  const qty = str(form.get("quantity"));
  if (!/^[0-9]{1,6}$/.test(qty) || Number(qty) < 1 || Number(qty) > 100_000) return { ok: false, error: "La cantidad es un entero entre 1 y 100.000." };
  const price = parseEuroToCents(str(form.get("price")), 10_000);
  if (!price.ok || price.cents === null || price.cents < 1) return { ok: false, error: "El precio es obligatorio (en euros, sin IVA)." };
  const v = str(form.get("validity_days"));
  if (v !== "" && (!/^[0-9]{1,4}$/.test(v) || Number(v) < 1 || Number(v) > 3650)) return { ok: false, error: "La validez son días, entre 1 y 3650 (vacío = no caduca)." };
  return { ok: true, pack: { id, label, quantity: Number(qty), priceCents: price.cents, validityDays: v === "" ? null : Number(v), active: form.get("active") === "on" } };
}
