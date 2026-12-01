import { beforeEach, describe, expect, it, vi } from "vitest";

/** Exportación CSV: solo navegaciones del propio sitio (Sec-Fetch-Site), tras la guarda y con auditoría. */
describe("GET /admin/usuarios/export/", () => {
  const requireAdmin = vi.fn();
  const logAdmin = vi.fn();
  const listAllUsers = vi.fn();

  beforeEach(() => {
    vi.resetModules();
    requireAdmin.mockReset().mockResolvedValue({ user: { id: "a", email: "a@b.es" }, db: {} });
    logAdmin.mockReset();
    listAllUsers.mockReset().mockResolvedValue({ rows: [{ id: "u1", email: "x@y.es", full_name: null, created_at: "2026-11-01T00:00:00+00:00", last_sign_in_at: null, plan: "free", status: "none", invoices: 0 }], truncated: false });
    vi.doMock("@/server/admin/guard", () => ({ requireAdmin }));
    vi.doMock("@/server/admin/audit", () => ({ logAdmin }));
    vi.doMock("@/server/admin/data", () => ({ listAllUsers }));
  });

  async function get(headers: Record<string, string>) {
    const { GET } = await import("@/app/admin/(protected)/usuarios/export/route");
    return GET(new Request("https://app.test/admin/usuarios/export/?q=x", { headers }));
  }

  it("same-origin y none: entrega el CSV y lo audita", async () => {
    for (const site of ["same-origin", "none"]) {
      logAdmin.mockClear();
      const res = await get({ "sec-fetch-site": site });
      expect(res.status, site).toBe(200);
      expect(res.headers.get("content-type")).toContain("text/csv");
      expect(await res.text()).toContain("x@y.es");
      expect(logAdmin).toHaveBeenCalledTimes(1);
    }
  });

  it("otro sitio, mismo sitio distinto origen o sin cabecera: 404 sin leer ni exportar nada", async () => {
    for (const headers of [{ "sec-fetch-site": "cross-site" }, { "sec-fetch-site": "same-site" }, {}] as Record<string, string>[]) {
      const res = await get(headers);
      expect(res.status).toBe(404);
      expect(await res.text()).toBe("");
    }
    expect(listAllUsers).not.toHaveBeenCalled();
    expect(logAdmin).not.toHaveBeenCalled();
  });

  it("la guarda va primero (si no es admin, ni se mira la cabecera)", async () => {
    requireAdmin.mockRejectedValue(new Error("NEXT_NOT_FOUND"));
    await expect(get({ "sec-fetch-site": "same-origin" })).rejects.toThrow("NEXT_NOT_FOUND");
    expect(listAllUsers).not.toHaveBeenCalled();
  });
});
