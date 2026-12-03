import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const AXE = ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"];

test.describe("Pantallas de error", () => {
  test("un fallo inesperado muestra «no está disponible», reintentar y volver al inicio, sin filtrar el error interno", async ({ page }) => {
    await page.goto("/vista-previa/error/");
    const screen = page.getByTestId("error-screen");
    await expect(screen.getByRole("heading", { level: 1 })).toHaveText("Lo sentimos, Asesoría Fiscal Digital no está disponible en este momento");
    await expect(screen.getByRole("button", { name: "Reintentar" })).toBeVisible();
    await expect(screen.getByRole("link", { name: "Volver al inicio" })).toHaveAttribute("href", "/");
    await expect(screen.getByRole("link", { name: "comercial@asesoriafiscaldigital.es" })).toHaveAttribute("href", "mailto:comercial@asesoriafiscaldigital.es");
    await expect(page.locator("body")).not.toContainText("Fallo de prueba de la vista previa");
    expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)).toBe(false);
    const r = await new AxeBuilder({ page }).include("main").withTags(AXE).analyze();
    expect(r.violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
  });

  test("404 con el mismo diseño y enlace al inicio", async ({ page }) => {
    const res = await page.goto("/esta-pagina-no-existe-xyz/");
    expect(res?.status()).toBe(404);
    const screen = page.getByTestId("error-screen");
    await expect(screen.getByRole("heading", { level: 1, name: "No encontramos esta página" })).toBeVisible();
    await expect(screen.getByRole("link", { name: "Volver al inicio" })).toHaveAttribute("href", "/");
  });
});
