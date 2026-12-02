import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * Cierre de año (lista pública marcable y vista previa de la lista con datos) y calculadora pública de amortización.
 * La lista con datos de la cuenta exige sesión de Supabase, que el e2e no tiene: se comprueba la frontera (redirige al
 * acceso) y la lista en /vista-previa/cierre-de-ano/ (solo con UI_PREVIEW=1, fecha fija 02/12/2026). El cálculo con datos
 * reales se cubre en tests/unit/year-close.test.ts y tests/unit/amortization-public.test.ts.
 */
const AXE = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

async function jsonLd(page: Page): Promise<Array<Record<string, unknown>>> {
  const raw = await page.locator("script").evaluateAll((els) => els.filter((e) => e.getAttribute("type") === "application/ld+json").map((e) => e.textContent ?? ""));
  return raw.flatMap((r) => {
    const v = JSON.parse(r);
    return Array.isArray(v) ? v : [v];
  });
}

async function noHorizontalOverflow(page: Page) {
  const { scroll, width } = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, width: window.innerWidth }));
  expect(scroll, `scrollWidth ${scroll} > ${width}`).toBeLessThanOrEqual(width);
}

async function axe(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(AXE).analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(" | ")}`)).toEqual([]);
}

async function basics(page: Page, path: string) {
  await page.goto(path);
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
  await expect(page.locator("link[rel=canonical]")).toHaveAttribute("href", new RegExp(`${path}$`));
  expect((await page.title()).length).toBeLessThanOrEqual(60);
  const desc = (await page.locator("meta[name=description]").getAttribute("content")) ?? "";
  expect(desc.length).toBeGreaterThanOrEqual(80);
  expect(desc.length).toBeLessThanOrEqual(155);
  const ld = await jsonLd(page);
  expect(ld.length).toBeGreaterThan(0);
  expect(ld.map((x) => x["@type"])).toContain("BreadcrumbList");
}

test.describe("Lista pública de cierre de año", () => {
  const path = "/cierre-de-ano-autonomos/";

  test("un h1, canonical, datos estructurados, sin /precios/ en el contenido, axe y sin desbordes", async ({ page }) => {
    await basics(page, path);
    expect(JSON.stringify((await jsonLd(page)).map((x) => x["@type"]))).toContain("FAQPage");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Lista de cierre del año 2026");
    await expect(page.locator("main a[href*='/precios']")).toHaveCount(0);
    await expect(page.locator("main a[href='/blog/cierre-ano-fiscal-autonomos/']").locator("visible=true").first()).toBeVisible();
    await expect(page.locator("main a[href='/blog/gastos-antes-fin-de-ano-autonomos/']").locator("visible=true").first()).toBeVisible();
    await expect(page.getByTestId("cierre-cta").getByRole("link", { name: "Personalizar mi cierre de año" })).toHaveAttribute("href", "/registro/");
    await noHorizontalOverflow(page);
    await axe(page);
  });

  test("sin desbordes y accesible en móvil", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto(path);
    await noHorizontalOverflow(page);
    await axe(page);
  });

  test("marcar pasos actualiza el recuento y se conserva al recargar; empezar de nuevo lo borra", async ({ page }) => {
    await page.goto(path);
    const progress = page.getByTestId("progress-cierre");
    await expect(page.locator("[data-ready=true]").first()).toBeVisible();
    await expect(progress).toContainText("0 de 11");
    await page.getByRole("checkbox").nth(0).check();
    await page.getByRole("checkbox").nth(2).check();
    await expect(progress).toContainText("2 de 11");
    await page.reload();
    await expect(page.locator("[data-ready=true]").first()).toBeVisible();
    await expect(progress).toContainText("2 de 11");
    await expect(page.getByRole("checkbox").nth(0)).toBeChecked();
    await page.getByRole("button", { name: "Empezar de nuevo" }).click();
    await expect(progress).toContainText("0 de 11");
    await expect(page.getByRole("checkbox").nth(0)).not.toBeChecked();
  });

  test("las marcas se pueden operar con teclado", async ({ page }) => {
    await page.goto(path);
    await expect(page.locator("[data-ready=true]").first()).toBeVisible(); // ya hidratada
    await page.getByRole("checkbox").first().focus();
    await page.keyboard.press("Space");
    await expect(page.getByTestId("progress-cierre")).toContainText("1 de 11");
  });

  test("hay Markdown para agentes con los pasos y el estado de la convalidación", async ({ request }) => {
    const res = await request.get(`${path.slice(0, -1)}.md`);
    expect(res.status()).toBe(200);
    const md = await res.text();
    expect(md).toContain("# Lista de cierre del año 2026");
    expect(md).toMatch(/no consta/);
  });
});

test.describe("Calculadora pública de amortización", () => {
  const path = "/calculadora-amortizacion/";

  test("un h1, canonical, datos estructurados, axe y sin desbordes", async ({ page }) => {
    await basics(page, path);
    const types = JSON.stringify((await jsonLd(page)).map((x) => x["@type"]));
    expect(types).toContain("WebApplication");
    expect(types).toContain("FAQPage");
    await expect(page.locator("main a[href*='/precios']")).toHaveCount(0);
    await expect(page.locator("main a[href='/blog/gastos-antes-fin-de-ano-autonomos/']").locator("visible=true").first()).toBeVisible();
    await expect(page.locator("main a[href='/blog/cierre-ano-fiscal-autonomos/']").locator("visible=true").first()).toBeVisible();
    await noHorizontalOverflow(page);
    await axe(page);
  });

  test("un ordenador de 1.200 € el 15/12/2026 deduce 14,53 € este año y 312,00 € el siguiente", async ({ page }) => {
    await page.goto(path);
    await expect(page.getByTestId("amort-year")).toHaveText(/14,53/);
    const table = page.getByTestId("amort-table");
    await expect(table).toContainText("2026");
    await expect(table).toContainText("14,53");
    await expect(table).toContainText("312,00");
    await expect(table).toContainText("249,47");
  });

  test("la libertad de amortización deduce entero un mueble de 280 €", async ({ page }) => {
    await page.goto(path);
    await page.getByLabel("Qué compras").selectOption("mobiliario");
    await page.getByLabel("Precio sin IVA").fill("280");
    await expect(page.getByTestId("amort-year")).toHaveText(/280,00/);
    await expect(page.getByText(/Libertad de amortización/).first()).toBeVisible();
  });

  test("un vehículo ofrece uso exclusivo o mixto; con uso mixto no deduce nada", async ({ page }) => {
    await page.goto(path);
    await page.getByLabel("Qué compras").selectOption("vehiculo");
    await expect(page.getByLabel("Uso del vehículo")).toBeVisible();
    await expect(page.getByLabel("Parte que usas en la actividad")).toHaveCount(0);
    await page.getByLabel("Uso del vehículo").selectOption("mixed");
    await expect(page.getByTestId("amort-year")).toHaveText(/0,00/);
  });

  test("un precio no válido muestra un error comprensible y sin detalles internos", async ({ page }) => {
    await page.goto(path);
    await page.getByLabel("Precio sin IVA").fill("0");
    await expect(page.getByTestId("calc-error")).toBeVisible();
    await expect(page.getByTestId("calc-error")).not.toContainText(/ZodError|undefined|\[object/);
  });

  test("sin desbordes y accesible en móvil, con la tabla desplazable", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto(path);
    await noHorizontalOverflow(page);
    await axe(page);
  });

  test("la API REST devuelve la misma cifra que la página", async ({ request }) => {
    const res = await request.post("/api/v1/tools/amortization", {
      data: { fiscalYear: 2026, assets: [{ id: "compra", kind: "equipos_informaticos", inServiceDate: "2026-12-15", baseCents: 120000 }], mode: "simplificada" },
    });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.calculation).toBe("amortization");
    expect(body.result.assets[0].yearDeductibleCents).toBe(1453);
    expect(body.sources.length).toBeGreaterThan(0);
    const bad = await request.post("/api/v1/tools/amortization", { data: { fiscalYear: 1990 } });
    expect(bad.status()).toBe(400);
  });

  test("el catálogo de herramientas y llms.txt la incluyen", async ({ request, page }) => {
    const llms = await (await request.get("/llms.txt")).text();
    expect(llms).toContain("/calculadora-amortizacion/");
    await page.goto("/herramientas/");
    await expect(page.locator("main a[href='/calculadora-amortizacion/']").first()).toBeVisible();
    const mcp = await (await request.post("/api/mcp", { headers: { "content-type": "application/json", accept: "application/json, text/event-stream" }, data: { jsonrpc: "2.0", id: 1, method: "tools/list" } })).text();
    expect(mcp).toContain("calculate_amortization");
  });
});

test.describe("Cierre de año en el área privada", () => {
  test("sin sesión redirige al acceso", async ({ page }) => {
    await page.goto("/app/cierre-de-ano/");
    await expect(page).toHaveURL(/\/acceso\//);
  });

  test.describe("vista previa", () => {
    test.skip(Boolean(process.env.E2E_BASE_URL), "La vista previa solo existe en el servidor de pruebas (UI_PREVIEW=1).");

    test("genera los puntos con los datos de ejemplo, con enlaces a donde se resuelven, axe y sin desbordes", async ({ page }) => {
      const res = await page.goto("/vista-previa/cierre-de-ano/");
      expect(res?.status()).toBe(200);
      await expect(page.locator("meta[name=robots]")).toHaveAttribute("content", /noindex/);
      await expect(page.getByTestId("days-left")).toHaveText("29 días");
      const card = page.getByTestId("year-close");
      await expect(card.getByRole("heading", { name: "Tu cierre de 2026" })).toBeVisible();
      await expect(page.getByTestId("year-close-revisar")).toContainText("1 gasto por revisar");
      await expect(page.getByTestId("year-close-borradores")).toContainText("2 borradores sin confirmar");
      await expect(page.getByTestId("year-close-cobros")).toContainText("1 factura pendiente de cobro");
      await expect(page.getByTestId("year-close-bienes")).toContainText("1 compra que parece un bien por dar de alta");
      await expect(page.getByTestId("year-close-numeracion")).toContainText("1 salto en la numeración");
      await expect(page.getByTestId("year-close-enero")).toContainText("Modelo 303");
      await expect(page.getByTestId("year-close-modulos")).toHaveCount(0);
      await expect(page.getByTestId("year-close-bienes").getByRole("link", { name: "Dar de alta el bien" })).toHaveAttribute("href", /\/app\/informes\/amortizaciones\/\?year=2026&factura=.*#alta/);
      await expect(page.getByTestId("year-close-revisar").getByRole("link", { name: "Revisar gastos" })).toHaveAttribute("href", "/app/facturas/?filtro=revisar");
      await noHorizontalOverflow(page);
      await axe(page);
    });

    test("en móvil no desborda con nombres largos y es accesible", async ({ page }) => {
      await page.setViewportSize({ width: 360, height: 740 });
      await page.goto("/vista-previa/cierre-de-ano/");
      await expect(page.getByTestId("year-close-cobros")).toBeVisible();
      await noHorizontalOverflow(page);
      await axe(page);
    });

    test("en módulos aparece el punto de renuncia con el plazo y la salvedad de la convalidación", async ({ page }) => {
      await page.goto("/vista-previa/cierre-de-ano/?caso=modulos");
      const m = page.getByTestId("year-close-modulos");
      await expect(m).toContainText("hasta el 31 de diciembre de 2026");
      await expect(m).toContainText(/no podemos confirmar que el Congreso haya convalidado/);
      await expect(page.getByTestId("year-close-bienes")).toHaveCount(0);
      await axe(page);
    });

    test("una cuenta limpia llega con los puntos marcados", async ({ page }) => {
      await page.goto("/vista-previa/cierre-de-ano/?caso=limpio");
      await expect(page.locator("[data-ready=true]").first()).toBeVisible();
      await expect(page.getByTestId("year-close-revisar").getByRole("checkbox")).toBeChecked();
      await expect(page.getByTestId("year-close-numeracion").getByRole("checkbox")).toBeChecked();
    });

    test("el progreso se guarda en el navegador y se puede borrar", async ({ page }) => {
      await page.goto("/vista-previa/cierre-de-ano/");
      await expect(page.locator("[data-ready=true]").first()).toBeVisible();
      const progress = page.getByTestId("year-close-progress");
      const before = Number(((await progress.textContent()) ?? "").match(/^(\d+) de/)?.[1]);
      await page.getByTestId("year-close-revisar").getByRole("checkbox").check();
      await expect(progress).toContainText(`${before + 1} de`);
      await page.reload();
      await expect(page.locator("[data-ready=true]").first()).toBeVisible();
      await expect(progress).toContainText(`${before + 1} de`);
      await page.getByRole("button", { name: "Borrar mis marcas" }).click();
      await expect(progress).toContainText(`${before} de`);
    });
  });
});
