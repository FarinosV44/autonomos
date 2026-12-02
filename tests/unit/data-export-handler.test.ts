/**
 * POST /api/cuenta/exportar: orden de comprobaciones (sesión → segundo factor → origen → límite por minuto), cabeceras de descarga
 * sin caché y que la exportación se lee con el cliente de SESIÓN (el que recibe el handler), no con otro.
 */
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import type { SessionMfaState } from "@/lib/supabase/mfa-session";
import { exportFileName, handleExport, subjectOf, type ExportDeps } from "@/server/privacy/export-handler";
import type { ExportSource } from "@/server/privacy/export";
import { readZip } from "./helpers/zip-read";

const ORIGIN = "https://asesoriafiscaldigital.es";
const USER = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const SESSION = { tag: "sesion" } as unknown as SupabaseClient;

const req = (headers: Record<string, string> = {}) =>
  new Request(ORIGIN + "/api/cuenta/exportar/", { method: "POST", headers: { origin: ORIGIN, host: "asesoriafiscaldigital.es", "sec-fetch-site": "same-origin", ...headers } });

function state(over: Partial<SessionMfaState> = {}): SessionMfaState {
  return { user: { id: USER, email: "a@example.test", created_at: "2026-01-01T00:00:00Z", last_sign_in_at: "2026-12-01T00:00:00Z", app_metadata: { providers: ["email", "google"] }, factors: [] } as unknown as User, aal: "aal1", amr: [], blocked: false, ...over };
}

function deps(over: Partial<ExportDeps> = {}, log: string[] = []): ExportDeps {
  const source: ExportSource = {
    select: async (table, _c, filter) => ({ rows: table === "profiles" ? [{ id: filter.values[0], full_name: "Ana" }] : [], truncated: false }),
    download: async () => null,
  };
  return {
    sessionClient: async () => SESSION,
    mfaState: async () => state(),
    source: (s) => (log.push(s === SESSION ? "source:sesion" : "source:otro"), source),
    rateLimit: () => ({ ok: true, headers: { "RateLimit-Limit": "2" } }),
    audit: async (u, m) => void log.push("audit:" + u + ":" + JSON.stringify(m)),
    now: () => new Date("2026-12-02T10:00:00Z"),
    ...over,
  };
}

describe("exportar datos: frontera", () => {
  it("sin cliente de Supabase o sin sesión: 401 y sin caché", async () => {
    for (const d of [deps({ sessionClient: async () => null }), deps({ mfaState: async () => null })]) {
      const r = await handleExport(req(), d);
      expect(r.status).toBe(401);
      expect(r.headers.get("cache-control")).toContain("no-store");
    }
  });

  it("con segundo factor verificado y sesión aal1: 401 (no se entrega nada)", async () => {
    const log: string[] = [];
    const r = await handleExport(req(), deps({ mfaState: async () => state({ blocked: true }) }, log));
    expect(r.status).toBe(401);
    expect(log).toEqual([]);
  });

  it("origen distinto: 403 (CSRF), también sin cabecera de origen", async () => {
    expect((await handleExport(req({ origin: "https://evil.example", "sec-fetch-site": "cross-site" }), deps())).status).toBe(403);
    const noOrigin = new Request(ORIGIN + "/api/cuenta/exportar/", { method: "POST", headers: { host: "asesoriafiscaldigital.es" } });
    expect((await handleExport(noOrigin, deps())).status).toBe(403);
  });

  it("límite por minuto: 429 con sus cabeceras, antes de leer nada", async () => {
    const log: string[] = [];
    const r = await handleExport(req(), deps({ rateLimit: () => ({ ok: false, headers: { "Retry-After": "30" } }) }, log));
    expect(r.status).toBe(429);
    expect(r.headers.get("retry-after")).toBe("30");
    expect(log).toEqual([]);
  });
});

describe("exportar datos: descarga", () => {
  it("devuelve un ZIP válido como adjunto, sin caché, leído con el cliente de sesión, y deja la auditoría", async () => {
    const log: string[] = [];
    const r = await handleExport(req(), deps({}, log));
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("application/zip");
    expect(r.headers.get("content-disposition")).toBe('attachment; filename="mis-datos-asesoria-fiscal-digital-2026-12-02.zip"');
    expect(r.headers.get("cache-control")).toContain("no-store");
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    const files = readZip(new Uint8Array(await r.arrayBuffer()));
    expect(JSON.parse(new TextDecoder().decode(files.get("cuenta.json")))).toMatchObject({ id: USER, correo: "a@example.test", metodos_de_acceso: ["email", "google"] });
    expect(JSON.parse(new TextDecoder().decode(files.get("datos/perfil.json")))).toEqual([{ id: USER, full_name: "Ana" }]);
    expect(log).toEqual(["source:sesion", `audit:${USER}:{"kind":"export"}`]);
  });

  it("un fallo al registrar la auditoría no impide la descarga", async () => {
    const r = await handleExport(req(), deps({ audit: async () => { throw new Error("db"); } }));
    expect(r.status).toBe(200);
  });

  it("si la lectura falla a mitad, el flujo se corta con error (el cliente ve la descarga fallida)", async () => {
    const bad: ExportSource = { select: async () => { throw new Error("export:profiles"); }, download: async () => null };
    const r = await handleExport(req(), deps({ source: () => bad }));
    await expect(r.arrayBuffer()).rejects.toThrow();
  });

  it("subjectOf reconoce el segundo factor verificado y los proveedores", () => {
    const s = subjectOf(state({ user: { id: USER, email: null, app_metadata: {}, factors: [{ status: "verified" }, { status: "unverified" }] } as unknown as User }));
    expect(s).toMatchObject({ mfaEnabled: true, providers: [], email: null });
    expect(exportFileName(new Date("2026-01-05T23:59:59Z"))).toContain("2026-01-05");
  });
});
