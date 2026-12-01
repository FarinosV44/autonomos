/**
 * Trabajo de lectura de un documento con un almacén y un modelo simulados: cupo reservado antes de llamar y devuelto
 * si la lectura falla (solo cuentan las que terminan bien), sin cupo no se llama al modelo, reclamar es idempotente,
 * un documento ya contado no vuelve a contar, duplicados, reglas del usuario y foto borrosa. Y el cupo por plan.
 */
import { describe, expect, it } from "vitest";
import { ocrAllowance, FREE_TRIAL_DOCS } from "@/server/billing/document-limits";
import type { DocumentModelClient, ExtractionResponse } from "@/server/documents/client";
import type { Prepared } from "@/server/documents/preprocess";
import { processDocument, type ClaimedDoc, type DocumentStore, type ResultPatch } from "@/server/documents/process";
import type { DuplicateCandidate } from "@/lib/documents/duplicates";
import { field, wire } from "./document-fixtures";

const U = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const D = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

function setup(o: { claim?: ClaimedDoc | null; quota?: number; responses?: Array<ExtractionResponse | Error>; candidates?: DuplicateCandidate[]; rule?: string | null; blurry?: boolean } = {}) {
  const log: string[] = [];
  let saved: ResultPatch | null = null;
  const store: DocumentStore = {
    claim: async () => (log.push("claim"), o.claim === undefined ? { id: D, path: U + "/x.jpg", mime: "image/jpeg", attempts: 1, countedAt: null } : o.claim),
    requeue: async (_d, _u, reason) => void log.push("requeue:" + reason),
    fail: async (_d, _u, code) => void log.push("fail:" + code),
    download: async () => Buffer.from("imagen"),
    consumeQuota: async (_u, limit, period) => (log.push("consume:" + limit + ":" + period), o.quota ?? 5),
    refundQuota: async (_u, period) => void log.push("refund:" + period),
    logUsage: async (rows) => void log.push("usage:" + rows.map((r) => r.log.model + "/" + r.log.status).join(",")),
    userTaxId: async () => "12345678Z",
    ruleFor: async () => o.rule ?? null,
    duplicateCandidates: async () => o.candidates ?? [],
    saveResult: async (_d, _u, p) => {
      saved = p;
      log.push("save:" + p.status);
    },
  };
  const responses = [...(o.responses ?? [])];
  let calls = 0;
  const client: DocumentModelClient = {
    async create(req) {
      calls += 1;
      const r = responses.shift();
      if (!r) throw new Error("sin respuesta");
      if (r instanceof Error) throw r;
      return { ...r, model: req.model };
    },
  };
  const prepared: Prepared = { media: { kind: "image", base64: "AAAA" }, quality: { width: 100, height: 100, blurScore: o.blurry ? 10 : 900, blurry: Boolean(o.blurry) } };
  const deps = {
    store,
    client,
    prepare: async () => prepared,
    allowance: async () => ({ limit: 30, period: "2026-12", kind: "month" as const }),
    now: () => new Date("2026-12-01T10:00:00Z"),
    usdEur: 0.9,
  };
  return { deps, log, saved: () => saved as ResultPatch | null, calls: () => calls };
}
const resp = (body: unknown): ExtractionResponse => ({ stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(body) }], usage: { input_tokens: 100, output_tokens: 50 } });
const down = Object.assign(new Error("caído"), { status: 500 });

describe("processDocument", () => {
  it("lectura correcta: reserva cupo antes de llamar, no lo devuelve, guarda «validado» y marca el cupo como contado", async () => {
    const s = setup({ responses: [resp(wire())] });
    expect(await processDocument(s.deps, U, D)).toEqual({ status: "validated" });
    expect(s.log).toEqual(["claim", "consume:30:2026-12", "usage:claude-haiku-5-5/ok", "save:validated"]);
    expect(s.saved()).toMatchObject({ counted: true, suggestedCategory: "material", categorySource: "ia", escalated: false, duplicateOf: null });
  });

  it("el proveedor falla: cupo devuelto, documento en error, sin escalar (los reintentos por fallo interno no consumen)", async () => {
    const s = setup({ responses: [down] });
    expect(await processDocument(s.deps, U, D)).toEqual({ status: "error", error: "model_unavailable" });
    expect(s.log).toEqual(["claim", "consume:30:2026-12", "usage:claude-haiku-5-5/error", "refund:2026-12", "fail:model_unavailable"]);
  });

  it("salida no válida con los dos modelos: cupo devuelto", async () => {
    const s = setup({ responses: [resp({ x: 1 }), resp({ x: 1 })] });
    expect((await processDocument(s.deps, U, D)).error).toBe("invalid_output");
    expect(s.log).toContain("refund:2026-12");
    expect(s.calls()).toBe(2);
  });

  it("sin cupo: no se llama al modelo y el documento vuelve a «pendiente» (el intento no cuenta)", async () => {
    const s = setup({ quota: -1, responses: [resp(wire())] });
    expect(await processDocument(s.deps, U, D)).toEqual({ status: "uploaded", error: "quota_exceeded" });
    expect(s.calls()).toBe(0);
    expect(s.log).toEqual(["claim", "consume:30:2026-12", "requeue:quota_exceeded"]);
  });

  it("ya reclamado por otro proceso (o ya leído): no hace nada", async () => {
    const s = setup({ claim: null, responses: [resp(wire())] });
    expect(await processDocument(s.deps, U, D)).toEqual({ status: "skipped" });
    expect(s.calls()).toBe(0);
    expect(s.log).toEqual(["claim"]);
  });

  it("un documento que ya contó (reanudado tras un corte) no vuelve a consumir cupo", async () => {
    const s = setup({ claim: { id: D, path: "p", mime: "image/jpeg", attempts: 2, countedAt: "2026-12-01T09:00:00Z" }, responses: [resp(wire())] });
    await processDocument(s.deps, U, D);
    expect(s.log.some((l) => l.startsWith("consume"))).toBe(false);
    expect(s.saved()?.counted).toBe(false);
  });

  it("función apagada (sin cliente): no reclama ni lee", async () => {
    const s = setup();
    expect(await processDocument({ ...s.deps, client: null }, U, D)).toEqual({ status: "skipped", error: "disabled" });
    expect(s.log).toEqual([]);
  });

  it("posible duplicado: estado «duplicate» y enlace al documento anterior", async () => {
    const prev: DuplicateCandidate = { id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee", kind: "document", issuerTaxId: "B12345674", issuerName: null, number: "F-2026/0001", date: "2026-11-15", totalCents: 12100 };
    const s = setup({ responses: [resp(wire())], candidates: [prev] });
    expect((await processDocument(s.deps, U, D)).status).toBe("duplicate");
    expect(s.saved()).toMatchObject({ duplicateOf: prev.id, validation: { duplicates: [{ id: prev.id, match: "exact" }] } });
  });

  it("regla del usuario para el proveedor: manda sobre la categoría leída", async () => {
    const s = setup({ responses: [resp(wire({ category: "combustible" }))], rule: "gestoria" });
    await processDocument(s.deps, U, D);
    expect(s.saved()).toMatchObject({ suggestedCategory: "gestoria", categorySource: "regla" });
  });

  it("sin regla, la categoría leída se traduce a la del motor (combustible → vehículo); la IA no decide la deducibilidad", async () => {
    const s = setup({ responses: [resp(wire({ category: "combustible" }))] });
    await processDocument(s.deps, U, D);
    expect(s.saved()?.suggestedCategory).toBe("vehiculo");
    expect(JSON.stringify(s.saved())).not.toMatch(/deductib/);
  });

  it("foto borrosa o datos dudosos: «pendiente de revisión», nunca «validado»", async () => {
    const a = setup({ responses: [resp(wire())], blurry: true });
    expect((await processDocument(a.deps, U, D)).status).toBe("needs_review");
    const b = setup({ responses: [resp(wire({ recipient_tax_id: field("X1234567L") }))] });
    expect((await processDocument(b.deps, U, D)).status).toBe("needs_review");
  });
});

describe("cupo por plan (una sola función, sustituible)", () => {
  const now = new Date("2026-12-15T12:00:00Z");
  it("Gratis: 3 documentos de prueba en total; pago: los del plan por mes natural", () => {
    expect(ocrAllowance("free", now, true)).toEqual({ limit: FREE_TRIAL_DOCS, period: "trial", kind: "trial" });
    expect(FREE_TRIAL_DOCS).toBe(3);
    expect(ocrAllowance("digital", now, true)).toEqual({ limit: 30, period: "2026-12", kind: "month" });
    expect(ocrAllowance("pro", now, true).limit).toBe(150);
  });
  it("con los cobros cerrados: cupo prudente mensual", () => {
    expect(ocrAllowance("profesional", now, false)).toEqual({ limit: 20, period: "2026-12", kind: "month" });
  });
});
