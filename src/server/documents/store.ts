import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { DuplicateCandidate } from "@/lib/documents/duplicates";
import { normalizeTaxId } from "@/lib/tax-id";
import { DAILY_CALLS, DAILY_COST_MICRO_USD, MAX_ATTEMPTS, STALE_SECONDS } from "./config";
import type { ClaimedDoc, DocumentStore, ResultPatch, UsageRow } from "./process";

/**
 * Acceso a datos de la lectura con service_role. SOLO se usa después de comprobar la sesión, y siempre con el titular
 * de la sesión (nunca con un id de usuario que llegue en la petición): todas las consultas filtran por owner_id, y las
 * escrituras sobre un documento reclamado exigen además su testigo (lease_token).
 */

function addDays(iso: string, days: number): string {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Consentimientos que exige la lectura: política de privacidad y aviso de la lectura con IA, ambos en servidor. */
export async function documentConsents(db: SupabaseClient, userId: string): Promise<{ privacy: boolean; notice: boolean }> {
  const { data, error } = await db
    .from("profiles")
    .select("privacy_accepted_at,document_ai_notice_accepted_at")
    .eq("id", userId)
    .maybeSingle<{ privacy_accepted_at: string | null; document_ai_notice_accepted_at: string | null }>();
  if (error || !data) return { privacy: false, notice: false };
  return { privacy: Boolean(data.privacy_accepted_at), notice: Boolean(data.document_ai_notice_accepted_at) };
}

export function supabaseDocumentStore(service: SupabaseClient): DocumentStore {
  const docs = () => service.from("documents");
  return {
    async consentsOk(userId) {
      const c = await documentConsents(service, userId);
      return c.privacy && c.notice;
    },
    async quotaUsed(userId, period) {
      const { data, error } = await service.from("usage_counters").select("value").eq("user_id", userId).eq("period", period).eq("metric", "ocr_docs").maybeSingle<{ value: number }>();
      if (error) throw new Error("quota_read_failed");
      return Number(data?.value ?? 0);
    },
    async note(docId, userId, code) {
      await docs().update({ last_error: code }).eq("id", docId).eq("owner_id", userId).eq("status", "uploaded");
    },
    async claim(docId, userId): Promise<ClaimedDoc | null> {
      const { data, error } = await service.rpc("document_claim", { p_doc: docId, p_owner: userId, p_stale_seconds: STALE_SECONDS, p_max_attempts: MAX_ATTEMPTS });
      if (error) throw new Error("claim_failed");
      const row = (Array.isArray(data) ? data[0] : null) as { doc_id: string; doc_path: string; doc_mime: string; doc_size: number; doc_attempts: number; doc_lease: string } | null;
      if (!row) {
        // Sin reclamar: si está pendiente pero ha agotado sus intentos (de por vida), queda en error para no colgar.
        await docs().update({ status: "error", last_error: "too_many_attempts" }).eq("id", docId).eq("owner_id", userId).eq("status", "uploaded").gte("attempts", MAX_ATTEMPTS);
        return null;
      }
      return { id: row.doc_id, path: row.doc_path, mime: row.doc_mime, size: Number(row.doc_size), attempts: Number(row.doc_attempts), lease: row.doc_lease };
    },
    async requeue(doc, userId, reason) {
      await service.rpc("document_requeue", { p_doc: doc.id, p_owner: userId, p_lease: doc.lease, p_reason: reason });
    },
    async fail(doc, userId, code) {
      await docs()
        .update({ status: "error", last_error: code, processing_started_at: null, lease_token: null })
        .eq("id", doc.id)
        .eq("owner_id", userId)
        .eq("status", "processing")
        .eq("lease_token", doc.lease);
    },
    async download(path) {
      const { data, error } = await service.storage.from("documents").download(path);
      if (error || !data) return null;
      return Buffer.from(await data.arrayBuffer());
    },
    async consumeQuota(userId, limit, period) {
      const { data, error } = await service.rpc("document_consume_ocr", { p_user: userId, p_limit: limit, p_period: period });
      if (error || typeof data !== "number") throw new Error("quota_failed");
      return data;
    },
    async refundQuota(userId, period) {
      await service.rpc("document_refund_ocr", { p_user: userId, p_period: period });
    },
    async reserveCall(userId) {
      const { data, error } = await service.rpc("document_reserve_call", { p_user: userId, p_max_calls: DAILY_CALLS, p_max_cost_micro_usd: DAILY_COST_MICRO_USD });
      return !error && data === true;
    },
    async addCost(userId, microUsd) {
      if (microUsd > 0) await service.rpc("document_add_cost", { p_user: userId, p_micro_usd: Math.round(microUsd) });
    },
    async logUsage(rows: UsageRow[]) {
      if (rows.length === 0) return;
      await service.from("document_usage").insert(
        rows.map((r) => ({
          user_id: r.userId,
          document_id: r.documentId,
          model: r.log.model.slice(0, 80),
          effort: r.log.effort,
          attempt: Math.min(5, r.attempt),
          status: r.log.status,
          escalation_reason: r.log.escalationReason ? r.log.escalationReason.slice(0, 40) : null,
          http_status: r.log.httpStatus && r.log.httpStatus >= 100 && r.log.httpStatus <= 599 ? r.log.httpStatus : null,
          ...r.log.usage,
          cost_micro_usd: r.log.costMicroUsd,
          cost_micro_eur: r.costMicroEur,
        })),
      );
    },
    async userTaxId(userId) {
      const { data } = await service.from("profiles").select("tax_id").eq("id", userId).maybeSingle<{ tax_id: string | null }>();
      return data?.tax_id ?? null;
    },
    async ruleFor(userId, issuerTaxId) {
      const { data } = await service.from("document_rules").select("category").eq("owner_id", userId).eq("issuer_tax_id", issuerTaxId).maybeSingle<{ category: string }>();
      return data?.category ?? null;
    },
    async duplicateCandidates(userId, docId, totalCents, date): Promise<DuplicateCandidate[]> {
      const from = addDays(date, -3);
      const to = addDays(date, 3);
      const [d, i] = await Promise.all([
        docs()
          .select("id,issuer_tax_id,issuer_name,doc_number,doc_date,doc_total_cents")
          .eq("owner_id", userId)
          .eq("doc_total_cents", totalCents)
          .neq("id", docId)
          .not("status", "in", "(archived,error)")
          .gte("doc_date", from)
          .lte("doc_date", to)
          .limit(50),
        service
          .from("invoices")
          .select("id,counterparty_tax_id,counterparty_name,number,issue_date,total_cents")
          .eq("owner_id", userId)
          .eq("total_cents", totalCents)
          .neq("status", "void")
          .gte("issue_date", from)
          .lte("issue_date", to)
          .limit(50),
      ]);
      type DocRow = { id: string; issuer_tax_id: string | null; issuer_name: string | null; doc_number: string | null; doc_date: string | null; doc_total_cents: number | null };
      type InvRow = { id: string; counterparty_tax_id: string | null; counterparty_name: string | null; number: string | null; issue_date: string; total_cents: number };
      return [
        ...((d.data ?? []) as DocRow[]).map((x) => ({ id: x.id, kind: "document" as const, issuerTaxId: x.issuer_tax_id, issuerName: x.issuer_name, number: x.doc_number, date: x.doc_date, totalCents: x.doc_total_cents === null ? null : Number(x.doc_total_cents) })),
        ...((i.data ?? []) as InvRow[]).map((x) => ({ id: x.id, kind: "invoice" as const, issuerTaxId: x.counterparty_tax_id, issuerName: x.counterparty_name, number: x.number, date: x.issue_date, totalCents: Number(x.total_cents) })),
      ];
    },
    async saveResult(doc, userId, p: ResultPatch) {
      const e = p.extraction;
      const { data, error } = await docs()
        .update({
          status: p.status,
          extraction: e,
          extraction_model: p.model.slice(0, 80),
          validation: p.validation,
          quality: p.quality,
          doc_kind: e.documentType,
          issuer_name: e.issuerName.value,
          issuer_tax_id: e.issuerTaxId.value ? normalizeTaxId(e.issuerTaxId.value).slice(0, 20) : null,
          doc_number: e.number.value,
          doc_date: e.issueDate.value,
          doc_total_cents: e.totalCents.value,
          currency: e.currency.value,
          confidence: p.validation.overall,
          escalated: p.escalated,
          suggested_category: p.suggestedCategory,
          category_source: p.categorySource,
          duplicate_of: p.duplicateOf,
          processed_at: new Date().toISOString(),
          processing_started_at: null,
          last_error: null,
          lease_token: null,
          quota_counted_at: new Date().toISOString(),
        })
        .eq("id", doc.id)
        .eq("owner_id", userId)
        .eq("status", "processing")
        .eq("lease_token", doc.lease)
        .select("id");
      if (error) return "error";
      return data && data.length > 0 ? "saved" : "lost";
    },
  };
}
