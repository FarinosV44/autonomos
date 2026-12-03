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

  test("modelo 111: retenciones de nóminas y profesionales, casillas y plazos", async ({ page }) => {
    await page.goto("/modelos/modelo-111/");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Modelo 111");
    const result = page.locator("#resultado");
    await expect(result.locator("p.cifra").first()).toHaveText("716,00 €");
    await expect(result.locator("dt", { hasText: "Retenciones de profesionales (casilla 09)" }).locator("xpath=following-sibling::dd")).toHaveText("356,00 €");
    await page.getByLabel("Facturas de profesionales con retención del 15 % (base sin IVA)").fill("4000");
    await expect(result.locator("dt", { hasText: "Retenciones de profesionales (casilla 09)" }).locator("xpath=following-sibling::dd")).toHaveText("656,00 €");
    // La Palma (DA 57.ª LIRPF): sin efecto antes del 10/09/2026 (1T); 4T con 6 % y 2,8 %; 3T solo lo pagado desde esa fecha.
    await page.getByLabel("Facturas de profesionales con retención del 15 % (base sin IVA)").fill("2000");
    const profWithheld = result.locator("dt", { hasText: "Retenciones de profesionales (casilla 09)" }).locator("xpath=following-sibling::dd");
    await page.getByLabel("Los profesionales residen en La Palma con derecho a la deducción").check();
    await expect(profWithheld).toHaveText("356,00 €");
    await expect(result).toContainText("10/09/2026");
    await page.getByRole("combobox", { name: "Trimestre", exact: true }).selectOption("4");
    await expect(profWithheld).toHaveText("142,40 €");
    await expect(result.locator("p.cifra").first()).toHaveText("502,40 €");
    await page.getByRole("combobox", { name: "Trimestre", exact: true }).selectOption("3");
    await page.getByLabel("La Palma: base del tipo general pagada antes de la entrada en vigor").fill("500");
    await expect(profWithheld).toHaveText("187,40 €");
    await page.getByLabel("Los profesionales residen en La Palma con derecho a la deducción").uncheck();
    await expect(page.getByTestId("model-deadlines")).toBeVisible();
    await expect(page.getByRole("table", { name: "Casillas principales del modelo 111" })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Migas de pan" }).getByRole("link", { name: "Modelos" })).toHaveAttribute("href", "/modelos/");
    await expect(page.getByRole("link", { name: "calendario fiscal" }).first()).toHaveAttribute("href", "/calendario-fiscal/");
  });

  test("modelo 115: 19 % sobre el alquiler sin IVA y supuestos sin retención", async ({ page }) => {
    await page.goto("/modelos/modelo-115/");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Modelo 115");
    const result = page.locator("#resultado");
    await expect(result.locator("p.cifra").first()).toHaveText("456,00 €");
    await expect(result.locator("dt", { hasText: "Base de la retención (casilla 02)" }).locator("xpath=following-sibling::dd")).toHaveText("2400,00 €");
    await page.getByLabel("Renta mensual sin IVA").fill("70");
    await expect(result.locator("p.cifra").first()).toHaveText("0,00 €");
    await expect(result).toContainText("900");
    await page.getByLabel("Renta mensual sin IVA").fill("1000");
    await page.getByLabel("El inmueble está en Ceuta o Melilla").check();
    await expect(result.locator("dt", { hasText: "Tipo de retención" }).locator("xpath=following-sibling::dd")).toHaveText("7,6 %");
    await page.getByLabel("El inmueble está en Ceuta o Melilla").uncheck();
    // La Palma (DA 57.ª LIRPF): 1T de 2026 sin efecto; 4T al 7,6 %; 3T con dos mensualidades pagadas antes del 10/09/2026.
    await page.getByLabel("Renta mensual sin IVA").fill("800");
    await page.getByLabel("El inmueble y el arrendador están en La Palma, con derecho a la deducción").check();
    await expect(result.locator("p.cifra").first()).toHaveText("456,00 €");
    await expect(result).toContainText("10/09/2026");
    await page.getByRole("combobox", { name: "Trimestre", exact: true }).selectOption("4");
    await expect(result.locator("p.cifra").first()).toHaveText("182,40 €");
    await expect(result.locator("dt", { hasText: "Tipo de retención" }).locator("xpath=following-sibling::dd")).toHaveText("7,6 %");
    await page.getByRole("combobox", { name: "Trimestre", exact: true }).selectOption("3");
    await page.getByLabel("La Palma: mensualidades pagadas antes de la entrada en vigor").selectOption("2");
    await expect(result.locator("p.cifra").first()).toHaveText("364,80 €");
    await expect(page.getByTestId("model-deadlines")).toBeVisible();
  });

  test("modelo 130: 8 % en Ceuta, Melilla y La Palma (3T y 4T de 2026)", async ({ page }) => {
    await page.goto("/modelos/modelo-130/");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("modelo 130");
    const result = page.locator("#resultado");
    const rate = result.locator("dt", { hasText: "Porcentaje aplicado" }).locator("xpath=following-sibling::dd");
    // 18.000 − 5.000 = 13.000 €; 2T: 20 % = 2.600 € − 1.200 € ya pagados = 1.400 €.
    await expect(result.locator("p.cifra").first()).toHaveText("1400,00 €");
    await expect(rate).toHaveText("20 %");
    await page.getByLabel("Resido en La Palma y mi actividad está allí, con derecho a la deducción").check();
    await expect(result.locator("p.cifra").first()).toHaveText("1400,00 €");
    await expect(result).toContainText("La Palma");
    await page.getByRole("combobox", { name: "Trimestre", exact: true }).selectOption("3");
    await page.getByLabel("Pagado en 130 de trimestres anteriores").fill("400");
    await expect(rate).toHaveText("8 %");
    await expect(result.locator("p.cifra").first()).toHaveText("640,00 €");
    await page.getByLabel("Resido en La Palma y mi actividad está allí, con derecho a la deducción").uncheck();
    await expect(result.locator("p.cifra").first()).toHaveText("2200,00 €");
    await page.getByLabel("Mi actividad está en Ceuta o Melilla con derecho a la deducción del art. 68.4").check();
    await expect(rate).toHaveText("8 %");
    await expect(page.getByTestId("model-deadlines")).toBeVisible();
  });

  test("modelo 131: porcentaje según el personal asalariado, casillas y plazos", async ({ page }) => {
    await page.goto("/modelos/modelo-131/");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Modelo 131");
    const result = page.locator("#resultado");
    // 3 % de 20.000 € con una persona asalariada.
    await expect(result.locator("p.cifra").first()).toHaveText("600,00 €");
    await expect(result.locator("dt", { hasText: "Porcentaje aplicado" }).locator("xpath=following-sibling::dd")).toHaveText("3 %");
    await page.getByLabel("Unidades de personal asalariado").fill("0");
    await expect(result.locator("p.cifra").first()).toHaveText("400,00 €");
    await page.getByLabel("Unidades de personal asalariado").fill("2");
    await expect(result.locator("p.cifra").first()).toHaveText("800,00 €");
    await page.getByLabel("Retenciones e ingresos a cuenta del trimestre (casilla 08)").fill("300");
    await expect(result.locator("p.cifra").first()).toHaveText("500,00 €");
    await page.getByLabel("Rendimiento neto del año pasado").fill("8000");
    await expect(result.locator("dt", { hasText: "Minoración (casilla 09)" }).locator("xpath=following-sibling::dd")).toHaveText("100,00 €");
    await expect(result.locator("p.cifra").first()).toHaveText("400,00 €");
    await page.getByLabel(/Ceuta o Melilla/).check();
    await expect(result.locator("dt", { hasText: "Porcentaje aplicado" }).locator("xpath=following-sibling::dd")).toHaveText("1,6 %");
    await page.getByLabel(/Ceuta o Melilla/).uncheck();
    // La minoración es única entre el 130 y el 131.
    await page.getByLabel("Minoración ya aplicada en el modelo 130").fill("60");
    await expect(result.locator("dt", { hasText: "Minoración (casilla 09)" }).locator("xpath=following-sibling::dd")).toHaveText("40,00 €");
    await page.getByLabel("Minoración ya aplicada en el modelo 130").fill("0");
    // La Palma: solo el 3T y 4T de 2026.
    await page.getByLabel(/La Palma/).check();
    await expect(result.locator("dt", { hasText: "Porcentaje aplicado" }).locator("xpath=following-sibling::dd")).toHaveText("4 %");
    await page.getByRole("combobox", { name: "Trimestre" }).selectOption("4");
    await expect(result.locator("dt", { hasText: "Porcentaje aplicado" }).locator("xpath=following-sibling::dd")).toHaveText("1,6 %");
    await expect(page.getByTestId("model-deadlines")).toBeVisible();
    await expect(page.getByRole("table", { name: "Casillas del modelo 131" })).toBeVisible();
    await expect(page.getByRole("table", { name: "Porcentaje del modelo 131 según el personal asalariado" })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Migas de pan" }).getByRole("link", { name: "Modelos" })).toHaveAttribute("href", "/modelos/");
    // Enlaces contextuales a los pilares, al glosario y a la guía del 036.
    for (const href of ["/gastos-deducibles-autonomos/", "/autonomos/impuestos/", "/glosario/regimen-de-modulos/", "/modelos/modelo-036/", "/modelos/modelo-130/"]) {
      await expect(page.locator(`article a[href="${href}"]`).first()).toBeVisible();
    }
  });

  test("modelo 036: guía de alta, modificación y baja, y el 037 ya no existe", async ({ page }) => {
    await page.goto("/modelos/modelo-036/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Modelo 036: declaración censal de alta, modificación y baja");
    await expect(page.getByRole("heading", { name: "¿Sigue existiendo el modelo 037?" }).first()).toBeVisible();
    await expect(page.locator("article")).toContainText("Orden HAC/1526/2024");
    await expect(page.getByRole("table", { name: "Plazos del modelo 036" })).toBeVisible();
    await expect(page.getByRole("table", { name: "Casillas principales del modelo 036" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Fuentes oficiales" })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Migas de pan" }).getByRole("link", { name: "Modelos" })).toHaveAttribute("href", "/modelos/");
    for (const href of ["/alta-autonomo/", "/baja-autonomo/", "/modelos/modelo-131/", "/autonomos/impuestos/", "/gastos-deducibles-autonomos/", "/glosario/epigrafe-iae/"]) {
      await expect(page.locator(`article a[href="${href}"]`).first()).toBeVisible();
    }
    // JSON-LD: Article, FAQPage y BreadcrumbList coherentes con la página.
    const ld = (await page.locator('script[type="application/ld+json"]').allTextContents()).join(" ");
    for (const t of ["Article", "FAQPage", "BreadcrumbList"]) expect(ld).toContain(`"${t}"`);
    // Las guías de alta y baja y la calculadora de autónomos enlazan al 036.
    for (const p of ["/alta-autonomo/", "/baja-autonomo/", "/calculadora-autonomos/"]) {
      await page.goto(p);
      await expect(page.locator('article a[href="/modelos/modelo-036/"]').first()).toBeVisible();
    }
  });

  test("tarifa plana: comprobador de requisitos y segundo periodo", async ({ page }) => {
    await page.goto("/tarifa-plana-autonomos/");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Tarifa plana de autónomos");
    const result = page.locator("#resultado");
    await expect(result.locator("p.cifra").first()).toHaveText("Sí");
    await expect(result).toContainText("no hemos podido confirmarlo");
    await page.getByLabel("¿Cuánto tiempo llevas sin estar de alta como autónomo?").selectOption("under_2y");
    await expect(result.locator("p.cifra").first()).toHaveText("No");
    await expect(result).toContainText("No cumples");
    await expect(result.locator("dt", { hasText: "Cuota reducida al mes" }).locator("xpath=following-sibling::dd")).toHaveText("—");
    await page.getByLabel("¿Cuánto tiempo llevas sin estar de alta como autónomo?").selectOption("2_to_3y");
    await expect(result.locator("p.cifra").first()).toHaveText("Sí");
    await page.getByLabel("En mi alta anterior disfruté de la tarifa plana").check();
    await expect(result.locator("p.cifra").first()).toHaveText("No");
    await expect(result).toContainText("3 años");
    await page.getByLabel("En mi alta anterior disfruté de la tarifa plana").uncheck();
    await page.getByLabel("Rendimientos netos previstos al año como autónomo").fill("20000");
    await expect(result).toContainText("no puedes pedirlo");
    await expect(page.getByRole("heading", { name: "Requisitos" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Preguntas frecuentes" })).toBeVisible();
  });

  test("las nuevas páginas están enlazadas desde el hub, el calendario y las herramientas", async ({ page }) => {
    await page.goto("/calendario-fiscal/");
    for (const m of ["111", "115"]) await expect(page.locator(`a[href="/modelos/modelo-${m}/"]`).first()).toBeVisible();
    await page.goto("/herramientas/");
    await expect(page.locator('a[href="/tarifa-plana-autonomos/"]').first()).toBeVisible();
  });

  test("el hub de modelos enlaza los ocho modelos, con la guía del 036 y el 131", async ({ page }) => {
    await page.goto("/modelos/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Modelos de Hacienda para autónomos");
    for (const m of ["036", "111", "115", "130", "131", "303", "347", "390"]) await expect(page.locator(`a[href="/modelos/modelo-${m}/"]`).first()).toBeVisible();
  });

  for (const [path, h1] of [
    ["/alta-autonomo/", "Cómo darse de alta como autónomo"],
    ["/baja-autonomo/", "Cómo darse de baja como autónomo"],
  ] as const) {
    // Cambio de requisito (2026-12-03): el servicio está abierto y se solicita en /con-asesor/.
    test(`guía ${path}: fuentes oficiales y servicio para solicitar`, async ({ page }) => {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(h1);
      await expect(page.getByRole("heading", { name: "Fuentes oficiales" })).toBeVisible();
      await expect(page.getByTestId("guide-service")).toContainText("Praetoria Abogados");
      await expect(page.getByTestId("guide-service").getByRole("link", { name: "Solicitar presupuesto" })).toHaveAttribute("href", `/con-asesor/?servicio=${path.replace(/\//g, "")}#solicitud`);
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
    expect(card.tools.map((t: { name: string }) => t.name)).toEqual(expect.arrayContaining(["calculate_vat", "calculate_invoice", "calculate_model_390", "check_model_347", "calculate_model_111", "calculate_model_115", "check_flat_rate"]));
  });

  test("111, 115 y tarifa plana por REST, con Markdown y llms.txt", async ({ request }) => {
    const m111 = await (await request.post("/api/v1/tools/modelo-111", { data: { quarter: 1, employeesCount: 1, employeesPaid: 4500, employeesWithheld: 360, professionalsCount: 1, professionalsPaidGeneral: 2000 } })).json();
    expect(m111.result.amountToPay).toBe(660);
    const m115 = await (await request.post("/api/v1/tools/modelo-115", { data: { quarter: 1, monthlyRent: 800 } })).json();
    expect(m115.result.amountToPay).toBe(456);
    const flat = await (await request.post("/api/v1/tools/flat-rate", { data: { timeWithoutAlta: "under_2y" } })).json();
    expect(flat.result.eligible).toBe(false);
    for (const p of ["/modelos/modelo-111.md", "/modelos/modelo-115.md", "/tarifa-plana-autonomos.md"]) {
      const md = await request.get(p);
      expect(md.status(), p).toBe(200);
      expect(md.headers()["content-type"]).toContain("text/markdown");
    }
    const llms = await (await request.get("/llms.txt")).text();
    for (const p of ["/modelos/modelo-111/", "/modelos/modelo-115/", "/tarifa-plana-autonomos/"]) expect(llms).toContain(p);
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

  test("111 y tarifa plana: mismo resultado por REST y MCP", async ({ request }) => {
    const cases = [
      { rest: "modelo-111", mcp: "calculate_model_111", args: { quarter: 2, employeesCount: 1, employeesPaid: 3000, employeesWithheld: 300, professionalsCount: 1, professionalsPaidGeneral: 1500 } },
      { rest: "modelo-115", mcp: "calculate_model_115", args: { quarter: 3, monthlyRent: 1200 } },
      { rest: "modelo-131", mcp: "calculate_model_131", args: { quarter: 2, netIncome: 18000, employeeUnits: 0.5, previousYearNetIncome: 8000 } },
      { rest: "flat-rate", mcp: "check_flat_rate", args: { timeWithoutAlta: "2_to_3y", expectedNetIncome: 12000 } },
    ];
    for (const c of cases) {
      const rest = await (await request.post(`/api/v1/tools/${c.rest}`, { data: c.args })).json();
      const mcp = await (
        await request.post("/api/mcp", {
          headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-11-25" },
          data: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: c.mcp, arguments: c.args } },
        })
      ).json();
      expect(mcp.result.structuredContent.calculationId, c.rest).toBe(rest.calculationId);
      expect(mcp.result.structuredContent.result, c.rest).toEqual(rest.result);
    }
  });

  test("131 y 036: REST, Markdown, llms.txt y server card", async ({ request }) => {
    // 3 % de 18.000 € = 540 €, menos 100 € de minoración (rendimiento del año anterior de 8.000 €).
    const m131 = await (await request.post("/api/v1/tools/modelo-131", { data: { quarter: 2, netIncome: 18000, employeeUnits: 0.5, previousYearNetIncome: 8000 } })).json();
    expect(m131.result.amountToPay).toBe(440);
    expect(m131.result.rate).toBe(3);
    expect(m131.engineVersion).toBe("0.14.0");
    expect(m131.sources.map((s: { id: string }) => s.id)).toEqual(expect.arrayContaining(["AEAT_131", "RIRPF"]));
    // Un resultado negativo en el 4T se presenta como negativa.
    const neg = await (await request.post("/api/v1/tools/modelo-131", { data: { quarter: 4, netIncome: 3000, employeeUnits: 0, previousYearNetIncome: 5000 } })).json();
    expect(neg.result.declarationType).toBe("negativa");
    expect((await request.post("/api/v1/tools/modelo-131", { data: { quarter: 5 } })).status()).toBe(400);
    expect((await request.post("/api/v1/tools/modelo-131", { data: { quarter: 1, netIncome: -5 } })).status()).toBe(400);
    for (const p of ["/modelos/modelo-131.md", "/modelos/modelo-036.md"]) {
      const md = await request.get(p);
      expect(md.status(), p).toBe(200);
      expect(md.headers()["content-type"]).toContain("text/markdown");
    }
    expect(await (await request.get("/modelos/modelo-036.md")).text()).toContain("# Modelo 036: declaración censal de alta, modificación y baja");
    const llms = await (await request.get("/llms.txt")).text();
    for (const p of ["/modelos/modelo-131/", "/modelos/modelo-036/"]) expect(llms).toContain(p);
    const card = await (await request.get("/.well-known/mcp/server-card.json")).json();
    expect(card.tools.map((t: { name: string }) => t.name)).toContain("calculate_model_131");
  });

  test("La Palma en 130, 111 y 115 por REST y MCP (DA 57.ª LIRPF)", async ({ request }) => {
    const cases = [
      { rest: "modelo-130", mcp: "calculate_model_130", args: { quarter: 3, cumulativeIncome: 18000, cumulativeExpenses: 5000, previousYearNetIncome: 15000, laPalma: true }, check: (r: { amountToPay: number; rate: number }) => [r.amountToPay, r.rate], expected: [1040, 8] },
      { rest: "modelo-111", mcp: "calculate_model_111", args: { quarter: 4, professionalsCount: 1, professionalsPaidGeneral: 2000, laPalma: true }, check: (r: { boxes: Record<string, number> }) => [r.boxes["09"]], expected: [120] },
      { rest: "modelo-115", mcp: "calculate_model_115", args: { quarter: 4, monthlyRent: 800, laPalma: true }, check: (r: { amountToPay: number }) => [r.amountToPay], expected: [182.4] },
    ];
    for (const c of cases) {
      const rest = await (await request.post(`/api/v1/tools/${c.rest}`, { data: c.args })).json();
      expect(rest.engineVersion).toBe("0.14.0");
      expect(c.check(rest.result), c.rest).toEqual(c.expected);
      expect(rest.sources.some((s: { id: string; reference?: string }) => s.id === "LIRPF" && (s.reference ?? "").includes("57")), c.rest).toBe(true);
      const mcp = await (
        await request.post("/api/mcp", {
          headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-11-25" },
          data: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: c.mcp, arguments: c.args } },
        })
      ).json();
      expect(mcp.result.structuredContent.calculationId, c.rest).toBe(rest.calculationId);
    }
    // Fuera de la ventana no se aplica y avisa; con datos incoherentes responde 400.
    const early = await (await request.post("/api/v1/tools/modelo-130", { data: { quarter: 1, cumulativeIncome: 18000, cumulativeExpenses: 5000, laPalma: true } })).json();
    expect(early.result.rate).toBe(20);
    expect(early.warnings.join(" ")).toContain("La Palma");
    expect((await request.post("/api/v1/tools/modelo-111", { data: { quarter: 3, laPalma: true, professionalsPaidGeneral: 100, generalPaidBeforeLaPalma: 200 } })).status()).toBe(400);
    expect((await request.post("/api/v1/tools/modelo-115", { data: { quarter: 3, monthlyRent: 800, laPalma: true, monthsInQuarter: 1, monthsPaidBeforeLaPalma: 2 } })).status()).toBe(400);
  });

  test("111 y tarifa plana rechazan datos no válidos con un 400", async ({ request }) => {
    const bad111 = await request.post("/api/v1/tools/modelo-111", { data: { quarter: 1, employeesCount: 1, employeesPaid: 100, employeesWithheld: 200 } });
    expect(bad111.status()).toBe(400);
    expect((await request.post("/api/v1/tools/modelo-111", { data: { quarter: 5 } })).status()).toBe(400);
    expect((await request.post("/api/v1/tools/modelo-115", { data: { quarter: 1, monthlyRent: -10 } })).status()).toBe(400);
    expect((await request.post("/api/v1/tools/flat-rate", { data: { timeWithoutAlta: "hace_poco" } })).status()).toBe(400);
    expect((await request.post("/api/v1/tools/flat-rate", { data: { expectedNetIncome: -5 } })).status()).toBe(400);
  });

  test("la meta description de /herramientas/ sale del catálogo y no pasa de 155 caracteres", async ({ page }) => {
    await page.goto("/herramientas/");
    const meta = await page.locator('meta[name="description"]').getAttribute("content");
    expect(meta!.length).toBeLessThanOrEqual(155);
    expect(meta).toContain("tarifa plana");
  });

  test("robots.txt: fuera de producción sigue cerrado", async ({ request }) => {
    const txt = await (await request.get("/robots.txt")).text();
    expect(txt).toMatch(/^Disallow: \/$/m);
    expect(txt).not.toMatch(/^Allow: \/$/m);
  });

  test("sitemap con las páginas nuevas", async ({ request }) => {
    const xml = await (await request.get("/sitemap.xml")).text();
    for (const p of ["/modelos/", "/modelos/modelo-303/", "/modelos/modelo-111/", "/modelos/modelo-115/", "/modelos/modelo-131/", "/modelos/modelo-036/", "/tarifa-plana-autonomos/", "/calculadora-factura/", "/alta-autonomo/", "/baja-autonomo/"]) expect(xml).toContain(p);
  });
});

test.describe("Accesibilidad de las páginas nuevas (WCAG 2.2 AA)", () => {
  for (const path of ["/calculadora-factura/", "/modelos/", "/modelos/modelo-303/", "/modelos/modelo-390/", "/modelos/modelo-347/", "/modelos/modelo-111/", "/modelos/modelo-115/", "/modelos/modelo-131/", "/modelos/modelo-036/", "/tarifa-plana-autonomos/", "/calendario-fiscal/", "/alta-autonomo/", "/baja-autonomo/", "/developers/"]) {
    test(`sin violaciones graves en ${path}`, async ({ page }) => {
      await page.goto(path);
      const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
      const serious = r.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
      expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(" | ")}`)).toEqual([]);
    });
  }
});
