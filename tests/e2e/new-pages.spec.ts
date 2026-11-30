import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test.describe("Calculadoras y modelos nuevos", () => {
  test("calculadora de IVA: quitar el 21 % a un total", async ({ page }) => {
    await page.goto("/calculadora-iva/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Calculadora de IVA");
    await page.getByLabel("Importe").fill("12.100");
    await page.getByRole("combobox", { name: "Qué quieres hacer" }).selectOption("remove");
    const result = page.locator("#resultado");
    await expect(result.locator("dt", { hasText: "Base imponible (sin IVA)" }).locator("xpath=following-sibling::dd")).toHaveText("10.000,00 €");
    await expect(page.getByRole("table", { name: /Tipos de IVA vigentes/ })).toBeVisible();
    // Derivación a ECC en una sola línea bajo la tabla, sin la caja completa.
    await expect(page.getByTestId("sister-line").getByRole("link", { name: /European Commerce Compliance/ })).toHaveAttribute("href", /asesoriafiscalecommerce\.es.*utm_content=calculadora-iva/);
    await expect(page.getByRole("complementary", { name: "Comercio electrónico internacional" })).toHaveCount(0);
  });

  test("calculadora de factura: retención de IRPF y líquido a cobrar", async ({ page }) => {
    await page.goto("/calculadora-factura/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Calculadora de factura con IVA e IRPF");
    await page.getByLabel("Importe").fill("10000");
    const result = page.locator("#resultado");
    await expect(result.locator("dt", { hasText: "Retención de IRPF" }).locator("xpath=following-sibling::dd")).toHaveText("1500,00 €");
    await expect(result.getByText("10.600,00 €").first()).toBeVisible();
    await page.getByRole("combobox", { name: "Retención de IRPF" }).selectOption("none");
    await expect(result.getByText("12.100,00 €").first()).toBeVisible();
  });

  test("el simulador del 303 vive en /modelos/modelo-303/ con sus plazos", async ({ page }) => {
    await page.goto("/modelos/modelo-303/");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Modelo 303");
    await expect(page.locator("#resultado")).toContainText("Resultado del 303");
    await expect(page.getByTestId("model-deadlines")).toBeVisible();
    await expect(page.locator("p", { hasText: "régimen OSS" }).getByRole("link", { name: /European Commerce Compliance/ })).toHaveAttribute("href", /utm_content=modelo-303/);
    await expect(page.getByRole("complementary", { name: "Comercio electrónico internacional" })).toHaveCount(0);
    await expect(page.getByRole("navigation", { name: "Migas de pan" }).getByRole("link", { name: "Modelos" })).toHaveAttribute("href", "/modelos/");
  });

  test("modelo 390: resumen anual y plazo", async ({ page }) => {
    await page.goto("/modelos/modelo-390/");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Modelo 390");
    const result = page.locator("#resultado");
    await expect(result.locator("dt", { hasText: "IVA devengado del año" }).locator("xpath=following-sibling::dd")).toHaveText("8820,00 €");
    await expect(page.getByTestId("model-deadlines")).toBeVisible();
  });

  test("modelo 347: comprobador del umbral y exclusión por retención", async ({ page }) => {
    await page.goto("/modelos/modelo-347/");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Modelo 347");
    const answer = page.locator("#resultado").locator("p.cifra").first();
    await expect(answer).toHaveText("Sí");
    await page.getByLabel("Estas facturas llevan retención de IRPF").check();
    await expect(answer).toHaveText("No");
  });

  test("el hub de modelos enlaza los cuatro modelos", async ({ page }) => {
    await page.goto("/modelos/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Modelos de Hacienda para autónomos");
    for (const m of ["130", "303", "347", "390"]) await expect(page.locator(`a[href="/modelos/modelo-${m}/"]`).first()).toBeVisible();
  });

  for (const [path, h1] of [
    ["/alta-autonomo/", "Cómo darse de alta como autónomo"],
    ["/baja-autonomo/", "Cómo darse de baja como autónomo"],
  ] as const) {
    test(`guía ${path}: fuentes oficiales y servicio próximamente`, async ({ page }) => {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(h1);
      await expect(page.getByRole("heading", { name: "Fuentes oficiales" })).toBeVisible();
      await expect(page.getByTestId("guide-service")).toContainText("Contratación próximamente");
    });
  }
});

test.describe("Descubrimiento por IA", () => {
  test.skip(({ isMobile }) => isMobile, "Solo una vez");

  test("llms.txt, llms-full.txt y Markdown por ruta", async ({ request }) => {
    const llms = await request.get("/llms.txt");
    expect(llms.status()).toBe(200);
    const txt = await llms.text();
    expect(txt).toContain("# Asesoría Fiscal Digital");
    expect(txt).toContain("/modelos/modelo-390/");
    expect((await (await request.get("/llms-full.txt")).text())).toContain("# Cómo darse de baja como autónomo");
    const md = await request.get("/calculadora-iva.md");
    expect(md.status()).toBe(200);
    expect(md.headers()["content-type"]).toContain("text/markdown");
    expect(await md.text()).toContain("# Calculadora de IVA");
    // Sin negociación de contenido: la URL HTML siempre devuelve HTML.
    const viaAccept = await request.get("/modelos/modelo-347/", { headers: { accept: "text/markdown" } });
    expect(viaAccept.headers()["content-type"]).toContain("text/html");
    expect((await (await request.get("/modelos/modelo-347.md")).text())).toContain("# Modelo 347");
    expect((await request.get("/no-existe.md")).status()).toBe(404);
  });

  test("MCP server card con las herramientas públicas", async ({ request }) => {
    const r = await request.get("/.well-known/mcp/server-card.json");
    expect(r.status()).toBe(200);
    const card = await r.json();
    expect(card.name).toBe("asesoria-fiscal-digital");
    expect(card.endpoint).toMatch(/\/mcp$/);
    expect(card.tools.map((t: { name: string }) => t.name)).toEqual(expect.arrayContaining(["calculate_vat", "calculate_invoice", "calculate_model_390", "check_model_347"]));
  });

  test("las nuevas calculadoras responden igual por REST y MCP", async ({ request }) => {
    const args = { amount: 1000, vatRate: 21, withholding: "professional" };
    const rest = await (await request.post("/api/v1/tools/invoice", { data: args })).json();
    expect(rest.result.amountToReceive).toBe(1060);
    const mcp = await (
      await request.post("/api/mcp", {
        headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-11-25" },
        data: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "calculate_invoice", arguments: args } },
      })
    ).json();
    expect(mcp.result.structuredContent.calculationId).toBe(rest.calculationId);
  });

  test("robots.txt: fuera de producción sigue cerrado", async ({ request }) => {
    const txt = await (await request.get("/robots.txt")).text();
    expect(txt).toMatch(/^Disallow: \/$/m);
    expect(txt).not.toMatch(/^Allow: \/$/m);
  });

  test("sitemap con las páginas nuevas", async ({ request }) => {
    const xml = await (await request.get("/sitemap.xml")).text();
    for (const p of ["/modelos/", "/modelos/modelo-303/", "/calculadora-factura/", "/alta-autonomo/", "/baja-autonomo/"]) expect(xml).toContain(p);
  });
});

test.describe("Accesibilidad de las páginas nuevas (WCAG 2.2 AA)", () => {
  for (const path of ["/calculadora-factura/", "/modelos/", "/modelos/modelo-303/", "/modelos/modelo-390/", "/modelos/modelo-347/", "/alta-autonomo/", "/baja-autonomo/", "/developers/"]) {
    test(`sin violaciones graves en ${path}`, async ({ page }) => {
      await page.goto(path);
      const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
      const serious = r.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
      expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(" | ")}`)).toEqual([]);
    });
  }
});
