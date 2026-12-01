import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { DuplicateCandidate } from "@/lib/documents/duplicates";
import { normalizeTaxId } from "@/lib/tax-id";
import { MAX_ATTEMPTS, STALE_SECONDS } from "./config";
import type { ClaimedDoc, DocumentStore, ResultPatch, UsageRow } from "./process";

/**
 * Acceso a datos de la lectura con service_role. SOLO se usa después de comprobar la sesión, y siempre con el titular
 * de la sesión (nunca con un id de usuario que llegue en la petición): todas las consultas filtran por owner_id.
 */

function addDays(iso: string, days: number): string {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function supabaseDocumentStore(service: SupabaseClient): DocumentStore {
  return {
    async claim(docId, userId): Promise<ClaimedDoc | null> {
      const { data, error } = await service.rpc("document_claim", { p_doc: docId, p_owner: userId, p_stale_seconds: STALE_SECONDS, p_max_attempts: MAX_ATTEMPTS });
      if (error) throw new Error("claim_failed");
      const row = (Array.isArray(data) ? data[0] : null) as { doc_id: string; doc_path: string; doc_mime: string; doc_attempts: number; doc_counted_at: string | null } | null;
      if (!row) {
        // Sin reclamar: si está pendiente pero ha agotado los intentos, se marca como error para que no quede colgado.
        await service
          .from("documents")
          .update({ status: "error", last_error: "too_many_attempts" })
          .eq("id", docId)
          .eq("owner_id", userId)
          .eq("status", "uploaded")
          .gte("attempts", MAX_ATTEMPTS);
        return null;
      }
      return { id: row.doc_id, path: row.doc_path, mime: row.doc_mime, attempts: Number(row.doc_attempts), countedAt: row.doc_counted_at };
    },
    async requeue(docId, userId, reason) {
      await service.rpc("document_requeue", { p_doc: docId, p_owner: userId, p_reason: reason });
    },
    async fail(docId, userId, code) {
      await service.from("documents").update({ status: "error", last_error: code, processing_started_at: null }).eq("id", docId).eq("owner_id", userId).eq("status", "processing");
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
      const [docs, invoices] = await Promise.all([
        service
          .from("documents")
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
        ...((docs.data ?? []) as DocRow[]).map((d) => ({ id: d.id, kind: "document" as const, issuerTaxId: d.issuer_tax_id, issuerName: d.issuer_name, number: d.doc_number, date: d.doc_date, totalCents: d.doc_total_cents === null ? null : Number(d.doc_total_cents) })),
        ...((invoices.data ?? []) as InvRow[]).map((i) => ({ id: i.id, kind: "invoice" as const, issuerTaxId: i.counterparty_tax_id, issuerName: i.counterparty_name, number: i.number, date: i.issue_date, totalCents: Number(i.total_cents) })),
      ];
    },
    async saveResult(docId, userId, p: ResultPatch) {
      const e = p.extraction;
      await service
        .from("documents")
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
          ...(p.counted ? { quota_counted_at: new Date().toISOString() } : {}),
        })
        .eq("id", docId)
        .eq("owner_id", userId)
        .eq("status", "processing");
    },
  };
}
