import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const PATH = "/calculadora-baja-autonomo/";
/** Misma ventana que `isNewTool` (addedAt 2026-12-08, NEW_TOOL_DAYS = 60). */
const STILL_NEW = Date.now() < Date.parse("2026-12-08T00:00:00Z") + 60 * 86_400_000;

test.describe("Calculadora de baja de autónomo", () => {
  test("calcula la prestación con los valores de ejemplo y al cambiar la causa", async ({ page }) => {
    await page.goto(PATH);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Calculadora de baja de autónomo: base reguladora y prestación por incapacidad temporal");
    const result = page.locator("#resultado");
    // Base de 1.000 €, 30 días de enfermedad común: 17 × 20 € + 10 × 25 € = 590 €.
    await expect(result.getByText("590,00 €").first()).toBeVisible();
    await expect(result.locator("dt", { hasText: "Base reguladora diaria" }).locator("xpath=following-sibling::dd")).toHaveText("33,33 €");
    await expect(result.getByText("Días 4 a 20 (17 días) al 60 %: 20,00 € al día, 340,00 €")).toBeVisible();
    await page.getByRole("combobox", { name: "Causa de la baja" }).selectOption("profesional");
    await expect(result.getByText("725,00 €").first()).toBeVisible();
    // Desambiguación: la baja médica no es darse de baja como autónomo.
    await expect(page.locator(`main a[href="/baja-autonomo/"]`).first()).toBeVisible();
    await expect(page.locator(`main a[href="/autonomos/base-de-cotizacion/"]`).first()).toBeVisible();
  });

  test("misma respuesta por REST y MCP; Markdown, llms.txt y sitemap", async ({ request }) => {
    const args = { contributionBase: 1000, leaveDays: 30 };
    const rest = await (await request.post("/api/v1/tools/temporary-disability", { data: args })).json();
    expect(rest.result.totalGross).toBe(590);
    expect(rest.result.dailyRegulatoryBase).toBe(33.33);
    const mcp = await (
      await request.post("/api/mcp", {
        headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-11-25" },
        data: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "calculate_temporary_disability_benefit", arguments: args } },
      })
    ).json();
    expect(mcp.result.structuredContent.calculationId).toBe(rest.calculationId);
    expect((await request.post("/api/v1/tools/temporary-disability", { data: { contributionBase: 1000, leaveDays: 600 } })).status()).toBe(400);
    const list = await (await request.get("/api/v1/tools")).json();
    expect(JSON.stringify(list)).toContain("temporary-disability");
    const md = await request.get("/calculadora-baja-autonomo.md");
    expect(md.status()).toBe(200);
    expect(md.headers()["content-type"]).toContain("text/markdown");
    expect(await (await request.get("/llms.txt")).text()).toContain(PATH);
    expect(await (await request.get("/sitemap.xml")).text()).toContain(PATH);
  });

  test("etiqueta «Nuevo» en /herramientas/ y en la portada mientras es nueva", async ({ page }) => {
    test.skip(!STILL_NEW, "Fuera de la ventana de «Nuevo».");
    await page.goto("/herramientas/");
    await expect(page.locator(`a[href="${PATH}"]`).getByTestId("tool-new-badge")).toHaveText("Nuevo");
    await expect(page.getByTestId("tool-new-badge")).toHaveCount(1);
    await page.goto("/");
    await expect(page.locator(`a[href="${PATH}"]`).getByTestId("tool-new-badge")).toBeVisible();
  });

  test("sin violaciones graves de accesibilidad (WCAG 2.2 AA)", async ({ page }) => {
    await page.goto(PATH);
    const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
    const serious = r.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(" | ")}`)).toEqual([]);
  });
});
