import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * Predicción de tesorería (/app/tesoreria/, plan Pro). El e2e no tiene sesión de Supabase: se comprueba la frontera (página y
 * descarga exigen sesión) y la pantalla en /vista-previa/tesoreria/ (solo con UI_PREVIEW=1, que fija playwright.config.ts)
 * con datos SINTÉTICOS y fecha fija (09/12/2026). El cálculo se prueba en tests/unit/tax-engine-tesoreria.test.ts y el
 * control de plan de la página y del CSV en tests/unit/tesoreria.test.ts.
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

test.describe("Tesorería sin sesión", () => {
  test("la página redirige al acceso y la descarga responde 401", async ({ page, request }) => {
    await page.goto("/app/tesoreria/");
    await expect(page).toHaveURL(/\/acceso\//);
    const res = await request.get("/api/informes/tesoreria");
    expect(res.status()).toBe(401);
  });
});

test.describe("Tesorería (vista previa)", () => {
  test.skip(Boolean(process.env.E2E_BASE_URL), "La vista previa solo existe en el servidor de pruebas (UI_PREVIEW=1).");

  test("descubierto: aviso con la semana, 13 semanas, líneas con su origen y supuestos", async ({ page, isMobile }) => {
    test.skip(isMobile, "En móvil las tablas se ven como fichas: el móvil se prueba en su propio caso.");
    const res = await page.goto("/vista-previa/tesoreria/");
    expect(res?.status()).toBe(200);
    await expect(page.locator("meta[name=robots]")).toHaveAttribute("content", /noindex/);
    await expect(page.getByTestId("forecast-overdraft")).toContainText("Te quedarías en descubierto la semana del 27/01/2027");
    await expect(page.getByRole("table", { name: "Saldo previsto por semana" }).locator("tbody tr")).toHaveCount(13);
    const lines = page.getByRole("table", { name: "Líneas de la previsión" });
    await expect(lines).toContainText("Modelo 303 del 4T 2026");
    await expect(lines).toContainText("Retención de G-6 · Asesoría Ruiz (modelo 111 del 4T 2026)");
    await expect(lines).toContainText("Cuota de autónomos de enero de 2027");
    await expect(page.getByRole("table", { name: "Cobros atrasados que no se cuentan" })).toContainText("Reformas Lopez");
    await expect(page.getByTestId("forecast-later")).toContainText("1 cobro");
    await expect(page.getByTestId("forecast-assumptions")).toContainText("Ley 3/2004 (art. 4.1) entre empresas");
    await axe(page);
  });

  test("holgada y sin saldo indicado", async ({ page }) => {
    await page.goto("/vista-previa/tesoreria/?caso=holgada");
    await expect(page.getByTestId("forecast-ok")).toContainText("no baja de cero");
    await page.goto("/vista-previa/tesoreria/?caso=sin-saldo");
    await expect(page.getByTestId("forecast-warnings")).toContainText("No has indicado el saldo de tu cuenta");
  });

  test("móvil: sin desbordamiento lateral y accesible", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    await page.goto("/vista-previa/tesoreria/");
    await expect(page.getByTestId("forecast-chart")).toBeVisible();
    await noHorizontalOverflow(page);
    await axe(page);
  });
});
