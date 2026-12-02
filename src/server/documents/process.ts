import "server-only";
import { engineCategoryFor } from "@/lib/documents/categories";
import { microUsdToMicroEur } from "@/lib/documents/cost";
import { findDuplicates, type DuplicateCandidate, type DuplicateMatch } from "@/lib/documents/duplicates";
import type { Extraction } from "@/lib/documents/extraction";
import { detectFileKind, inspectPdf, KIND_MIME } from "@/lib/documents/file-type";
import type { DocStatus } from "@/lib/documents/status";
import type { Validation } from "@/lib/documents/validate";
import { madridIso } from "@/lib/madrid-date";
import { normalizeTaxId } from "@/lib/tax-id";
import type { OcrAllowance } from "@/server/billing/document-limits";
import type { DocumentModelClient } from "./client";
import { MAX_FILE_BYTES, MAX_PDF_PAGES, PROCESS_TIMEOUT_MS } from "./config";
import { extractDocument, type AttemptLog } from "./extract";
import type { Prepared } from "./preprocess";

/**
 * Lectura de UN documento, reanudable. Antes de reclamarlo: función activa, consentimientos (privacidad y aviso de la
 * lectura con IA) y cupo (lectura barata). Después: reclamar con testigo (transición atómica a «procesando») →
 * descargar el original y VOLVER A COMPROBARLO (tamaño, tipo por bytes = tipo guardado, PDF) → preprocesar → reservar
 * cupo (atómico) → leer con IA reservando cada llamada en el tope diario → validar → duplicados → clasificar (regla del
 * usuario o categoría leída; nunca deducibilidad) → guardar con el testigo.
 *
 * Cobro del cupo: cuenta cualquier lectura en la que el modelo haya consumido tokens, salga bien o mal. Solo se devuelve
 * si todas las llamadas fueron errores puros del API (sin tokens) o no hubo llamada.
 */

export interface ClaimedDoc {
  id: string;
  path: string;
  mime: string;
  size: number;
  attempts: number;
  lease: string;
}

export interface UsageRow {
  userId: string;
  documentId: string;
  attempt: number;
  log: AttemptLog;
  costMicroEur: number;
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
}

export interface DocumentStore {
  consentsOk(userId: string): Promise<boolean>;
  quotaUsed(userId: string, period: string): Promise<number>;
  /** Anota el motivo en un documento PENDIENTE sin reclamarlo (sin cupo, sin aviso aceptado...). */
  note(docId: string, userId: string, code: string): Promise<void>;
  claim(docId: string, userId: string): Promise<ClaimedDoc | null>;
  requeue(doc: ClaimedDoc, userId: string, reason: string): Promise<void>;
  fail(doc: ClaimedDoc, userId: string, code: string): Promise<void>;
  download(path: string): Promise<Buffer | null>;
  consumeQuota(userId: string, limit: number, period: string): Promise<number>;
  refundQuota(userId: string, period: string): Promise<void>;
  reserveCall(userId: string): Promise<boolean>;
  addCost(userId: string, microUsd: number): Promise<void>;
  logUsage(rows: UsageRow[]): Promise<void>;
  userTaxId(userId: string): Promise<string | null>;
  ruleFor(userId: string, issuerTaxId: string): Promise<string | null>;
  duplicateCandidates(userId: string, docId: string, totalCents: number, date: string): Promise<DuplicateCandidate[]>;
  /** «saved»: guardado; «lost»: otro proceso tiene el documento (testigo distinto); «error»: fallo al guardar. */
  saveResult(doc: ClaimedDoc, userId: string, patch: ResultPatch): Promise<"saved" | "lost" | "error">;
}

export interface ProcessDeps {
  store: DocumentStore;
  client: DocumentModelClient | null;
  prepare(original: Buffer, mime: string): Promise<Prepared>;
  allowance(userId: string): Promise<OcrAllowance>;
  now(): Date;
  usdEur: number;
  timeoutMs?: number;
}

export type ProcessResult = { status: DocStatus | "skipped"; error?: string };

/** El archivo descargado debe ser el que se comprobó al subirlo (tamaño, tipo por bytes, PDF seguro). */
export function verifyStored(original: Buffer, doc: Pick<ClaimedDoc, "mime" | "size">): boolean {
  if (original.byteLength === 0 || original.byteLength > MAX_FILE_BYTES || original.byteLength !== doc.size) return false;
  const kind = detectFileKind(original);
  if (!kind || KIND_MIME[kind] !== doc.mime) return false;
  if (kind !== "pdf") return true;
  const pdf = inspectPdf(original);
  return !pdf.encrypted && !pdf.active && !pdf.uninspectable && pdf.pages !== null && pdf.pages <= MAX_PDF_PAGES;
}

export async function processDocument(deps: ProcessDeps, userId: string, docId: string): Promise<ProcessResult> {
  const { store } = deps;
  // Apagado (falla cerrado): no se reclama nada; el documento sigue pendiente.
  if (!deps.client) return { status: "skipped", error: "disabled" };
  if (!(await store.consentsOk(userId).catch(() => false))) {
    await store.note(docId, userId, "consent_required").catch(() => {});
    return { status: "skipped", error: "consent_required" };
  }
  // Cupo: comprobación barata ANTES de reclamar y descargar nada (la atómica va justo antes de llamar al modelo).
  let allowance: OcrAllowance;
  try {
    allowance = await deps.allowance(userId);
    // Agotada la cuota del plan, aún se puede leer mientras queden lecturas de paquetes (las gasta document_consume_ocr).
    if ((await store.quotaUsed(userId, allowance.period)) >= allowance.limit && !(allowance.credits && allowance.credits > 0)) {
      await store.note(docId, userId, "quota_exceeded").catch(() => {});
      return { status: "skipped", error: "quota_exceeded" };
    }
  } catch {
    return { status: "skipped", error: "model_unavailable" };
  }

  const doc = await store.claim(docId, userId);
  if (!doc) return { status: "skipped" };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), deps.timeoutMs ?? PROCESS_TIMEOUT_MS);
  try {
    return await run(deps, userId, doc, allowance, controller.signal);
  } finally {
    clearTimeout(timer);
  }
}

async function run(deps: ProcessDeps, userId: string, doc: ClaimedDoc, allowance: OcrAllowance, signal: AbortSignal): Promise<ProcessResult> {
  const { store } = deps;
  const original = await store.download(doc.path).catch(() => null);
  if (!original) {
    await store.fail(doc, userId, "file_missing");
    return { status: "error", error: "file_missing" };
  }
  if (!verifyStored(original, doc)) {
    await store.fail(doc, userId, "invalid_file");
    return { status: "error", error: "invalid_file" };
  }
  let prepared: Prepared;
  try {
    prepared = await deps.prepare(original, doc.mime);
  } catch {
    await store.fail(doc, userId, "preprocess_failed");
    return { status: "error", error: "preprocess_failed" };
  }

  let remaining: number;
  try {
    remaining = await store.consumeQuota(userId, allowance.limit, allowance.period);
  } catch {
    await store.requeue(doc, userId, "model_unavailable");
    return { status: "uploaded", error: "model_unavailable" };
  }
  if (remaining < 0) {
    await store.requeue(doc, userId, "quota_exceeded");
    return { status: "uploaded", error: "quota_exceeded" };
  }

  const userTaxId = await store.userTaxId(userId).catch(() => null);
  const out = await extractDocument(deps.client!, prepared.media, { today: madridIso(deps.now()), userTaxId }, signal, () => store.reserveCall(userId).catch(() => false));
  const cost = out.attempts.reduce((s, a) => s + a.costMicroUsd, 0);
  await store.addCost(userId, cost).catch(() => {});
  await store
    .logUsage(out.attempts.map((log, i) => ({ userId, documentId: doc.id, attempt: i + 1, log, costMicroEur: microUsdToMicroEur(log.costMicroUsd, deps.usdEur) })))
    .catch(() => {});
  // Solo se devuelve el cupo si el modelo no llegó a consumir nada (errores puros del API o ninguna llamada).
  const charged = out.attempts.some((a) => a.usage.input_tokens + a.usage.output_tokens + a.usage.cache_read_input_tokens + a.usage.cache_creation_input_tokens > 0);

  if (!out.ok) {
    if (!charged) await store.refundQuota(userId, allowance.period).catch(() => {});
    if (out.reason === "daily_limit" && !charged) {
      await store.requeue(doc, userId, "daily_limit");
      return { status: "uploaded", error: "daily_limit" };
    }
    await store.fail(doc, userId, out.reason);
    return { status: "error", error: out.reason };
  }

  const e = out.extraction;
  const v = out.validation;
  const issuerId = e.issuerTaxId.value ? normalizeTaxId(e.issuerTaxId.value) : null;
  const rule = issuerId && v.direction === "received" ? await store.ruleFor(userId, issuerId).catch(() => null) : null;
  const suggestedCategory = rule ?? engineCategoryFor(e.category);
  const total = e.totalCents.value;
  const date = e.issueDate.value;
  const candidates = total !== null && date ? await store.duplicateCandidates(userId, doc.id, total, date).catch(() => []) : [];
  const duplicates = findDuplicates({ issuerTaxId: issuerId, issuerName: e.issuerName.value, number: e.number.value, date, totalCents: total }, candidates);

  const status: DocStatus = duplicates.length > 0 ? "duplicate" : v.overall === "high" && v.issues.length === 0 && !prepared.quality.blurry ? "validated" : "needs_review";
  const saved = await store
    .saveResult(doc, userId, {
      status,
      extraction: e,
      validation: { overall: v.overall, issueCount: v.issues.length, arithmeticOk: v.arithmeticOk, foreign: v.foreign, direction: v.direction, duplicates, blurry: prepared.quality.blurry },
      quality: prepared.quality,
      model: out.model,
      escalated: out.escalated,
      suggestedCategory,
      categorySource: rule ? "regla" : "ia",
      duplicateOf: duplicates.find((d) => d.kind === "document")?.id ?? null,
    })
    .catch(() => "error" as const);
  if (saved === "lost") return { status: "skipped" };
  if (saved === "error") {
    // La lectura se ha hecho (y se ha cobrado): el documento queda en error para reintentar.
    await store.fail(doc, userId, "save_failed").catch(() => {});
    return { status: "error", error: "save_failed" };
  }
  return { status };
}
