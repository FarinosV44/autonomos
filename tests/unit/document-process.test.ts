/**
 * Trabajo de lectura de un documento con un almacén y un modelo simulados. Antes de reclamar: función activa,
 * consentimientos y cupo (lectura barata). Después: testigo de la reclamación, segunda comprobación del archivo
 * descargado, cupo atómico, tope diario por llamada, cobro de cualquier lectura con tokens (reembolso solo si no hubo
 * consumo), tope de tiempo, guardado con el testigo, duplicados, reglas y foto borrosa. Y el cupo por plan.
 */
import { describe, expect, it } from "vitest";
import { ocrAllowance, ocrLimitMessage } from "@/server/billing/document-limits";
import type { DocumentModelClient, ExtractionResponse } from "@/server/documents/client";
import type { Prepared } from "@/server/documents/preprocess";
import { processDocument, verifyStored, type ClaimedDoc, type DocumentStore, type ResultPatch } from "@/server/documents/process";
import type { DuplicateCandidate } from "@/lib/documents/duplicates";
import { field, wire } from "./document-fixtures";

const U = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const D = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1]);
const claimed = (o: Partial<ClaimedDoc> = {}): ClaimedDoc => ({ id: D, path: U + "/x.jpg", mime: "image/jpeg", size: JPEG.length, attempts: 1, lease: "lease-1", ...o });

interface Opts {
  claim?: ClaimedDoc | null;
  quota?: number;
  used?: number;
  consents?: boolean;
  calls?: number;
  responses?: Array<ExtractionResponse | Error | "hang">;
  candidates?: DuplicateCandidate[];
  rule?: string | null;
  blurry?: boolean;
  file?: Buffer;
  save?: "saved" | "lost" | "error";
}

function setup(o: Opts = {}) {
  const log: string[] = [];
  let saved: ResultPatch | null = null;
  let callsLeft = o.calls ?? 10;
  const store: DocumentStore = {
    consentsOk: async () => o.consents ?? true,
    quotaUsed: async () => (log.push("used"), o.used ?? 0),
    note: async (_d, _u, code) => void log.push("note:" + code),
    claim: async () => (log.push("claim"), o.claim === undefined ? claimed() : o.claim),
    requeue: async (doc, _u, reason) => void log.push("requeue:" + reason + ":" + doc.lease),
    fail: async (doc, _u, code) => void log.push("fail:" + code + ":" + doc.lease),
    download: async () => (log.push("download"), o.file ?? JPEG),
    consumeQuota: async (_u, limit, period) => (log.push("consume:" + limit + ":" + period), o.quota ?? 5),
    refundQuota: async (_u, period) => void log.push("refund:" + period),
    reserveCall: async () => (callsLeft-- > 0),
    addCost: async (_u, micro) => void (micro > 0 && log.push("cost")),
    logUsage: async (rows) => void log.push("usage:" + rows.map((r) => r.log.model + "/" + r.log.status).join(",")),
    userTaxId: async () => "12345678Z",
    ruleFor: async () => o.rule ?? null,
    duplicateCandidates: async () => o.candidates ?? [],
    saveResult: async (doc, _u, p) => {
      saved = p;
      log.push("save:" + p.status + ":" + doc.lease);
      return o.save ?? "saved";
    },
  };
  const responses = [...(o.responses ?? [])];
  let calls = 0;
  const client: DocumentModelClient = {
    async create(req, opts) {
      calls += 1;
      const r = responses.shift();
      if (r === "hang") return new Promise((_ok, ko) => opts?.signal?.addEventListener("abort", () => ko(new Error("abortado"))));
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
    allowance: async () => ({ limit: 30, period: "2026-12", kind: "month" as const, plan: "digital" as const }),
    now: () => new Date("2026-12-01T10:00:00Z"),
    usdEur: 0.9,
    timeoutMs: 200,
  };
  return { deps, log, saved: () => saved as ResultPatch | null, calls: () => calls };
}
const resp = (body: unknown): ExtractionResponse => ({ stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(body) }], usage: { input_tokens: 100, output_tokens: 50 } });
const down = Object.assign(new Error("caído"), { status: 500 });

describe("antes de reclamar (barato: sin descargar ni llamar)", () => {
  it("función apagada: no hace nada", async () => {
    const s = setup();
    expect(await processDocument({ ...s.deps, client: null }, U, D)).toEqual({ status: "skipped", error: "disabled" });
    expect(s.log).toEqual([]);
  });
  it("sin aviso aceptado o sin privacidad: lo anota y no reclama", async () => {
    const s = setup({ consents: false });
    expect(await processDocument(s.deps, U, D)).toEqual({ status: "skipped", error: "consent_required" });
    expect(s.log).toEqual(["note:consent_required"]);
  });
  it("cupo agotado: lo anota y no reclama, no descarga ni llama", async () => {
    const s = setup({ used: 30, responses: [resp(wire())] });
    expect(await processDocument(s.deps, U, D)).toEqual({ status: "skipped", error: "quota_exceeded" });
    expect(s.log).toEqual(["used", "note:quota_exceeded"]);
    expect(s.calls()).toBe(0);
  });
  it("ya reclamado por otro proceso (o ya leído): nada", async () => {
    const s = setup({ claim: null, responses: [resp(wire())] });
    expect(await processDocument(s.deps, U, D)).toEqual({ status: "skipped" });
    expect(s.calls()).toBe(0);
  });
});

describe("después de reclamar", () => {
  it("lectura correcta: cupo reservado y cobrado, coste sumado al día, guardado con el testigo", async () => {
    const s = setup({ responses: [resp(wire())] });
    expect(await processDocument(s.deps, U, D)).toEqual({ status: "validated" });
    expect(s.log).toEqual(["used", "claim", "download", "consume:30:2026-12", "cost", "usage:claude-haiku-5-5/ok", "save:validated:lease-1"]);
    expect(s.saved()).toMatchObject({ suggestedCategory: "material", categorySource: "ia", escalated: false, duplicateOf: null });
  });

  it("el archivo descargado no es el comprobado (otro tipo o tamaño): error sin gastar cupo", async () => {
    const html = Buffer.from("<html><script>alert(1)</script></html>");
    const a = setup({ file: html, claim: claimed({ size: html.length }) });
    expect(await processDocument(a.deps, U, D)).toEqual({ status: "error", error: "invalid_file" });
    expect(a.log.some((l) => l.startsWith("consume"))).toBe(false);
    const b = setup({ claim: claimed({ size: 999 }) });
    expect((await processDocument(b.deps, U, D)).error).toBe("invalid_file");
    const c = setup({ claim: claimed({ mime: "image/png" }) });
    expect((await processDocument(c.deps, U, D)).error).toBe("invalid_file");
  });

  it("error puro del API (sin tokens): cupo devuelto, sin escalar", async () => {
    const s = setup({ responses: [down] });
    expect(await processDocument(s.deps, U, D)).toEqual({ status: "error", error: "model_unavailable" });
    expect(s.log).toContain("refund:2026-12");
    expect(s.log).toContain("fail:model_unavailable:lease-1");
    expect(s.calls()).toBe(1);
  });

  it("salida no válida con los dos modelos (consumieron tokens): el cupo NO se devuelve", async () => {
    const s = setup({ responses: [resp({ x: 1 }), resp({ x: 1 })] });
    expect((await processDocument(s.deps, U, D)).error).toBe("invalid_output");
    expect(s.log.some((l) => l.startsWith("refund"))).toBe(false);
    expect(s.calls()).toBe(2);
  });

  it("sin cupo en la reserva atómica: vuelve a pendiente con el testigo y no se llama", async () => {
    const s = setup({ quota: -1, responses: [resp(wire())] });
    expect(await processDocument(s.deps, U, D)).toEqual({ status: "uploaded", error: "quota_exceeded" });
    expect(s.calls()).toBe(0);
    expect(s.log).toContain("requeue:quota_exceeded:lease-1");
  });

  it("tope diario agotado: sin llamada, cupo devuelto y vuelve a pendiente", async () => {
    const s = setup({ calls: 0, responses: [resp(wire())] });
    expect(await processDocument(s.deps, U, D)).toEqual({ status: "uploaded", error: "daily_limit" });
    expect(s.calls()).toBe(0);
    expect(s.log).toEqual(expect.arrayContaining(["refund:2026-12", "requeue:daily_limit:lease-1"]));
  });

  it("tope diario sin margen para repetir con Opus: se queda la lectura de Haiku, para revisar", async () => {
    const s = setup({ calls: 1, responses: [resp(wire({ total: field("150.00") }))] });
    expect(await processDocument(s.deps, U, D)).toEqual({ status: "needs_review" });
    expect(s.calls()).toBe(1);
  });

  it("tope de tiempo del trabajo: la llamada se corta y el cupo se devuelve (sin tokens)", async () => {
    const s = setup({ responses: ["hang"] });
    expect(await processDocument(s.deps, U, D)).toEqual({ status: "error", error: "model_unavailable" });
    expect(s.log).toContain("refund:2026-12");
  });

  it("otro proceso tiene el documento al guardar (testigo distinto): no pisa nada; fallo al guardar: error sin reembolso", async () => {
    const lost = setup({ responses: [resp(wire())], save: "lost" });
    expect(await processDocument(lost.deps, U, D)).toEqual({ status: "skipped" });
    expect(lost.log.some((l) => l.startsWith("fail"))).toBe(false);
    const broken = setup({ responses: [resp(wire())], save: "error" });
    expect(await processDocument(broken.deps, U, D)).toEqual({ status: "error", error: "save_failed" });
    expect(broken.log.some((l) => l.startsWith("refund"))).toBe(false);
  });

  it("posible duplicado: estado «duplicate» y enlace al documento anterior", async () => {
    const prev: DuplicateCandidate = { id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee", kind: "document", issuerTaxId: "B12345674", issuerName: null, number: "F-2026/0001", date: "2026-11-15", totalCents: 12100 };
    const s = setup({ responses: [resp(wire())], candidates: [prev] });
    expect((await processDocument(s.deps, U, D)).status).toBe("duplicate");
    expect(s.saved()).toMatchObject({ duplicateOf: prev.id, validation: { duplicates: [{ id: prev.id, match: "exact" }] } });
  });

  it("regla del usuario para el proveedor: manda sobre la categoría leída; sin regla, combustible → vehículo", async () => {
    const a = setup({ responses: [resp(wire({ category: "combustible" }))], rule: "gestoria" });
    await processDocument(a.deps, U, D);
    expect(a.saved()).toMatchObject({ suggestedCategory: "gestoria", categorySource: "regla" });
    const b = setup({ responses: [resp(wire({ category: "combustible" }))] });
    await processDocument(b.deps, U, D);
    expect(b.saved()?.suggestedCategory).toBe("vehiculo");
    expect(JSON.stringify(b.saved())).not.toMatch(/deductib/);
  });

  it("foto borrosa o datos dudosos: «pendiente de revisión», nunca «validado»", async () => {
    const a = setup({ responses: [resp(wire())], blurry: true });
    expect((await processDocument(a.deps, U, D)).status).toBe("needs_review");
    const b = setup({ responses: [resp(wire({ recipient_tax_id: field("X1234567L") }))] });
    expect((await processDocument(b.deps, U, D)).status).toBe("needs_review");
  });
});

describe("verifyStored", () => {
  it("tamaño, tipo por bytes igual al guardado y PDF seguro", () => {
    expect(verifyStored(JPEG, { mime: "image/jpeg", size: JPEG.length })).toBe(true);
    expect(verifyStored(JPEG, { mime: "application/pdf", size: JPEG.length })).toBe(false);
    const js = Buffer.from("%PDF-1.4\n1 0 obj << /Type /Page /AA << /O << /S /JavaScript >> >> >> endobj\n", "latin1");
    expect(verifyStored(js, { mime: "application/pdf", size: js.length })).toBe(false);
  });
});

describe("cupo por plan (derechos centralizados: aiDocumentsPerMonth)", () => {
  const now = new Date("2026-12-15T12:00:00Z");
  it("Gratis: el límite del plan es una prueba EN TOTAL; pago: por mes natural; con excepción, el suyo", () => {
    expect(ocrAllowance("free", 3, now, true)).toEqual({ limit: 3, period: "trial", kind: "trial", plan: "free" });
    expect(ocrAllowance("digital", 50, now, true)).toEqual({ limit: 50, period: "2026-12", kind: "month", plan: "digital" });
    expect(ocrAllowance("pro", 400, now, true).limit).toBe(400);
  });
  it("con los cobros cerrados: cupo prudente mensual", () => {
    expect(ocrAllowance("profesional", 250, now, false)).toEqual({ limit: 20, period: "2026-12", kind: "month", plan: "profesional" });
  });
  it("mensajes", () => {
    expect(ocrLimitMessage({ kind: "trial", limit: 3 })).toMatch(/3 documentos de prueba/);
    expect(ocrLimitMessage({ kind: "month", limit: 50 })).toMatch(/50 lecturas/);
  });
});
