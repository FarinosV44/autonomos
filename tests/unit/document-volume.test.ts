/**
 * Volumen de subida por plan (importación documental masiva): `loadUploadVolume` decide si el usuario tiene la función
 * `masiva` (plan Pro) y cuántos documentos subió en las últimas 24 h; falla cerrado si no se puede contar.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { loadUploadVolume } from "@/server/documents/volume";

const NOW = new Date("2026-12-09T10:00:00.000Z");

function client(o: { plan?: string; status?: string; count?: number | null; error?: boolean }) {
  const documentsCalls: Array<Array<[string, unknown]>> = [];
  const c = {
    from: (table: string) => {
      const filters: Array<[string, unknown]> = [];
      const b: Record<string, unknown> = {};
      b.select = () => b;
      b.eq = (k: string, v: unknown) => (filters.push([k, v]), b);
      b.gte = (k: string, v: unknown) => (filters.push([k, v]), b);
      b.maybeSingle = async () => ({ data: table === "subscriptions" && o.plan ? { plan: o.plan, status: o.status ?? "active" } : null, error: null });
      b.then = (ok: (v: unknown) => unknown) => {
        if (table === "documents") documentsCalls.push(filters);
        return Promise.resolve({ count: o.count === undefined ? 0 : o.count, error: o.error ? { message: "x" } : null }).then(ok);
      };
      return b;
    },
  };
  return { client: c as unknown as SupabaseClient, documentsCalls };
}

describe("loadUploadVolume", () => {
  it("con el cobro activo: Pro y Profesional tienen masiva; Gratis y Digital, no", async () => {
    for (const [plan, bulk] of [["pro", true], ["profesional", true], ["digital", false]] as const) {
      expect((await loadUploadVolume(client({ plan }).client, "u1", NOW, true)).bulk, plan).toBe(bulk);
    }
    expect((await loadUploadVolume(client({}).client, "u1", NOW, true)).bulk).toBe(false);
    // Pago atrasado o cancelado: vuelve a Gratis.
    expect((await loadUploadVolume(client({ plan: "pro", status: "past_due" }).client, "u1", NOW, true)).bulk).toBe(false);
  });

  it("con los cobros cerrados nada se limita por plan (como el resto de funciones)", async () => {
    expect((await loadUploadVolume(client({}).client, "u1", NOW, false)).bulk).toBe(true);
  });

  it("cuenta SOLO los documentos del propio usuario creados en las últimas 24 h (reloj inyectado)", async () => {
    const c = client({ plan: "pro", count: 17 });
    const v = await loadUploadVolume(c.client, "u1", NOW, true);
    expect(v.usedLast24h).toBe(17);
    expect(c.documentsCalls).toHaveLength(1);
    expect(c.documentsCalls[0]).toEqual([["owner_id", "u1"], ["created_at", "2026-12-08T10:00:00.000Z"]]);
  });

  it("falla cerrado si no se puede contar (error o sin recuento): lanza", async () => {
    await expect(loadUploadVolume(client({ plan: "pro", error: true }).client, "u1", NOW, true)).rejects.toThrow("upload_volume_unavailable");
    await expect(loadUploadVolume(client({ plan: "pro", count: null }).client, "u1", NOW, true)).rejects.toThrow("upload_volume_unavailable");
  });
});
