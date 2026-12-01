import { expect, test } from "@playwright/test";

/**
 * Asistente fiscal (F8): el e2e no tiene sesión de Supabase. Se comprueba la frontera: sin sesión no se ve la página
 * ni se llama al modelo. El flujo con sesión se cubre en tests/unit/assistant-*.test.ts con clientes simulados.
 */
test.describe("Asistente fiscal sin sesión", () => {
  test("la página redirige al acceso", async ({ page }) => {
    await page.goto("/app/asistente/");
    await expect(page).toHaveURL(/\/acceso\//);
  });

  test("la API rechaza sin sesión (401, sin caché, sin streaming)", async ({ request, baseURL }) => {
    const r = await request.post("/api/asistente", { data: { message: "hola" }, headers: { origin: baseURL!, "content-type": "application/json" }, maxRedirects: 0 });
    expect(r.status()).toBe(401);
    expect(r.headers()["cache-control"]).toContain("no-store");
    expect(r.headers()["content-type"]).toContain("application/json");
    expect(await r.json()).toEqual({ error: expect.any(String) });
  });

  test("no acepta GET", async ({ request }) => {
    const r = await request.get("/api/asistente", { maxRedirects: 0 });
    expect(r.status()).toBe(405);
  });
});
