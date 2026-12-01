/**
 * POST /api/documentos/subir con dependencias simuladas: sesión y segundo factor, mismo origen (CSRF), multipart,
 * función apagada (falla cerrado), tipo real del archivo, ruta en la carpeta del titular construida en el servidor,
 * alta con el cliente de sesión, duplicado exacto por sha256 y lectura programada tras responder.
 */
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { handleDocumentUpload, type UploadDeps } from "@/server/documents/upload";
import { DOCUMENT_AI_UNAVAILABLE } from "@/server/documents/config";
import { fakeSupabase, type FakeCall } from "./assistant-fakes";

const USER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ORIGIN = "https://asesoriafiscaldigital.es";

function deps(o: { session?: boolean; blocked?: boolean; configured?: boolean; existing?: boolean; heic?: boolean } = {}) {
  const uploads: Array<{ path: string; type: string }> = [];
  const scheduled: string[][] = [];
  const session = fakeSupabase((call: FakeCall) => {
    if (call.table === "documents" && call.op === "select") return { data: o.existing ? { id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee" } : null };
    if (call.table === "documents" && call.op === "insert") return { data: { id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd" } };
    return { data: null };
  });
  const storage = {
    from: (bucket: string) => ({
      upload: async (path: string, _b: unknown, opts: { contentType: string }) => (uploads.push({ path: bucket + ":" + path, type: opts.contentType }), { data: { path }, error: null }),
      remove: async () => ({ data: null, error: null }),
    }),
  };
  const sessionClient = Object.assign(session.client, { storage }) as unknown as SupabaseClient;
  const service = fakeSupabase(() => ({ data: null }));
  let n = 0;
  const d: UploadDeps = {
    sessionClient: async () => (o.session === false ? null : sessionClient),
    mfaState: async () => ({ user: { id: USER } as never, aal: "aal1", amr: [], blocked: Boolean(o.blocked) }),
    configured: () => o.configured !== false,
    serviceClient: () => service.client,
    rateLimit: () => ({ ok: true, headers: {} }),
    heicSupported: async () => Boolean(o.heic),
    schedule: (_u, ids) => void scheduled.push(ids),
    newId: () => "00000000-0000-4000-8000-00000000000" + n++,
  };
  return { d, uploads, scheduled, calls: session.calls, serviceCalls: service.calls };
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
  it("sin sesión o sin segundo factor verificado: 401", async () => {
    expect((await handleDocumentUpload(await request([{ name: "a.png", bytes: await png() }]), deps({ session: false }).d)).status).toBe(401);
    expect((await handleDocumentUpload(await request([{ name: "a.png", bytes: await png() }]), deps({ blocked: true }).d)).status).toBe(401);
  });

  it("otro origen (CSRF): 403; sin multipart: 415", async () => {
    const cross = await request([{ name: "a.png", bytes: await png() }], { origin: "https://evil.example", "sec-fetch-site": "cross-site" });
    expect((await handleDocumentUpload(cross, deps().d)).status).toBe(403);
    const json = new Request(ORIGIN + "/api/documentos/subir", { method: "POST", body: "{}", headers: { "content-type": "application/json", origin: ORIGIN, host: "asesoriafiscaldigital.es" } });
    expect((await handleDocumentUpload(json, deps().d)).status).toBe(415);
  });

  it("función apagada o sin clave: 503 con mensaje claro (falla cerrado) y no se guarda nada", async () => {
    const t = deps({ configured: false });
    const res = await handleDocumentUpload(await request([{ name: "a.png", bytes: await png() }]), t.d);
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: DOCUMENT_AI_UNAVAILABLE });
    expect(t.uploads).toEqual([]);
  });

  it("guarda en la carpeta del titular con un nombre del servidor, lo registra con la sesión y programa la lectura", async () => {
    const t = deps();
    const res = await handleDocumentUpload(await request([{ name: "../../ticket.png", bytes: await png(), type: "application/pdf" }]), t.d);
    expect(res.status).toBe(201);
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(t.uploads).toEqual([{ path: "documents:" + USER + "/00000000-0000-4000-8000-000000000000.png", type: "image/png" }]);
    const insert = t.calls.find((c) => c.table === "documents" && c.op === "insert");
    expect(insert?.payload).toMatchObject({ owner_id: USER, storage_path: USER + "/00000000-0000-4000-8000-000000000000.png", original_name: "ticket.png", mime_type: "image/png" });
    expect((insert?.payload as { sha256: string }).sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(t.scheduled).toEqual([["dddddddd-dddd-4ddd-8ddd-dddddddddddd"]]);
    expect(await res.json()).toEqual({ results: [{ name: "ticket.png", ok: true, id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd", status: "uploaded" }] });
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
    const heic = new Uint8Array(64);
    heic.set([0, 0, 0, 0x18]);
    heic.set(Buffer.from("ftypheic", "latin1"), 4);
    const res = await handleDocumentUpload(
      await request([
        { name: "factura.jpg", bytes: new Uint8Array(Buffer.from("<html><script>alert(1)</script></html>")), type: "image/jpeg" },
        { name: "IMG_0001.HEIC", bytes: heic, type: "image/heic" },
      ]),
      t.d,
    );
    expect(res.status).toBe(422);
    const body = (await res.json()) as { results: Array<{ ok: boolean; error: string }> };
    expect(body.results.map((r) => r.ok)).toEqual([false, false]);
    expect(body.results[0].error).toMatch(/Formato no admitido/);
    expect(body.results[1].error).toMatch(/HEIC/);
    expect(t.uploads).toEqual([]);
  });

  it("más de 10 archivos a la vez: 400", async () => {
    const one = { name: "a.png", bytes: await png() };
    expect((await handleDocumentUpload(await request(Array.from({ length: 11 }, () => one)), deps().d)).status).toBe(400);
  });
});
