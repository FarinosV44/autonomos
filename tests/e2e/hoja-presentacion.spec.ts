import { expect, test } from "@playwright/test";

/**
 * Hoja de presentación y edición de ingresos y gastos: el área privada exige sesión de Supabase, que el e2e no
 * tiene. Aquí se comprueba la frontera (sin sesión no se ve nada y la redirección no pierde el destino). El contenido
 * (casillas, facturas, copiar, panel) se cubre con tests/unit/hoja-facturas.test.ts, tax-engine-facturas.test.ts y
 * rls-facturas.test.ts.
 */
test.describe("Hoja de presentación y facturas sin sesión", () => {
  for (const modelo of ["303", "130", "111", "115"]) {
    test(`/app/impuestos/${modelo}/ redirige al acceso`, async ({ page }) => {
      await page.goto(`/app/impuestos/${modelo}/?trimestre=2`);
      await expect(page).toHaveURL(/\/acceso\//);
      await expect(page.locator("body")).not.toContainText("Hoja de presentación");
    });
  }

  test("un modelo desconocido tampoco enseña nada sin sesión", async ({ page }) => {
    await page.goto("/app/impuestos/390/");
    await expect(page).toHaveURL(/\/acceso\//);
  });

  test("editar un movimiento exige sesión", async ({ page }) => {
    await page.goto("/app/facturas/00000000-0000-4000-8000-000000000000/");
    await expect(page).toHaveURL(/\/acceso\//);
  });

  test("sin sesión la petición directa solo recibe una redirección al acceso, sin contenido", async ({ request }) => {
    for (const path of ["/app/impuestos/303/", "/app/facturas/00000000-0000-4000-8000-000000000000/"]) {
      const r = await request.get(path, { maxRedirects: 0 });
      expect([302, 303, 307, 308]).toContain(r.status());
      expect(r.headers()["location"] ?? "").toContain("/acceso/");
      expect(await r.text()).not.toContain("Hoja de presentación");
    }
  });
});
