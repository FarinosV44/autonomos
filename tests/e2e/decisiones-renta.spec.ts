import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test.describe("Asistente de decisiones 2027 y renta del autónomo", () => {
  test("decisiones: cuatro recomendaciones, aviso de convalidación y CTA a un asesor", async ({ page }) => {
    await page.goto("/decisiones-autonomo-2027/");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Decisiones fiscales de 2027");
    await expect(page.getByTestId("rdl-status")).toContainText("pendiente de convalidación");
    for (const id of ["iva_anual", "pago_fraccionado_irpf", "modulos_directa", "autonomo_sl"]) await expect(page.getByTestId(`decision-${id}`)).toBeVisible();
    await expect(page.getByTestId("headline-iva_anual")).toContainText("régimen anual");
    await expect(page.getByTestId("advisor-cta").getByRole("link", { name: "Hablar con un asesor" })).toHaveAttribute("href", "/contacto/");
    // Por encima de 85.000 € el IVA anual deja de aplicar.
    await page.getByLabel("Ingresos de 2026 (sin IVA)").fill("90000");
    await expect(page.getByTestId("headline-iva_anual")).toContainText("No puedes acogerte");
  });

  test("decisiones: sin rendimiento de módulos pide el dato y con él compara", async ({ page }) => {
    await page.goto("/decisiones-autonomo-2027/");
    await expect(page.getByTestId("headline-modulos_directa")).toContainText("Indica tu rendimiento neto por módulos");
    await page.getByLabel("Conozco mi rendimiento neto por módulos").check();
    await expect(page.getByTestId("headline-modulos_directa")).not.toContainText("Indica tu rendimiento neto");
  });

  test("guía de la renta y Markdown del asistente", async ({ page, request }) => {
    await page.goto("/renta-autonomo/");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("renta de un autónomo");
    await expect(page.getByRole("link", { name: /Abre «Tu renta de autónomo»/ })).toHaveAttribute("href", "/app/renta/");
    for (const p of ["/decisiones-autonomo-2027.md", "/renta-autonomo.md"]) {
      const md = await request.get(p);
      expect(md.status(), p).toBe(200);
      expect(md.headers()["content-type"]).toContain("text/markdown");
    }
    const llms = await (await request.get("/llms.txt")).text();
    for (const p of ["/decisiones-autonomo-2027/", "/renta-autonomo/"]) expect(llms).toContain(p);
    const sitemap = await (await request.get("/sitemap.xml")).text();
    for (const p of ["/decisiones-autonomo-2027/", "/renta-autonomo/"]) expect(sitemap).toContain(p);
  });

  test("REST y MCP devuelven lo mismo (decisiones 2027 y renta del autónomo)", async ({ request }) => {
    const cases = [
      { rest: "decisiones-2027", mcp: "compare_decisions_2027", args: { region: "madrid", annualRevenue: 60000, annualExpenses: 10000, vatCollected: 12600, vatDeductible: 2100, today: "2026-12-01" } },
      { rest: "renta-autonomo", mcp: "estimate_renta_autonomo", args: { fiscalYear: 2026, region: "otra", annualRevenue: 60000, annualExpenses: 10000, socialSecurityPaid: 4000, modelo130Paid: 6000 } },
    ];
    for (const c of cases) {
      const rest = await (await request.post(`/api/v1/tools/${c.rest}`, { data: c.args })).json();
      expect(rest.engineVersion).toBe("0.15.0");
      const mcp = await (
        await request.post("/api/mcp", {
          headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-11-25" },
          data: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: c.mcp, arguments: c.args } },
        })
      ).json();
      expect(mcp.result.structuredContent.calculationId, c.rest).toBe(rest.calculationId);
    }
    const renta = await (await request.post("/api/v1/tools/renta-autonomo", { data: cases[1].args })).json();
    expect(renta.result.result).toBe(4557);
    expect((await request.post("/api/v1/tools/renta-autonomo", { data: { annualRevenue: -1 } })).status()).toBe(400);
  });

  test("las páginas privadas exigen sesión", async ({ page }) => {
    for (const p of ["/app/renta/", "/app/decisiones/", "/app/trimestre/", "/app/ano-fiscal/"]) {
      await page.goto(p);
      await expect(page, p).toHaveURL(/\/acceso\//);
    }
  });

  for (const path of ["/decisiones-autonomo-2027/", "/renta-autonomo/"]) {
    test(`sin violaciones graves en ${path}`, async ({ page }) => {
      await page.goto(path);
      const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
      const serious = r.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
      expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(" | ")}`)).toEqual([]);
    });
  }
});
