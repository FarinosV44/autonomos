import "server-only";
import { engineCategoryFor } from "@/lib/documents/categories";
import { findDuplicates, type DuplicateCandidate, type DuplicateMatch } from "@/lib/documents/duplicates";
import type { Extraction } from "@/lib/documents/extraction";
import type { DocStatus } from "@/lib/documents/status";
import type { Validation } from "@/lib/documents/validate";
import { microUsdToMicroEur } from "@/lib/documents/cost";
import { madridIso } from "@/lib/madrid-date";
import { normalizeTaxId } from "@/lib/tax-id";
import type { OcrAllowance } from "@/server/billing/document-limits";
import type { DocumentModelClient } from "./client";
import { extractDocument, type AttemptLog } from "./extract";
import type { Prepared } from "./preprocess";

/**
 * Lectura de UN documento, de principio a fin y reanudable: reclamar (transición atómica a «procesando») → descargar
 * el original → preprocesar → reservar cupo (solo si aún no ha contado) → leer con IA (Haiku y, si hace falta, Opus)
 * → validar → buscar duplicados → clasificar (regla del usuario o categoría leída, nunca deducibilidad) → guardar.
 * Si la lectura falla por un error interno o del proveedor, el cupo se devuelve: solo cuentan las lecturas que terminan
 * bien. Todas las dependencias se inyectan para probar el flujo sin red ni base de datos.
 */

export interface ClaimedDoc {
  id: string;
  path: string;
  mime: string;
  attempts: number;
  countedAt: string | null;
}

export interface UsageRow {
  userId: string;
  documentId: string;
  attempt: number;
  log: AttemptLog;
  costMicroEur: number;
}

export interface ResultPatch {
  status: DocStatus;
  extraction: Extraction;
  validation: StoredValidation;
  quality: Prepared["quality"];
  model: string;
  escalated: boolean;
  suggestedCategory: string;
  categorySource: "ia" | "regla";
  duplicateOf: string | null;
  counted: boolean;
}

/** Resumen guardado en `documents.validation` (la validación completa se recalcula al revisar). */
export interface StoredValidation {
  overall: Validation["overall"];
  issueCount: number;
  arithmeticOk: boolean | null;
  foreign: boolean;
  direction: Validation["direction"];
  duplicates: DuplicateMatch[];
  blurry: boolean;
}

export interface DocumentStore {
  claim(docId: string, userId: string): Promise<ClaimedDoc | null>;
  requeue(docId: string, userId: string, reason: string): Promise<void>;
  fail(docId: string, userId: string, code: string): Promise<void>;
  download(path: string): Promise<Buffer | null>;
  consumeQuota(userId: string, limit: number, period: string): Promise<number>;
  refundQuota(userId: string, period: string): Promise<void>;
  logUsage(rows: UsageRow[]): Promise<void>;
  userTaxId(userId: string): Promise<string | null>;
  ruleFor(userId: string, issuerTaxId: string): Promise<string | null>;
  duplicateCandidates(userId: string, docId: string, totalCents: number, date: string): Promise<DuplicateCandidate[]>;
  saveResult(docId: string, userId: string, patch: ResultPatch): Promise<void>;
}

export interface ProcessDeps {
  store: DocumentStore;
  client: DocumentModelClient | null;
  prepare(original: Buffer, mime: string): Promise<Prepared>;
  allowance(userId: string): Promise<OcrAllowance>;
  now(): Date;
  usdEur: number;
}

export type ProcessResult = { status: DocStatus | "skipped"; error?: string };

export async function processDocument(deps: ProcessDeps, userId: string, docId: string): Promise<ProcessResult> {
  const { store } = deps;
  // Apagado (falla cerrado): no se reclama nada; el documento sigue pendiente.
  if (!deps.client) return { status: "skipped", error: "disabled" };
  const doc = await store.claim(docId, userId);
  if (!doc) return { status: "skipped" };

  const original = await store.download(doc.path).catch(() => null);
  if (!original) {
    await store.fail(doc.id, userId, "file_missing");
    return { status: "error", error: "file_missing" };
  }
  let prepared: Prepared;
  try {
    prepared = await deps.prepare(original, doc.mime);
  } catch {
    const code = "preprocess_failed";
    await store.fail(doc.id, userId, code);
    return { status: "error", error: code };
  }

  // Cupo: se reserva ANTES de llamar al modelo (atómico) y se devuelve si la lectura no termina bien.
  let reserved: OcrAllowance | null = null;
  if (!doc.countedAt) {
    let remaining: number;
    let allowance: OcrAllowance;
    try {
      allowance = await deps.allowance(userId);
      remaining = await store.consumeQuota(userId, allowance.limit, allowance.period);
    } catch {
      await store.requeue(doc.id, userId, "model_unavailable");
      return { status: "uploaded", error: "model_unavailable" };
    }
    if (remaining < 0) {
      await store.requeue(doc.id, userId, "quota_exceeded");
      return { status: "uploaded", error: "quota_exceeded" };
    }
    reserved = allowance;
  }

  const now = deps.now();
  const userTaxId = await store.userTaxId(userId).catch(() => null);
  const out = await extractDocument(deps.client, prepared.media, { today: madridIso(now), userTaxId });
  await store
    .logUsage(out.attempts.map((log, i) => ({ userId, documentId: doc.id, attempt: i + 1, log, costMicroEur: microUsdToMicroEur(log.costMicroUsd, deps.usdEur) })))
    .catch(() => {});

  if (!out.ok) {
    if (reserved) await store.refundQuota(userId, reserved.period).catch(() => {});
    await store.fail(doc.id, userId, out.reason);
    return { status: "error", error: out.reason };
  }

  const e = out.extraction;
  const v = out.validation;
  // Clasificación: regla del usuario para este proveedor o, si no hay, la categoría leída (traducida a la del motor).
  const issuerId = e.issuerTaxId.value ? normalizeTaxId(e.issuerTaxId.value) : null;
  const rule = issuerId && v.direction === "received" ? await store.ruleFor(userId, issuerId).catch(() => null) : null;
  const suggestedCategory = rule ?? engineCategoryFor(e.category);

  const total = e.totalCents.value;
  const date = e.issueDate.value;
  const candidates = total !== null && date ? await store.duplicateCandidates(userId, doc.id, total, date).catch(() => []) : [];
  const duplicates = findDuplicates({ issuerTaxId: issuerId, issuerName: e.issuerName.value, number: e.number.value, date, totalCents: total }, candidates);

  const status: DocStatus = duplicates.length > 0 ? "duplicate" : v.overall === "high" && v.issues.length === 0 && !prepared.quality.blurry ? "validated" : "needs_review";
  await store.saveResult(doc.id, userId, {
    status,
    extraction: e,
    validation: { overall: v.overall, issueCount: v.issues.length, arithmeticOk: v.arithmeticOk, foreign: v.foreign, direction: v.direction, duplicates, blurry: prepared.quality.blurry },
    quality: prepared.quality,
    model: out.model,
    escalated: out.escalated,
    suggestedCategory,
    categorySource: rule ? "regla" : "ia",
    duplicateOf: duplicates.find((d) => d.kind === "document")?.id ?? null,
    counted: reserved !== null,
  });
  return { status };
}
