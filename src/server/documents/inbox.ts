import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ocrAllowanceFor, type OcrAllowance } from "@/server/billing/document-limits";
import { documentAiConfigured, STALE_SECONDS } from "./config";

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
  doc_kind: string | null;
}

export const INBOX_COLUMNS = "id,original_name,mime_type,status,created_at,issuer_name,doc_number,doc_date,doc_total_cents,currency,confidence,last_error,processing_started_at,doc_kind";

export async function loadInbox(supabase: SupabaseClient, userId: string): Promise<InboxRow[]> {
  const { data } = await supabase.from("documents").select(INBOX_COLUMNS).eq("owner_id", userId).order("created_at", { ascending: false }).limit(300).returns<InboxRow[]>();
  return (data ?? []).map((r) => ({ ...r, doc_total_cents: r.doc_total_cents === null ? null : Number(r.doc_total_cents) }));
}

/** Pendientes que esperan algo del usuario o del calendario (cupo, aviso, tope diario): no se relanzan solos. */
const WAITING = new Set(["quota_exceeded", "consent_required", "daily_limit"]);
export const isWaiting = (r: Pick<InboxRow, "status" | "last_error">) => r.status === "uploaded" && r.last_error !== null && WAITING.has(r.last_error);

/** Documentos que conviene (re)lanzar al abrir la bandeja: pendientes y atascados. */
export function resumableIds(rows: readonly InboxRow[], now: Date = new Date()): string[] {
  const staleBefore = now.getTime() - STALE_SECONDS * 1000;
  return rows
    .filter((r) => (r.status === "uploaded" && !isWaiting(r)) || (r.status === "processing" && r.processing_started_at !== null && Date.parse(r.processing_started_at) < staleBefore))
    .map((r) => r.id)
    .slice(0, 20);
}

export interface QuotaView extends OcrAllowance {
  used: number;
}

/** Cupo y consumo del periodo actual (usage_counters: el usuario lee los suyos). */
export async function loadQuota(supabase: SupabaseClient, userId: string): Promise<QuotaView | null> {
  try {
    const allowance = await ocrAllowanceFor(supabase, userId);
    const { data } = await supabase.from("usage_counters").select("value").eq("user_id", userId).eq("period", allowance.period).eq("metric", "ocr_docs").maybeSingle<{ value: number }>();
    return { ...allowance, used: Number(data?.value ?? 0) };
  } catch {
    return null;
  }
}

/** ¿Se puede subir y leer? Función activa con clave y service_role disponible. */
export function documentAiAvailable(): boolean {
  return documentAiConfigured() && Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);
}
