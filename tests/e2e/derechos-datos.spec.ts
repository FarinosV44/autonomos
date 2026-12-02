import { expect, test } from "@playwright/test";

/**
 * Exportación y borrado de datos (arts. 15, 17 y 20 RGPD): el e2e no tiene sesión de Supabase, así que se comprueba la frontera.
 * Sin sesión no se ve «Tus datos», no se descarga nada y la reanudación del borrado solo acepta el secreto del cron. El flujo
 * con sesión se cubre en tests/unit/data-*.test.ts y account-erasure*.test.ts (PGlite y puertos simulados).
 */
test.describe("Derechos de acceso, portabilidad y supresión sin sesión", () => {
  test("Ajustes redirige al acceso", async ({ page }) => {
    await page.goto("/app/ajustes/");
    await expect(page).toHaveURL(/\/acceso\//);
  });

  test("la descarga de datos rechaza sin sesión (401, sin caché) y no acepta GET", async ({ request, baseURL }) => {
    const r = await request.post("/api/cuenta/exportar", { headers: { origin: baseURL! }, maxRedirects: 0 });
    expect(r.status()).toBe(401);
    expect(r.headers()["cache-control"]).toContain("no-store");
    expect(await r.json()).toEqual({ error: expect.any(String) });
    expect((await request.get("/api/cuenta/exportar", { maxRedirects: 0 })).status()).toBe(405);
  });

  test("la reanudación del borrado exige el secreto del cron: sin él o con uno falso, 401", async ({ request }) => {
    expect((await request.post("/api/cuenta/borrado/reanudar", { maxRedirects: 0 })).status()).toBe(401);
    expect((await request.post("/api/cuenta/borrado/reanudar", { headers: { authorization: "Bearer " + "x".repeat(40) }, maxRedirects: 0 })).status()).toBe(401);
    expect((await request.get("/api/cuenta/borrado/reanudar", { maxRedirects: 0 })).status()).toBe(405);
  });

  test("tras borrar la cuenta, el acceso lo confirma sin datos personales", async ({ page }) => {
    await page.goto("/acceso/?cuenta=borrada");
    await expect(page.getByTestId("cuenta-borrada")).toContainText("Tu cuenta se ha borrado");
    await page.goto("/acceso/");
    await expect(page.getByTestId("cuenta-borrada")).toHaveCount(0);
  });
});
