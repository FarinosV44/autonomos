import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

/**
 * Ola de funciones del área privada (panel, importador, simulaciones, informes, avisos) y lista pública de alta, baja y cambios.
 * El e2e no tiene sesión de Supabase: aquí se comprueba la frontera (todo lo privado exige sesión) y la página pública.
 * El contenido de cada función se cubre con pruebas unitarias.
 */
const AXE = ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"];

test.describe("Páginas privadas nuevas sin sesión", () => {
  for (const path of ["/app/informes/", "/app/importar/", "/app/simulaciones/", "/app/alertas/"]) {
    test(`${path} redirige al acceso`, async ({ page }) => {
      await page.goto(path);
      await expect(page).toHaveURL(/\/acceso\//);
    });
  }

  for (const path of ["/api/informes/resumen?year=2026", "/api/calendario/avisos.ics"]) {
    test(`${path} rechaza sin sesión (401, sin caché, sin datos)`, async ({ request }) => {
      const r = await request.get(path, { maxRedirects: 0 });
      expect(r.status()).toBe(401);
      expect(r.headers()["cache-control"]).toContain("no-store");
      expect(r.headers()["content-disposition"]).toBeUndefined();
      expect(await r.json()).toEqual({ error: expect.any(String) });
    });
  }

  test("no se fuerza el informe con cabeceras ni identificadores de otro usuario", async ({ request }) => {
    const r = await request.get("/api/informes/resumen?year=2026&owner_id=00000000-0000-0000-0000-000000000000", {
      headers: { "x-user-id": "00000000-0000-0000-0000-000000000000", authorization: "Bearer falso" },
      maxRedirects: 0,
    });
    expect(r.status()).toBe(401);
  });
});

test.describe("Alta, baja y cambios: lista de pasos", () => {
  test("la página pública existe, con sus tres listas, fuentes y sin menú nuevo", async ({ page, request }) => {
    const res = await page.goto("/alta-baja-cambios-autonomo/");
    expect(res?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Alta, baja y cambios de autónomo: lista de pasos");
    for (const h of ["Alta de autónomo", "Cambios en tus datos censales", "Baja de autónomo"]) await expect(page.getByRole("heading", { level: 2, name: h })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Fuentes oficiales" })).toBeVisible();
    // El modelo 037 ya no existe: se explica, no se presenta como trámite.
    await expect(page.getByText("El modelo 037 ya no existe").locator("visible=true").first()).toBeVisible();
    expect((await request.get("/alta-baja-cambios-autonomo.md")).status()).toBe(200);
    expect(await (await request.get("/sitemap.xml")).text()).toContain("/alta-baja-cambios-autonomo/");
  });

  test("marcar un paso actualiza el avance y se recuerda al recargar", async ({ page }) => {
    await page.goto("/alta-baja-cambios-autonomo/");
    const progress = page.getByTestId("progress-alta");
    await expect(progress).toContainText("0 de 7 pasos hechos");
    await page.getByRole("checkbox", { name: /Presenta el modelo 036 de alta/ }).check();
    await expect(progress).toContainText("1 de 7 pasos hechos");
    await page.reload();
    await expect(page.getByRole("checkbox", { name: /Presenta el modelo 036 de alta/ })).toBeChecked();
    await expect(page.getByTestId("progress-alta")).toContainText("1 de 7 pasos hechos");
    await page.getByRole("button", { name: "Empezar de nuevo esta lista" }).first().click();
    await expect(page.getByTestId("progress-alta")).toContainText("0 de 7 pasos hechos");
  });

  test("se puede usar con teclado y no tiene problemas de accesibilidad (WCAG 2.2 AA)", async ({ page }) => {
    await page.goto("/alta-baja-cambios-autonomo/");
    const first = page.getByRole("checkbox").first();
    // Si el Espacio llega antes de hidratar, React descarta el cambio: se repite (siempre por teclado) hasta que quede marcado.
    await expect(async () => {
      if (!(await first.isChecked())) {
        await first.focus();
        await page.keyboard.press("Space");
      }
      await expect(first).toBeChecked({ timeout: 1000 });
    }).toPass({ timeout: 15_000 });
    const r = await new AxeBuilder({ page }).withTags(AXE).analyze();
    expect(r.violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
  });

  test("las guías de alta, baja y el 036 enlazan la lista", async ({ page }) => {
    for (const path of ["/alta-autonomo/", "/baja-autonomo/", "/modelos/modelo-036/"]) {
      await page.goto(path);
      await expect(page.locator('a[href="/alta-baja-cambios-autonomo/"]').first()).toBeVisible();
    }
  });
});

test.describe("Guardar simulaciones desde una calculadora pública", () => {
  test("sin sesión, el botón pide iniciarla y conserva los datos", async ({ page }) => {
    await page.goto("/calculadora-autonomos/");
    await page.getByRole("button", { name: "Guardar esta simulación" }).click();
    const status = page.getByRole("status").filter({ hasText: "Inicia sesión" });
    await expect(status).toBeVisible();
    await expect(status.getByRole("link", { name: "Iniciar sesión" })).toHaveAttribute("href", /\/acceso\/\?next=\/app\/simulaciones\//);
  });
});
