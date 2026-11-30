import { expect, test } from "@playwright/test";

/**
 * Libros fiscales: el área privada exige sesión de Supabase, que el e2e no tiene. Aquí se
 * comprueba la frontera: sin sesión no se ve la página ni se descarga ningún CSV.
 * El contenido de los libros y el CSV se cubren con pruebas unitarias (tests/unit/ledger*.test.ts).
 */
test.describe("Libros fiscales sin sesión", () => {
  test("la página redirige al acceso", async ({ page }) => {
    await page.goto("/app/libros/?year=2026&quarter=1");
    await expect(page).toHaveURL(/\/acceso\//);
  });

  for (const libro of ["ingresos", "gastos"]) {
    test(`la descarga de ${libro} rechaza sin sesión (401, sin caché, sin datos)`, async ({ request }) => {
      const r = await request.get(`/api/libros/${libro}?year=2026`, { maxRedirects: 0 });
      expect(r.status()).toBe(401);
      expect(r.headers()["cache-control"]).toContain("no-store");
      expect(r.headers()["content-disposition"]).toBeUndefined();
      expect(r.headers()["content-type"]).toContain("application/json");
      expect(await r.json()).toEqual({ error: expect.any(String) });
    });
  }

  test("no se puede forzar con otras cabeceras ni parámetros de usuario", async ({ request }) => {
    const r = await request.get("/api/libros/ingresos?year=2026&owner_id=00000000-0000-0000-0000-000000000000", {
      headers: { "x-user-id": "00000000-0000-0000-0000-000000000000", authorization: "Bearer falso" },
      maxRedirects: 0,
    });
    expect(r.status()).toBe(401);
  });

  test("un libro desconocido da 404 también sin sesión", async ({ request }) => {
    const r = await request.get("/api/libros/otro", { maxRedirects: 0 });
    expect(r.status()).toBe(404);
    expect(r.headers()["cache-control"]).toContain("no-store");
  });
});
