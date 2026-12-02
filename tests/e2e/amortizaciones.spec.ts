import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * Amortizaciones e informes por cliente y por categoría (#28). El e2e no tiene sesión de Supabase: se comprueba la frontera
 * (todo lo privado exige sesión) y la pantalla del cuadro en /vista-previa/amortizaciones/ (solo existe con UI_PREVIEW=1,
 * que fija playwright.config.ts) con bienes de ejemplo cuyas cifras coinciden con las pruebas del motor calculadas a mano:
 * portátil de 1.500 € el 15/03/2026 (31.200 c = 312,00 €), silla de 240 € (libertad de amortización, 240,00 €) y furgoneta de
 * 18.000 € desde el 01/07/2025 (16 %, año completo en 2026 = 2.880,00 €). Total de 2026: 3.432,00 €.
 * El flujo con sesión se cubre en tests/unit/fixed-assets-*.test.ts y tests/unit/rls-fixed-assets.test.ts.
 */
const AXE = ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"];

async function noHorizontalOverflow(page: Page) {
  const w = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
  expect(w.scroll).toBeLessThanOrEqual(w.client);
}

async function axe(page: Page) {
  const r = await new AxeBuilder({ page }).withTags(AXE).analyze();
  const serious = r.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(serious.map((v) => v.id + ": " + v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(" | "))).toEqual([]);
}

test.describe("Amortizaciones e informes sin sesión", () => {
  test("las pantallas privadas redirigen al acceso", async ({ page }) => {
    for (const path of ["/app/informes/amortizaciones/", "/app/informes/"]) {
      await page.goto(path);
      await expect(page).toHaveURL(/\/acceso\//);
    }
  });

  for (const path of ["/api/informes/clientes?year=2026", "/api/informes/categorias?year=2026", "/api/informes/amortizaciones?year=2026"]) {
    test(`la descarga exige sesión: ${path}`, async ({ request }) => {
      const res = await request.get(path);
      expect(res.status()).toBe(401);
      expect(res.headers()["cache-control"]).toContain("no-store");
    });
  }
});

test.describe("Cuadro de amortizaciones (vista previa)", () => {
  test.skip(Boolean(process.env.E2E_BASE_URL), "La vista previa solo existe en el servidor de pruebas (UI_PREVIEW=1).");

  test("enseña el total del año, el cuadro por bien, la entrada en el 130 y las fuentes", async ({ page }) => {
    const res = await page.goto("/vista-previa/amortizaciones/");
    expect(res?.status()).toBe(200);
    await expect(page.locator("meta[name=robots]")).toHaveAttribute("content", /noindex/);
    await expect(page.getByText("Amortización deducible de 2026").first()).toBeVisible();
    await expect(page.getByText("3.432,00 €").first()).toBeVisible();
    // En móvil la tabla se pinta como tarjetas apiladas (DataTable): se comprueba lo que está visible en cada tamaño.
    const shown = (text: string) => page.getByText(text).locator("visible=true").first();
    await expect(shown("312,00 €")).toBeVisible();
    await expect(shown("240,00 €")).toBeVisible();
    await expect(shown("2.880,00 €")).toBeVisible();
    await expect(page.getByText("Libertad de amortización").first()).toBeVisible();
    // El 130 es acumulado: el cuarto trimestre coincide con el año.
    await expect(shown("3.432,00 €")).toBeVisible();
    await expect(page.getByRole("link", { name: /Orden de 27 de marzo de 1998/ })).toBeVisible();
    await expect(page.getByRole("link", { name: /Descargar el cuadro en CSV/ })).toHaveAttribute("href", "/api/informes/amortizaciones?year=2026");
    await noHorizontalOverflow(page);
    await axe(page);
  });

  test("avisa de la factura de equipos que aún cuenta como gasto corriente y el calendario se despliega", async ({ page }) => {
    await page.goto("/vista-previa/amortizaciones/");
    await expect(page.getByText("Una factura de equipos aún cuenta como gasto corriente")).toBeVisible();
    const first = page.getByTestId("asset-schedule").first();
    await first.locator("summary").click();
    await expect(first.getByText("292/365").locator("visible=true").first()).toBeVisible();
    await noHorizontalOverflow(page);
    await axe(page);
  });

  test("el formulario tiene etiquetas y se puede rellenar", async ({ page }) => {
    await page.goto("/vista-previa/amortizaciones/");
    const card = page.getByTestId("asset-card");
    await expect(card.getByLabel("Nombre del bien")).toBeVisible();
    await expect(card.getByLabel("Tipo de bien")).toBeVisible();
    await expect(card.getByLabel("Puesta en funcionamiento")).toBeVisible();
    await card.getByLabel("Base imponible de la compra (€)").fill("1.500,00");
    await expect(card.getByLabel("Base imponible de la compra (€)")).toHaveValue("1.500,00");
    // Vincular la factura rellena la base y la fecha.
    await card.getByLabel(/Factura de compra/).selectOption({ index: 1 });
    await expect(card.getByLabel("Puesta en funcionamiento")).toHaveValue("2026-02-10");
    await expect(card.getByRole("button", { name: "Añadir bien" })).toBeVisible();
    await axe(page);
  });

  test("los bienes que no se cuentan se listan con su motivo y se pueden editar o borrar", async ({ page }) => {
    await page.goto("/vista-previa/amortizaciones/?caso=excluidos");
    const list = page.getByTestId("excluded-assets");
    await expect(list).toBeVisible();
    await expect(list.getByText("módulos").locator("visible=true").first()).toBeVisible();
    await expect(list.getByRole("link", { name: /Editar/ }).first()).toBeVisible();
    await expect(list.getByRole("button", { name: /Borrar/ }).first()).toBeVisible();
    await expect(page.getByText("Todavía no has dado de alta ningún bien")).toHaveCount(0);
    await noHorizontalOverflow(page);
    await axe(page);
  });

  test("sin bienes invita a añadir el primero", async ({ page }) => {
    await page.goto("/vista-previa/amortizaciones/?caso=vacio");
    await expect(page.getByText("Todavía no has dado de alta ningún bien")).toBeVisible();
    await noHorizontalOverflow(page);
    await axe(page);
  });
});
