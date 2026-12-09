/**
 * POST /api/documentos/subir con dependencias simuladas: sesión y segundo factor, mismo origen (CSRF), límite por minuto
 * ANTES de leer el cuerpo, multipart, función apagada (falla cerrado), privacidad y aviso de la lectura con IA, un archivo
 * por petición, tipo real del archivo, y archivo y alta SOLO con el servidor (service_role) tras comprobarlo: ruta
 * <titular>/<uuid>.<ext> y documento verificado. Duplicado exacto por sha256 y lectura programada tras responder.
 */
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { dayLimitMessage, DOCUMENT_NOTICE_REQUIRED, handleDocumentUpload, MINUTE_LIMIT_STANDARD, PRIVACY_REQUIRED, type UploadDeps } from "@/server/documents/upload";
import { DOCUMENT_AI_UNAVAILABLE, UPLOAD_VOLUME } from "@/server/documents/config";
import { fakeSupabase, type FakeCall } from "./assistant-fakes";

const USER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ORIGIN = "https://asesoriafiscaldigital.es";

interface O {
  session?: boolean;
  blocked?: boolean;
  configured?: boolean;
  existing?: boolean;
  heic?: boolean;
  privacy?: boolean;
  notice?: boolean;
  rateOk?: boolean;
  insertError?: { code?: string; message?: string };
  storageFull?: boolean;
  /** Plan con importación masiva (por defecto sí, como con los cobros cerrados). */
  bulk?: boolean;
  usedToday?: number;
  standardRateOk?: boolean;
  volumeFails?: boolean;
  /** Plan recordado en memoria (knownBulk): false = sin masiva; ausente = sin dato. */
  known?: boolean;
}

function deps(o: O = {}) {
  const uploads: Array<{ path: string; type: string; client: string }> = [];
  const scheduled: string[][] = [];
  const storageOf = (client: string) => ({
    from: (bucket: string) => ({
      upload: async (path: string, _b: unknown, opts: { contentType: string }) => (uploads.push({ path: bucket + ":" + path, type: opts.contentType, client }), { data: { path }, error: null }),
      remove: async () => ({ data: null, error: null }),
    }),
  });
  const session = fakeSupabase((call: FakeCall) => (call.table === "documents" && call.op === "select" ? { data: o.existing ? { id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee" } : null } : { data: null }));
  const service = fakeSupabase((call: FakeCall) =>
    call.table === "documents" && call.op === "insert" ? (o.insertError ? { data: null, error: o.insertError } : { data: { id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd" } }) : { data: null },
  );
  const sessionClient = Object.assign(session.client, { storage: storageOf("session") }) as unknown as SupabaseClient;
  const serviceClient = Object.assign(service.client, { storage: storageOf("service") }) as unknown as SupabaseClient;
  let n = 0;
  let rateCalls = 0;
  const tiers: string[] = [];
  let volumeCalls = 0;
  const d: UploadDeps = {
    sessionClient: async () => (o.session === false ? null : sessionClient),
    mfaState: async () => ({ user: { id: USER } as never, aal: "aal1", amr: [], blocked: Boolean(o.blocked) }),
    configured: () => o.configured !== false,
    serviceClient: () => serviceClient,
    rateLimit: (_u, tier) => (rateCalls++, tiers.push(tier), { ok: tier === "standard" ? o.standardRateOk !== false : o.rateOk !== false, headers: (tier === "standard" ? { "Retry-After": "30" } : {}) as Record<string, string> }),
    knownBulk: () => o.known,
    volume: async () => {
      volumeCalls++;
      if (o.volumeFails) throw new Error("boom");
      return { bulk: o.bulk !== false, usedLast24h: o.usedToday ?? 0 };
    },
    consents: async () => ({ privacy: o.privacy !== false, notice: o.notice !== false }),
    heicSupported: async () => Boolean(o.heic),
    schedule: (_u, ids) => void scheduled.push(ids),
    newId: () => "00000000-0000-4000-8000-00000000000" + n++,
    storage: async () => (o.storageFull ? { ok: false, limit: 50, used: 50, plan: "free", message: "Has llegado al almacenamiento de tu plan Gratis." } : { ok: true }),
  };
  return { d, tiers, volumeCalls: () => volumeCalls, uploads, scheduled, sessionCalls: session.calls, serviceCalls: service.calls, rateCalls: () => rateCalls };
}

async function request(files: Array<{ name: string; bytes: Uint8Array; type?: string }>, headers: Record<string, string> = {}) {
  const form = new FormData();
  for (const f of files) form.append("files", new File([f.bytes as BlobPart], f.name, { type: f.type ?? "application/octet-stream" }));
  const probe = new Request(ORIGIN + "/api/documentos/subir", { method: "POST", body: form });
  const body = new Uint8Array(await probe.arrayBuffer());
  return new Request(ORIGIN + "/api/documentos/subir", {
    method: "POST",
    body,
    headers: { "content-type": probe.headers.get("content-type")!, origin: ORIGIN, host: "asesoriafiscaldigital.es", "sec-fetch-site": "same-origin", ...headers },
  });
}
const png = async () => new Uint8Array(await sharp({ create: { width: 8, height: 8, channels: 3, background: "#fff" } }).png().toBuffer());

describe("POST /api/documentos/subir", () => {
  it("almacenamiento del plan lleno: 413 con el mensaje del plan y sin subir ni dar de alta nada", async () => {
    const t = deps({ storageFull: true });
    const res = await handleDocumentUpload(await request([{ name: "a.png", bytes: await png() }]), t.d);
    expect(res.status).toBe(413);
    expect(((await res.json()) as { error: string }).error).toContain("almacenamiento de tu plan");
    expect(t.uploads).toHaveLength(0);
    expect(t.serviceCalls.some((c) => c.op === "insert")).toBe(false);
    expect(t.scheduled).toHaveLength(0);
  });

  it("sin sesión o sin segundo factor verificado: 401", async () => {
    expect((await handleDocumentUpload(await request([{ name: "a.png", bytes: await png() }]), deps({ session: false }).d)).status).toBe(401);
    expect((await handleDocumentUpload(await request([{ name: "a.png", bytes: await png() }]), deps({ blocked: true }).d)).status).toBe(401);
  });

  it("otro origen (CSRF): 403 sin gastar el límite; sin multipart: 415", async () => {
    const t = deps();
    const cross = await request([{ name: "a.png", bytes: await png() }], { origin: "https://evil.example", "sec-fetch-site": "cross-site" });
    expect((await handleDocumentUpload(cross, t.d)).status).toBe(403);
    expect(t.rateCalls()).toBe(0);
    const json = new Request(ORIGIN + "/api/documentos/subir", { method: "POST", body: "{}", headers: { "content-type": "application/json", origin: ORIGIN, host: "asesoriafiscaldigital.es" } });
    expect((await handleDocumentUpload(json, deps().d)).status).toBe(415);
  });

  it("límite por minuto justo tras la sesión y el origen: 429 sin leer ni guardar nada", async () => {
    const t = deps({ rateOk: false });
    expect((await handleDocumentUpload(await request([{ name: "a.png", bytes: await png() }]), t.d)).status).toBe(429);
    expect(t.uploads).toEqual([]);
    expect(t.sessionCalls).toEqual([]);
  });

  it("función apagada o sin clave: 503 con mensaje claro (falla cerrado) y no se guarda nada", async () => {
    const t = deps({ configured: false });
    const res = await handleDocumentUpload(await request([{ name: "a.png", bytes: await png() }]), t.d);
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: DOCUMENT_AI_UNAVAILABLE });
    expect(t.uploads).toEqual([]);
  });

  it("sin privacidad aceptada o sin el aviso de la lectura con IA: 403 y nada guardado", async () => {
    const a = await handleDocumentUpload(await request([{ name: "a.png", bytes: await png() }]), deps({ privacy: false }).d);
    expect([a.status, (await a.json()).error]).toEqual([403, PRIVACY_REQUIRED]);
    const t = deps({ notice: false });
    const b = await handleDocumentUpload(await request([{ name: "a.png", bytes: await png() }]), t.d);
    expect([b.status, (await b.json()).error]).toEqual([403, DOCUMENT_NOTICE_REQUIRED]);
    expect(t.uploads).toEqual([]);
  });

  it("el SERVIDOR guarda el archivo (ruta propia con uuid) y da de alta el documento verificado; programa la lectura", async () => {
    const t = deps();
    const res = await handleDocumentUpload(await request([{ name: "../../ticket.png", bytes: await png(), type: "application/pdf" }]), t.d);
    expect(res.status).toBe(201);
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(t.uploads).toEqual([{ path: "documents:" + USER + "/00000000-0000-4000-8000-000000000000.png", type: "image/png", client: "service" }]);
    const insert = t.serviceCalls.find((c) => c.table === "documents" && c.op === "insert");
    expect(insert?.payload).toMatchObject({ owner_id: USER, storage_path: USER + "/00000000-0000-4000-8000-000000000000.png", original_name: "ticket.png", mime_type: "image/png", pages: null, verified_at: expect.any(String) });
    expect((insert?.payload as { sha256: string }).sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(t.sessionCalls.some((c) => c.op === "insert")).toBe(false);
    expect(t.scheduled).toEqual([["dddddddd-dddd-4ddd-8ddd-dddddddddddd"]]);
    expect(await res.json()).toEqual({ results: [{ name: "ticket.png", ok: true, id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd", status: "uploaded" }] });
  });

  it("almacenamiento del plan agotado (disparador de la base de datos): mensaje del plan y el archivo se retira", async () => {
    const t = deps({ insertError: { code: "54000", message: "plan_limit:storage" } });
    const res = await handleDocumentUpload(await request([{ name: "a.png", bytes: await png() }]), t.d);
    expect(res.status).toBe(422);
    expect(((await res.json()) as { results: Array<{ error: string }> }).results[0].error).toMatch(/almacenamiento/);
    expect(t.scheduled).toEqual([]);
  });

  it("mismo archivo ya subido (sha256): no se guarda otra vez, se enlaza el existente", async () => {
    const t = deps({ existing: true });
    const res = await handleDocumentUpload(await request([{ name: "a.png", bytes: await png() }]), t.d);
    expect(await res.json()).toEqual({ results: [{ name: "a.png", ok: true, id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee", status: "duplicate" }] });
    expect(t.uploads).toEqual([]);
    expect(t.scheduled).toEqual([]);
  });

  it("formatos no admitidos (HTML con extensión .jpg) y HEIC sin soporte: 422 con el motivo", async () => {
    const t = deps();
    const html = await handleDocumentUpload(await request([{ name: "factura.jpg", bytes: new Uint8Array(Buffer.from("<html><script>alert(1)</script></html>")), type: "image/jpeg" }]), t.d);
    expect(html.status).toBe(422);
    expect(((await html.json()) as { results: Array<{ error: string }> }).results[0].error).toMatch(/Formato no admitido/);
    const heic = new Uint8Array(64);
    heic.set([0, 0, 0, 0x18]);
    heic.set(Buffer.from("ftypheic", "latin1"), 4);
    const h = await handleDocumentUpload(await request([{ name: "IMG_0001.HEIC", bytes: heic, type: "image/heic" }]), t.d);
    expect(((await h.json()) as { results: Array<{ error: string }> }).results[0].error).toMatch(/HEIC/);
    expect(t.uploads).toEqual([]);
  });

  it("un archivo por petición: con dos, 400", async () => {
    const one = { name: "a.png", bytes: await png() };
    expect((await handleDocumentUpload(await request([one, one]), deps().d)).status).toBe(400);
  });

  describe("importación masiva: el servidor decide el volumen por el plan, no por el cliente", () => {
    it("plan con masiva (Pro, o cobros cerrados): solo el tope general por minuto; sube con normalidad", async () => {
      const t = deps({ bulk: true, standardRateOk: false });
      const res = await handleDocumentUpload(await request([{ name: "a.png", bytes: await png() }]), t.d);
      expect(res.status).toBe(201);
      expect(t.tiers).toEqual(["any"]);
    });

    it("plan SIN masiva: se aplica además el tope estándar por minuto (429 con el motivo y el plan que lo amplía), sin guardar nada", async () => {
      const t = deps({ bulk: false, standardRateOk: false });
      const res = await handleDocumentUpload(await request([{ name: "a.png", bytes: await png() }]), t.d);
      expect(res.status).toBe(429);
      expect(res.headers.get("retry-after")).toBe("30");
      expect(await res.json()).toEqual({ error: MINUTE_LIMIT_STANDARD, code: "rate_minute" });
      expect(MINUTE_LIMIT_STANDARD).toContain("plan Pro");
      expect(t.tiers).toEqual(["any", "standard"]);
      expect(t.uploads).toEqual([]);
      expect(t.scheduled).toEqual([]);
    });

    it("tope diario: con el plan estándar a 30 en 24 h responde 429 «rate_day»; con masiva el tope es 500", async () => {
      const std = deps({ bulk: false, usedToday: UPLOAD_VOLUME.standard.perDay });
      const a = await handleDocumentUpload(await request([{ name: "a.png", bytes: await png() }]), std.d);
      expect(a.status).toBe(429);
      expect(await a.json()).toEqual({ error: dayLimitMessage(false), code: "rate_day" });
      expect(std.uploads).toEqual([]);
      // Una subida menos que el tope sí pasa.
      const ok = deps({ bulk: false, usedToday: UPLOAD_VOLUME.standard.perDay - 1 });
      expect((await handleDocumentUpload(await request([{ name: "a.png", bytes: await png() }]), ok.d)).status).toBe(201);
      // Con la misma cuenta de hoy, masiva sigue admitiendo subidas hasta su tope.
      const bulkOk = deps({ bulk: true, usedToday: UPLOAD_VOLUME.standard.perDay });
      expect((await handleDocumentUpload(await request([{ name: "a.png", bytes: await png() }]), bulkOk.d)).status).toBe(201);
      const bulkFull = deps({ bulk: true, usedToday: UPLOAD_VOLUME.bulk.perDay });
      const b = await handleDocumentUpload(await request([{ name: "a.png", bytes: await png() }]), bulkFull.d);
      expect([b.status, ((await b.json()) as { code: string }).code]).toEqual([429, "rate_day"]);
    });

    it("un duplicado exacto no se topa con el tope diario (no crea fila): se enlaza el existente", async () => {
      const t = deps({ bulk: false, usedToday: UPLOAD_VOLUME.standard.perDay, existing: true });
      const res = await handleDocumentUpload(await request([{ name: "a.png", bytes: await png() }]), t.d);
      expect(res.status).toBe(201);
      expect(((await res.json()) as { results: Array<{ status: string }> }).results[0].status).toBe("duplicate");
      expect(t.uploads).toEqual([]);
    });

    it("plan ya conocido SIN masiva (memoria): el tope estándar por minuto se aplica ANTES de las consultas de plan y recuento", async () => {
      const t = deps({ known: false, standardRateOk: false });
      const res = await handleDocumentUpload(await request([{ name: "a.png", bytes: await png() }]), t.d);
      expect(res.status).toBe(429);
      expect(await res.json()).toEqual({ error: MINUTE_LIMIT_STANDARD, code: "rate_minute" });
      expect(t.volumeCalls()).toBe(0);
      expect(t.sessionCalls).toEqual([]);
      expect(t.tiers).toEqual(["any", "standard"]);
    });

    it("plan conocido sin masiva y dentro del tope: el limitador estándar cuenta UNA vez por petición (no se repite tras la consulta)", async () => {
      const t = deps({ known: false, bulk: false });
      expect((await handleDocumentUpload(await request([{ name: "a.png", bytes: await png() }]), t.d)).status).toBe(201);
      expect(t.tiers).toEqual(["any", "standard"]);
      expect(t.volumeCalls()).toBe(1);
    });

    it("plan conocido CON masiva (o sin dato): no se aplica el estándar", async () => {
      for (const known of [true, undefined]) {
        const t = deps({ known, bulk: true, standardRateOk: false });
        expect((await handleDocumentUpload(await request([{ name: "a.png", bytes: await png() }]), t.d)).status).toBe(201);
        expect(t.tiers).toEqual(["any"]);
      }
    });

    it("los topes del plan masivo son mayores que los del estándar, y el estándar ya no admite lotes de 50 por minuto", () => {
      expect(UPLOAD_VOLUME.bulk.perMinute).toBeGreaterThan(UPLOAD_VOLUME.standard.perMinute);
      expect(UPLOAD_VOLUME.bulk.perDay).toBeGreaterThan(UPLOAD_VOLUME.standard.perDay);
      expect(UPLOAD_VOLUME.standard.perMinute).toBeLessThan(50);
      expect(UPLOAD_VOLUME.bulk.perMinute).toBeGreaterThanOrEqual(50);
      expect(UPLOAD_VOLUME.bulk.perDay).toBeGreaterThanOrEqual(50);
    });

    it("si no se puede comprobar el plan o el recuento, falla cerrado: 503 con Retry-After y nada guardado", async () => {
      const t = deps({ volumeFails: true });
      const res = await handleDocumentUpload(await request([{ name: "a.png", bytes: await png() }]), t.d);
      expect(res.status).toBe(503);
      expect(res.headers.get("retry-after")).toBe("5");
      expect(t.uploads).toEqual([]);
    });

    it("el cliente no puede pedir más volumen: una cabecera «masiva» no cambia nada", async () => {
      const t = deps({ bulk: false, standardRateOk: false });
      const res = await handleDocumentUpload(await request([{ name: "a.png", bytes: await png() }], { "x-upload-batch": "50", "x-bulk": "1" }), t.d);
      expect(res.status).toBe(429);
    });

    it("las comprobaciones de siempre siguen en cada archivo de una tanda (tipo real, aviso de la IA, un archivo por petición)", async () => {
      const t = deps({ bulk: true });
      const bad = await handleDocumentUpload(await request([{ name: "x.jpg", bytes: new Uint8Array(Buffer.from("<html>")), type: "image/jpeg" }]), t.d);
      expect(bad.status).toBe(422);
      expect((await handleDocumentUpload(await request([{ name: "a.png", bytes: await png() }]), deps({ bulk: true, notice: false }).d)).status).toBe(403);
      const one = { name: "a.png", bytes: await png() };
      expect((await handleDocumentUpload(await request([one, one]), deps({ bulk: true }).d)).status).toBe(400);
    });
  });
});
