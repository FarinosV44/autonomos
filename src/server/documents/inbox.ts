import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ocrAllowanceFor, type OcrAllowance } from "@/server/billing/document-limits";
import { madridIso } from "@/lib/madrid-date";
import { DAILY_CALLS, DAILY_COST_MICRO_USD, documentAiConfigured, STALE_SECONDS } from "./config";

/** Fila de la bandeja (lectura con el cliente de SESIÓN: RLS por titular). */
export interface InboxRow {
  id: string;
  original_name: string;
  mime_type: string;
  status: string;
  created_at: string;
  issuer_name: string | null;
  doc_number: string | null;
  doc_date: string | null;
  doc_total_cents: number | null;
  currency: string | null;
  confidence: string | null;
  last_error: string | null;
  processing_started_at: string | null;
  /** Última modificación (el trigger la actualiza al anotar el motivo de espera): decide cuándo reanudar `daily_limit`. */
  updated_at?: string | null;
  doc_kind: string | null;
}

export const INBOX_COLUMNS = "id,original_name,mime_type,status,created_at,issuer_name,doc_number,doc_date,doc_total_cents,currency,confidence,last_error,processing_started_at,updated_at,doc_kind";

export async function loadInbox(supabase: SupabaseClient, userId: string): Promise<InboxRow[]> {
  const { data } = await supabase.from("documents").select(INBOX_COLUMNS).eq("owner_id", userId).order("created_at", { ascending: false }).limit(300).returns<InboxRow[]>();
  return (data ?? []).map((r) => ({ ...r, doc_total_cents: r.doc_total_cents === null ? null : Number(r.doc_total_cents) }));
}

/** Pendientes que esperan algo del usuario o del calendario (cupo, aviso, tope diario): no se relanzan solos. */
const WAITING = new Set(["quota_exceeded", "consent_required", "daily_limit"]);
export const isWaiting = (r: Pick<InboxRow, "status" | "last_error">) => r.status === "uploaded" && r.last_error !== null && WAITING.has(r.last_error);

/**
 * Documentos que conviene (re)lanzar al abrir la bandeja: pendientes, atascados y los que esperaban algo que ya ha pasado.
 * No hay tarea programada ni worker: la reanudación la dispara el propio usuario al abrir la bandeja (DocumentsResume).
 * - `daily_limit` (tope diario de llamadas al modelo): se reanuda cuando el aviso es de un día anterior (día de Madrid).
 *   Si ese mismo día vuelve a chocar, el aviso se actualiza a hoy y no se relanza hasta mañana: sin bucles.
 * - `quota_exceeded`: solo si le quedan lecturas (`quotaLeft` > 0: cupo renovado, cambio de plan o paquete).
 * - `consent_required` sigue esperando al usuario.
 */
export function resumableIds(rows: readonly InboxRow[], now: Date = new Date(), opts: { quotaLeft?: number | null } = {}): string[] {
  const staleBefore = now.getTime() - STALE_SECONDS * 1000;
  const today = madridIso(now);
  const ready = (r: InboxRow) => {
    if (r.status !== "uploaded") return false;
    if (!isWaiting(r)) return true;
    if (r.last_error === "daily_limit") return Boolean(r.updated_at) && madridIso(new Date(r.updated_at!)) < today;
    if (r.last_error === "quota_exceeded") return (opts.quotaLeft ?? 0) > 0;
    return false;
  };
  return rows
    .filter((r) => ready(r) || (r.status === "processing" && r.processing_started_at !== null && Date.parse(r.processing_started_at) < staleBefore))
    .map((r) => r.id)
    .slice(0, 20);
}

export interface QuotaView extends OcrAllowance {
  used: number;
  /**
   * Llamadas al modelo que quedan HOY en el tope diario (DAILY_CALLS; 0 si el gasto del día ya llegó al tope), o null si no
   * se ha podido leer. Es un máximo de lecturas: repetir una con el modelo grande gasta dos llamadas.
   */
  dailyCallsLeft: number | null;
}

/** Remanente diario de llamadas a partir de las filas del día de `usage_counters` (ocr_calls y ocr_cost_micro_usd). */
export function dailyCallsLeft(rows: ReadonlyArray<{ metric: string; value: number }> | null | undefined, maxCalls: number = DAILY_CALLS, maxCostMicroUsd: number = DAILY_COST_MICRO_USD): number {
  const v = (m: string) => Number(rows?.find((r) => r.metric === m)?.value ?? 0);
  if (v("ocr_cost_micro_usd") >= maxCostMicroUsd) return 0;
  return Math.max(0, maxCalls - v("ocr_calls"));
}

/** Cupo y consumo del periodo actual y llamadas diarias que quedan (usage_counters: el usuario lee los suyos). */
export async function loadQuota(supabase: SupabaseClient, userId: string, now: Date = new Date()): Promise<QuotaView | null> {
  try {
    const allowance = await ocrAllowanceFor(supabase, userId, now);
    const { data } = await supabase.from("usage_counters").select("value").eq("user_id", userId).eq("period", allowance.period).eq("metric", "ocr_docs").maybeSingle<{ value: number }>();
    const day = await supabase.from("usage_counters").select("metric,value").eq("user_id", userId).eq("period", madridIso(now)).in("metric", ["ocr_calls", "ocr_cost_micro_usd"]);
    return { ...allowance, used: Number(data?.value ?? 0), dailyCallsLeft: day.error ? null : dailyCallsLeft(day.data as Array<{ metric: string; value: number }> | null) };
  } catch {
    return null;
  }
}

/** ¿Se puede subir y leer? Función activa con clave y service_role disponible. */
export function documentAiAvailable(): boolean {
  return documentAiConfigured() && Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);
}
