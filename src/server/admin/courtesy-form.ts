/**
 * Cortesías por usuario (plan gratis concedido por el equipo): parte PURA, sin Next ni Supabase, para probarla con vitest.
 * Reglas, fechas con los atajos (y la ampliación desde la fecha de fin vigente) y estado de la cortesía.
 *
 * Una cortesía es la columna `plan_override` (+ `expires_at`) de `user_plan_overrides`: el motivo se guarda en `note`.
 * Ojo: `expires_at` es UNA sola fecha para la excepción. Cuando caduca, `resolveEntitlements` descarta el plan concedido y los
 * límites propios (la condición de fundador no caduca con ella), así que cambiarla afecta también a los límites.
 */
import type { PlanId } from "@/content/pricing";
import type { UserEntitlements } from "@/server/billing/entitlements";

export const COURTESY_PLANS = ["digital", "pro", "profesional"] as const satisfies readonly PlanId[];
export type CourtesyPlan = (typeof COURTESY_PLANS)[number];

export const DURATIONS = ["1m", "3m", "6m", "1y", "none", "date"] as const;
export type Duration = (typeof DURATIONS)[number];
export const DURATION_LABEL: Record<Duration, string> = { "1m": "1 mes", "3m": "3 meses", "6m": "6 meses", "1y": "1 año", none: "Sin fin", date: "Hasta una fecha" };
const MONTHS: Partial<Record<Duration, number>> = { "1m": 1, "3m": 3, "6m": 6, "1y": 12 };

export const REASON_MIN = 3;
/** 300 y no 500 (el tope de `note`): el motivo viaja también en `admin_audit_log.meta`, que admite 2 KB. */
export const REASON_MAX = 300;
/** Tope de una cortesía con fecha: más allá, es «sin fin» y debe decirse. */
export const MAX_YEARS_AHEAD = 10;

export type CourtesyError = "plan" | "duracion" | "fecha" | "motivo" | "confirmar" | "cambiada" | "extras" | "nada" | "id";

export const isCourtesyPlan = (v: unknown): v is CourtesyPlan => typeof v === "string" && (COURTESY_PLANS as readonly string[]).includes(v);
export const isDuration = (v: unknown): v is Duration => typeof v === "string" && (DURATIONS as readonly string[]).includes(v);

/** Motivo: sin caracteres de control, saltos de línea normalizados, entre REASON_MIN y REASON_MAX caracteres. */
export function parseReason(raw: unknown): { ok: true; reason: string } | { ok: false } {
  if (typeof raw !== "string") return { ok: false };
  // eslint-disable-next-line no-control-regex
  const v = raw.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, " ").trim();
  if (v.length < REASON_MIN || v.length > REASON_MAX) return { ok: false };
  return { ok: true, reason: v };
}

// ---------------------------------------------------------------------------------------------------------------------
// Fechas en hora de Madrid
// ---------------------------------------------------------------------------------------------------------------------
const PARTS = new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Madrid", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });

function madridWall(at: Date): { y: number; m: number; d: number; offsetMin: number } {
  const p = Object.fromEntries(PARTS.formatToParts(at).map((x) => [x.type, x.value]));
  const y = Number(p.year);
  const m = Number(p.month);
  const d = Number(p.day);
  const asUtc = Date.UTC(y, m - 1, d, Number(p.hour), Number(p.minute), Number(p.second));
  return { y, m, d, offsetMin: Math.round((asUtc - Math.floor(at.getTime() / 1000) * 1000) / 60000) };
}

/** Último segundo (23:59:59) del día `y-m-d` en Madrid, con el horario de verano que toque. */
export function endOfMadridDay(y: number, m: number, d: number): Date {
  const guess = Date.UTC(y, m - 1, d, 23, 59, 59);
  const { offsetMin } = madridWall(new Date(guess));
  return new Date(guess - offsetMin * 60_000);
}

const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** Suma meses al día de Madrid de `base` (si el día no existe en el mes de llegada, el último) y devuelve el final de ese día. */
export function addMonthsEnd(base: Date, months: number): Date {
  const w = madridWall(base);
  const total = w.m - 1 + months;
  const y = w.y + Math.floor(total / 12);
  const m = (((total % 12) + 12) % 12) + 1;
  return endOfMadridDay(y, m, Math.min(w.d, daysInMonth(y, m)));
}

/** «aaaa-mm-dd» real (no 2026-02-30) como final de ese día en Madrid; null si no es una fecha. */
export function parseDateEnd(raw: string): Date | null {
  const mt = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (!mt) return null;
  const [y, m, d] = [Number(mt[1]), Number(mt[2]), Number(mt[3])];
  if (m < 1 || m > 12 || d < 1 || d > daysInMonth(y, m)) return null;
  return endOfMadridDay(y, m, d);
}

export interface ExpiryResult {
  /** ISO UTC o null (sin fin). */
  expiresAt: string | null;
  /** ¿Se ha sumado a la fecha de fin vigente en vez de a hoy? */
  extended: boolean;
}

/**
 * Fecha de fin de una cortesía. Con una cortesía ACTIVA y fecha de fin, los atajos suman desde esa fecha (ampliar), no desde hoy.
 * Una fecha concreta o «sin fin» sustituyen a lo que hubiera. La fecha concreta tiene que ser futura.
 */
export function resolveExpiry(input: { duration: Duration; date?: string; now: Date; currentEnd: Date | null }): { ok: true; value: ExpiryResult } | { ok: false; error: "fecha" | "duracion" } {
  const { duration, now } = input;
  if (duration === "none") return { ok: true, value: { expiresAt: null, extended: false } };
  if (duration === "date") {
    const end = parseDateEnd((input.date ?? "").trim());
    if (!end || end.getTime() <= now.getTime()) return { ok: false, error: "fecha" };
    if (end.getTime() > addMonthsEnd(now, MAX_YEARS_AHEAD * 12).getTime()) return { ok: false, error: "fecha" };
    return { ok: true, value: { expiresAt: end.toISOString(), extended: false } };
  }
  const months = MONTHS[duration];
  if (!months) return { ok: false, error: "duracion" };
  const extend = input.currentEnd !== null && input.currentEnd.getTime() > now.getTime();
  const end = addMonthsEnd(extend ? input.currentEnd! : now, months);
  return { ok: true, value: { expiresAt: end.toISOString(), extended: extend } };
}

// ---------------------------------------------------------------------------------------------------------------------
// Estado de la cortesía
// ---------------------------------------------------------------------------------------------------------------------
export interface OverrideRecord {
  user_id: string;
  plan_override: string | null;
  limits: Record<string, unknown>;
  founder: boolean;
  locked_monthly_cents: number | null;
  locked_yearly_cents: number | null;
  note: string | null;
  expires_at: string | null;
  updated_at: string;
  updated_by: string | null;
}

export type CourtesyState =
  | { state: "none" }
  | { state: "active"; plan: CourtesyPlan; expiresAt: string | null; reason: string | null }
  | { state: "expired"; plan: CourtesyPlan; expiresAt: string; reason: string | null };

/** Cortesía de una fila de excepciones: activa, caducada o ninguna. Solo cuentan los planes de pago. */
export function courtesyState(row: (Pick<OverrideRecord, "plan_override" | "expires_at"> & { note?: string | null }) | null | undefined, now: Date): CourtesyState {
  if (!row || !isCourtesyPlan(row.plan_override)) return { state: "none" };
  if (row.expires_at && new Date(row.expires_at).getTime() <= now.getTime()) return { state: "expired", plan: row.plan_override, expiresAt: row.expires_at, reason: row.note ?? null };
  return { state: "active", plan: row.plan_override, expiresAt: row.expires_at, reason: row.note ?? null };
}

/** ¿Tiene la excepción límites propios, que comparten la fecha de fin de la cortesía? (La condición de fundador no caduca con ella: ver resolveEntitlements.) */
export const hasExtras = (row: Pick<OverrideRecord, "limits">): boolean => Object.keys(row.limits ?? {}).length > 0;

export type PlanOrigin = { kind: "subscription" } | { kind: "courtesy"; until: string | null } | { kind: "free" };

/** De dónde sale el plan efectivo, según los derechos que calcula entitlements (los mismos que ve el usuario). */
export function planOrigin(ent: Pick<UserEntitlements, "plan" | "granted" | "overrideExpiresAt">): PlanOrigin {
  if (ent.granted) return { kind: "courtesy", until: ent.overrideExpiresAt };
  return ent.plan === "free" ? { kind: "free" } : { kind: "subscription" };
}

// ---------------------------------------------------------------------------------------------------------------------
// Planes de concesión y retirada (puros: reciben la fila actual ya leída)
// ---------------------------------------------------------------------------------------------------------------------
export interface GrantRaw {
  plan: string;
  duration: string;
  date: string;
  reason: string;
  /** Casilla «Confirmo dar el plan X gratis hasta Y». */
  confirm: boolean;
  /** Casilla de aceptación cuando la excepción tiene límites propios o fundador y cambia la fecha. */
  ackExtras: boolean;
  /** `updated_at` de la fila que vio el admin al abrir el formulario ("" = no había fila). */
  seen: string;
}

export type GrantPlan = { ok: true; plan: CourtesyPlan; expiresAt: string | null; extended: boolean; reason: string } | { ok: false; error: CourtesyError };

const seenOf = (before: OverrideRecord | null) => before?.updated_at ?? "";
const sameInstant = (a: string | null, b: string | null) => (a === null || b === null ? a === b : new Date(a).getTime() === new Date(b).getTime());

export function planGrant(raw: GrantRaw, before: OverrideRecord | null, now: Date): GrantPlan {
  if (!isCourtesyPlan(raw.plan)) return { ok: false, error: "plan" };
  if (!isDuration(raw.duration)) return { ok: false, error: "duracion" };
  const reason = parseReason(raw.reason);
  if (!reason.ok) return { ok: false, error: "motivo" };
  const st = courtesyState(before, now);
  const currentEnd = st.state === "active" && st.expiresAt ? new Date(st.expiresAt) : null;
  const expiry = resolveExpiry({ duration: raw.duration, date: raw.date, now, currentEnd });
  if (!expiry.ok) return { ok: false, error: expiry.error };
  if (!raw.confirm) return { ok: false, error: "confirmar" };
  if (raw.seen !== seenOf(before)) return { ok: false, error: "cambiada" };
  if (before && hasExtras(before) && !sameInstant(before.expires_at, expiry.value.expiresAt) && !raw.ackExtras) return { ok: false, error: "extras" };
  return { ok: true, plan: raw.plan, expiresAt: expiry.value.expiresAt, extended: expiry.value.extended, reason: reason.reason };
}

export interface RevokeRaw {
  reason: string;
  seen: string;
}

export type RevokePlan = { ok: true; reason: string; note: string; expiresAt: string | null } | { ok: false; error: CourtesyError };

/**
 * Retirar: `plan_override` pasa a null y se conserva el resto (límites, fundador, precios fijados). Si la cortesía seguía viva, la fecha
 * de fin se quita para que los límites y la condición de fundador NO caduquen con ella; si ya había caducado, se deja como estaba (lo
 * que ya caducó no se resucita).
 */
export function planRevoke(raw: RevokeRaw, before: OverrideRecord | null, now: Date): RevokePlan {
  const reason = parseReason(raw.reason);
  if (!reason.ok) return { ok: false, error: "motivo" };
  if (!before || !isCourtesyPlan(before.plan_override)) return { ok: false, error: "nada" };
  if (raw.seen !== seenOf(before)) return { ok: false, error: "cambiada" };
  const st = courtesyState(before, now);
  return { ok: true, reason: reason.reason, note: `Cortesía retirada: ${reason.reason}`.slice(0, 500), expiresAt: st.state === "expired" ? before.expires_at : null };
}

/** Datos mínimos de una cortesía para el registro de auditoría (sin el texto de una nota anterior entera). */
export function snapshot(row: OverrideRecord | null): Record<string, unknown> {
  if (!row) return { exists: false };
  return { exists: true, plan: row.plan_override, expires: row.expires_at, founder: row.founder, limits: row.limits, note: row.note ? Array.from(row.note).slice(0, 60).join("") : null };
}
