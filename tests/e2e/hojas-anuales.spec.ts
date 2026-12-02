import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * Hojas de presentación anuales (390, 347, 190 y 180) y cambio de año a 2027. El e2e no tiene sesión de Supabase: se comprueba
 * la frontera (lo privado exige sesión, el CSV también) y las hojas en /vista-previa/hojas-anuales/ (solo existe con UI_PREVIEW=1,
 * que fija playwright.config.ts) con datos de ejemplo de fecha fija (15/01/2027). Las cifras se prueban a mano en
 * tests/unit/tax-engine-anuales.test.ts y tests/unit/annual-sheet.test.ts; aquí, accesibilidad, desbordamiento y textos clave.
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

test.describe("Hojas anuales sin sesión", () => {
  for (const modelo of ["390", "347", "190", "180"]) {
    test(`la hoja del ${modelo} exige sesión`, async ({ page }) => {
      await page.goto(`/app/impuestos/${modelo}/`);
      await expect(page).toHaveURL(/\/acceso\//);
    });
    test(`el CSV del ${modelo} exige sesión`, async ({ request }) => {
      const res = await request.get(`/api/impuestos/${modelo}/csv?year=2026`);
      expect(res.status()).toBe(401);
      expect(res.headers()["cache-control"]).toContain("no-store");
    });
  }

  test("un modelo desconocido en el CSV da 404 y no llega a ningún sitio", async ({ request }) => {
    for (const m of ["303", "999", "..%2F390"]) {
      const res = await request.get(`/api/impuestos/${m}/csv?year=2026`);
      expect(res.status()).toBe(404);
    }
  });
});

test.describe("Hojas anuales (vista previa)", () => {
  test.skip(Boolean(process.env.E2E_BASE_URL), "La vista previa solo existe en el servidor de pruebas (UI_PREVIEW=1).");

  test("390: casilla a casilla, con las no contrastadas marcadas y el motor visible", async ({ page }) => {
    const res = await page.goto("/vista-previa/hojas-anuales/?modelo=390");
    expect(res?.status()).toBe(200);
    await expect(page.locator("meta[name=robots]")).toHaveAttribute("content", /noindex/);
    await expect(page.getByTestId("sheet-result")).toContainText("Plazo hasta el 1 de febrero de 2027");
    await expect(page.getByTestId("sheet-engine")).toContainText(/Motor fiscal \d+\.\d+\.\d+/);
    const t = page.getByTestId("sheet-table");
    await expect(t.getByTestId("casilla-33")).toBeVisible();
    await expect(t.getByTestId("casilla-65")).toBeVisible();
    await expect(t.getByTestId("casilla-dev-21-base")).toContainText("Sin contrastar");
    await expect(page.getByTestId("sheet-summary")).toContainText("303 del 1T");
    await expect(page.getByTestId("sheet-reconciliation")).toHaveCount(0);
    await expect(page.getByTestId("descargar-csv")).toHaveAttribute("href", "/api/impuestos/390/csv?year=2026");
    await expect(page.getByRole("link", { name: /Modelo 390 en la Sede/ })).toHaveAttribute("rel", /noopener/);
    await noHorizontalOverflow(page);
    await axe(page);
  });

  test("347: clientes sobre el umbral, con los pendientes de NIF y los cercanos aparte", async ({ page }) => {
    await page.goto("/vista-previa/hojas-anuales/?modelo=347");
    await expect(page.getByTestId("sheet-result")).toContainText("Plazo hasta el 1 de marzo de 2027");
    const ventas = page.getByTestId("seccion-ventas");
    await expect(ventas).toContainText("Clave B");
    await expect(ventas).toContainText("20.570,00 €");
    await expect(page.getByTestId("seccion-pendientes")).toContainText("Sin NIF");
    await expect(page.getByTestId("seccion-cerca")).toContainText("Cliente cercano al umbral");
    await noHorizontalOverflow(page);
    await axe(page);
  });

  test("190: perceptores con clave G, subclave y la retención por trimestre de la fecha de pago", async ({ page }) => {
    await page.goto("/vista-previa/hojas-anuales/?modelo=190");
    await expect(page.getByTestId("sheet-result")).toContainText("Plazo hasta el 1 de febrero de 2027");
    const row = page.getByTestId("party-row").filter({ hasText: "Ana Gestora" });
    await expect(row).toContainText("Clave G · subclave 01");
    await expect(row).toContainText("450,00 €");
    await expect(page.getByTestId("sheet-reconciliation")).toBeVisible();
    await noHorizontalOverflow(page);
    await axe(page);
  });

  test("180: arrendadores con su modalidad y el aviso de lo que falta del inmueble", async ({ page }) => {
    await page.goto("/vista-previa/hojas-anuales/?modelo=180");
    const row = page.getByTestId("party-row").filter({ hasText: "Casa SL" });
    await expect(row).toContainText("Modalidad 1");
    await expect(row.getByTestId("party-issues")).toContainText("referencia catastral");
    await noHorizontalOverflow(page);
    await axe(page);
  });

  test("marcar como presentado: el formulario anual no presenta nada y es accesible", async ({ page }) => {
    await page.goto("/vista-previa/hojas-anuales/?modelo=390");
    // El aviso de cookies fijo al pie tapa el desplegable en móvil: se rechaza antes (el consentimiento tiene su propia prueba).
    await page.getByRole("button", { name: "Rechazar", exact: true }).click();
    await page.getByText("Ya lo he presentado").click();
    await expect(page.getByLabel("CSV o número de justificante")).toBeVisible();
    await expect(page.getByText(/Nosotros no presentamos por ti/)).toBeVisible();
    await expect(page.locator("input[name=quarter]")).toHaveValue("ANUAL");
    await axe(page);
  });

  test("ejercicio 2027: aviso visible de parámetros pendientes y cálculo marcado como provisional", async ({ page }) => {
    await page.goto("/vista-previa/hojas-anuales/?modelo=390&caso=2027");
    await expect(page.getByTestId("aviso-provisional")).toContainText("Parámetros de 2027 pendientes de publicación");
    await expect(page.getByTestId("sheet-result")).toContainText("Parámetros provisionales");
    await expect(page.getByTestId("sheet-result")).toContainText("Plazo hasta el 31 de enero de 2028");
    await expect(page.getByTestId("sheet-engine")).toContainText("2027@2027.0.0-provisional");
    await noHorizontalOverflow(page);
    await axe(page);
  });
});
