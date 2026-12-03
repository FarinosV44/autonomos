import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test.describe("Visitante que llega desde Google", () => {
  test("la home muestra el reparto de una factura y responde al cambio", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Asesoría fiscal online para autónomos y pymes: Tus impuestos, bajo control.");
    const irpf = page.locator("dt", { hasText: "IRPF (Hacienda)" }).locator("xpath=following-sibling::dd");
    const before = await irpf.textContent();
    await page.getByRole("combobox", { name: "Comunidad autónoma" }).selectOption("cataluna");
    await expect.poll(async () => irpf.textContent()).not.toBe(before);
  });

  test("usa la calculadora de autónomos y ve el desglose con fuentes", async ({ page }) => {
    await page.goto("/calculadora-autonomos/");
    await page.getByLabel("Facturación anual sin IVA").fill("60.000");
    const result = page.locator("#resultado");
    await expect(result).toContainText("Neto al mes");
    await expect(result.getByText("60.000,00 €").first()).toBeVisible();
    await result.getByText("Hipótesis, límites y fuentes").click();
    await expect(result.getByRole("link", { name: /Ley 35\/2006/ }).first()).toBeVisible();
  });

  test("datos no válidos muestran un error comprensible, no un fallo", async ({ page }) => {
    await page.goto("/calculadora-autonomos/");
    await page.getByLabel("Parte de tu facturación con retención de IRPF").fill("250");
    const alert = page.getByTestId("calc-error");
    await expect(alert).toContainText("Revisa los datos");
    await expect(alert).toContainText("Parte de tu facturación con retención de IRPF");
    await expect(alert).not.toContainText("withholdingShare");
  });

  test("la simulación se conserva al volver", async ({ page }) => {
    await page.goto("/cuota-autonomos/");
    await page.getByLabel("Rendimiento neto anual previsto").fill("50000");
    await page.waitForTimeout(200);
    await page.reload();
    await expect(page.getByLabel("Rendimiento neto anual previsto")).toHaveValue("50000");
  });

  test("el calendario fiscal lista plazos y descarga el .ics", async ({ page }) => {
    await page.goto("/calendario-fiscal/");
    await expect(page.getByText("Modelo 303").first()).toBeVisible();
    // Siempre hay un próximo plazo, también a final de año (se busca en el año siguiente).
    await expect(page.getByText("Próximo plazo")).toBeVisible();
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: /Añadir a mi calendario/ }).click();
    expect((await download).suggestedFilename()).toMatch(/calendario-fiscal-\d{4}\.ics/);
  });

  test("las rutas sin barra final redirigen y el área privada exige sesión", async ({ page }) => {
    await page.goto("/herramientas");
    await expect(page).toHaveURL(/\/herramientas\/$/);
    await page.goto("/app/");
    await expect(page).toHaveURL(/\/acceso\//);
  });
});

test("la página de contacto ofrece correo, teléfono y WhatsApp", async ({ page }) => {
  await page.goto("/contacto/");
  await expect(page.getByRole("link", { name: "comercial@asesoriafiscaldigital.es" }).first()).toHaveAttribute("href", "mailto:comercial@asesoriafiscaldigital.es");
  await expect(page.getByRole("link", { name: "960 382 362" }).first()).toHaveAttribute("href", "tel:+34960382362");
  await expect(page.getByRole("link", { name: "687 128 139" })).toHaveAttribute("href", /^https:\/\/wa\.me\/34687128139/);
  await expect(page.getByRole("contentinfo").getByRole("link", { name: "Contacto" })).toHaveAttribute("href", "/contacto/");
});

test.describe("Accesibilidad (WCAG 2.2 AA)", () => {
  for (const path of ["/", "/calculadora-autonomos/", "/calculadora-iva/", "/calendario-fiscal/", "/precios/", "/mcp/", "/contacto/"]) {
    test(`sin violaciones graves en ${path}`, async ({ page }) => {
      await page.goto(path);
      // Las animaciones de entrada (.entrada) parten de opacidad baja: se mide el estado final, no un fotograma intermedio.
      await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running"));
      const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
      const serious = r.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
      expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(" | ")}`)).toEqual([]);
    });
  }
});
