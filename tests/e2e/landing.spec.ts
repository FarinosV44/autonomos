import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test.describe("Landing", () => {
  test("tiene un solo h1, el título y la descripción dentro de los límites de buscadores", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    const title = await page.title();
    expect(title.length).toBeLessThanOrEqual(60);
    expect(title).toContain("autónomos y pymes");
    const description = await page.locator('meta[name="description"]').getAttribute("content");
    expect(description!.length).toBeLessThanOrEqual(155);
    // JSON-LD existente: Organization, WebSite y FAQPage.
    const ld = (await page.locator('script[type="application/ld+json"]').allTextContents()).join(" ");
    for (const t of ["Organization", "WebSite", "FAQPage"]) expect(ld).toContain(t);
  });


  test("el reparto de la factura sale ya calculado y el motor fiscal solo se descarga al mover el control", async ({ page }) => {
    const scripts: string[] = [];
    page.on("response", (r) => {
      if (r.url().includes("/_next/static/chunks/") && r.url().endsWith(".js")) scripts.push(r.url());
    });
    await page.goto("/");
    const section = page.locator("section[aria-labelledby=h-reparto]");
    const mine = section.locator("dl dd").first();
    // HTML inicial (sin motor en el navegador): 3.000 €/mes en Madrid.
    const before = await mine.textContent();
    expect(before).toMatch(/\d/);
    await page.waitForLoadState("networkidle");
    const engineBefore = scripts.length;
    // Ningún trozo de JS inicial incluye el motor: se cargan al interactuar.
    const slider = section.getByRole("slider");
    await slider.focus();
    await slider.press("End");
    await expect(mine).not.toHaveText(before!);
    expect(scripts.length).toBeGreaterThan(engineBefore);
  });

  test("el hero enseña las funciones con ticks, sin desbordar en móvil", async ({ page }) => {
    await page.goto("/");
    const list = page.getByTestId("hero-benefits");
    await expect(list.getByRole("listitem")).toHaveCount(6);
    await expect(list).toContainText("Modelos listos");
    const overflow = await list.evaluate((el) => el.scrollWidth > el.clientWidth + 1);
    expect(overflow).toBe(false);
  });

  test("el hero trae el formulario rápido de consulta: valida sin enviar y no desborda en móvil", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto("/");
    const form = page.getByTestId("quick-advisory");
    await expect(form.getByText("¿Hablamos de tu caso?")).toBeVisible();
    await expect(form.getByLabel("Qué necesitas")).toBeVisible();
    await form.getByRole("button", { name: "Pedir mi consulta gratis" }).click();
    // Vacío: avisa y lleva el foco al primer campo con error; no se envía nada.
    await expect(form.getByText("Revisa los campos marcados antes de enviar.")).toBeVisible();
    await expect(form.getByLabel("Nombre", { exact: true })).toBeFocused();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    expect(overflow).toBe(false);
    const results = await new AxeBuilder({ page }).include('[data-testid="quick-advisory"]').analyze();
    expect(results.violations).toEqual([]);
  });

  test("con sesión iniciada la cabecera ofrece «Ir a mi panel»; sin ella, Entrar y Empezar gratis", async ({ page, context, baseURL }) => {
    await page.goto("/");
    const banner = page.getByRole("banner");
    await expect(banner.getByRole("link", { name: "Empezar gratis" })).toBeVisible();
    await expect(banner.getByTestId("header-panel")).toHaveCount(0);
    // Solo la presencia de la cookie: el contenido no se lee y /app/ sigue validando la sesión en el servidor.
    await context.addCookies([{ name: "sb-prueba-auth-token", value: "x", url: baseURL! }]);
    await page.reload();
    await expect(banner.getByTestId("header-panel")).toHaveAttribute("href", "/app/");
    await expect(banner.getByRole("link", { name: "Empezar gratis" })).toHaveCount(0);
  });

  test("con sesión, la cabecera muestra tu inicial y tu plan junto a «Ir a mi panel» (sin el correo)", async ({ page, context, baseURL, isMobile }) => {
    await page.route("**/api/cuenta/cabecera", (r) => r.fulfill({ json: { signedIn: true, initial: "A", plan: "Gratis", free: true } }));
    await context.addCookies([{ name: "sb-prueba-auth-token", value: "x", url: baseURL! }]);
    await page.goto("/");
    const link = page.getByRole("banner").getByTestId("header-panel");
    await expect(link).toHaveAccessibleName("Ir a mi panel (plan Gratis)");
    if (!isMobile) {
      await expect(link.getByTestId("header-account")).toContainText("A");
      await expect(link.getByTestId("header-account")).toContainText("Gratis");
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)).toBe(false);
  });

  test("el resumen de cabecera exige sesión y nunca se cachea", async ({ request }) => {
    const r = await request.get("/api/cuenta/cabecera");
    expect(r.status()).toBe(401);
    expect(r.headers()["cache-control"]).toContain("no-store");
  });

  test("las imágenes de la landing cargan y tienen texto alternativo descriptivo", async ({ page }) => {
    await page.goto("/");
    const imgs = page.locator("main img");
    // Las que están bajo el pliegue son perezosas: se recorre la página para que carguen.
    await page.evaluate(async () => {
      for (let y = 0; y < document.body.scrollHeight; y += 600) {
        window.scrollTo(0, y);
        await new Promise((r) => setTimeout(r, 50));
      }
    });
    const n = await imgs.count();
    // La foto del hero se sustituyó por el formulario rápido de consulta: quedan las de las secciones.
    expect(n).toBeGreaterThanOrEqual(2);
    for (let i = 0; i < n; i++) {
      const img = imgs.nth(i);
      expect((await img.getAttribute("alt"))!.length).toBeGreaterThan(20);
      await expect.poll(async () => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
    }
  });

  test("«¿Cuál es tu situación?» cambia las tareas y enlaza solo páginas que existen", async ({ page, request }) => {
    await page.goto("/");
    const section = page.locator("#situacion");
    await expect(section.getByRole("heading", { level: 2, name: "¿Cuál es tu situación?" })).toBeVisible();
    await section.getByRole("radio", { name: /Tengo empleados/ }).check({ force: true });
    const panel = section.getByRole("region", { name: "Tengo empleados" });
    await expect(panel).toBeVisible();
    await expect(panel).toContainText("Retenciones de trabajadores y profesionales");
    await expect(section.getByRole("region", { name: "Estoy empezando como autónomo" })).toBeHidden();
    // Teclado: las flechas mueven la selección entre situaciones.
    await section.getByRole("radio", { name: /Tengo empleados/ }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(section.getByRole("region", { name: /Tengo una SL/ })).toBeVisible();
    // Ningún enlace de los paneles da 404.
    const hrefs = await section.locator("section a[href^='/']").evaluateAll((as) => [...new Set(as.map((a) => (a as HTMLAnchorElement).getAttribute("href")!))]);
    expect(hrefs.length).toBeGreaterThan(5);
    for (const h of hrefs) expect((await request.get(h)).status(), h).toBeLessThan(400);
  });

  test("el precio asequible sale de los planes: gratis y plan Digital", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 2, name: /cabe en tu mes/ })).toBeVisible();
    await expect(page.getByText("planes desde 9,90 € al mes")).toBeVisible();
    await expect(page.getByRole("link", { name: /Comparar planes/ })).toHaveAttribute("href", "/precios/");
  });

  test("la portada no anuncia nada «Próximamente»: solo funciones disponibles", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Lo que llega después" })).toHaveCount(0);
    await expect(page.locator("main .etiqueta-proximamente")).toHaveCount(0);
    // Los libros registro y la guía de gastos deducibles ya existen: se presentan como disponibles y enlazan el pilar.
    const libros = page.getByRole("heading", { name: "Libros registro y gastos deducibles" }).locator("xpath=..");
    await expect(libros.getByText("Disponible hoy")).toBeVisible();
    await expect(libros.getByRole("link", { name: /guía de gastos deducibles/ })).toHaveAttribute("href", "/gastos-deducibles-autonomos/");
  });

  test("los modelos 111, 115, 131 y 036 se enlazan a sus páginas", async ({ page, request }) => {
    await page.goto("/");
    const models = page.getByRole("list", { name: "Modelos" });
    for (const href of ["/modelos/modelo-111/", "/modelos/modelo-115/", "/modelos/modelo-131/", "/modelos/modelo-036/"]) {
      await expect(models.locator(`a[href="${href}"]`)).toHaveCount(1);
      expect((await request.get(href)).status(), href).toBe(200);
    }
  });

  test("la home no inventa testimonios, valoraciones ni logotipos de clientes", async ({ page }) => {
    await page.goto("/");
    const text = (await page.locator("main").innerText()).toLowerCase();
    for (const banned of ["★", "valoración media", "clientes satisfechos", "+10.000", "confían en nosotros"]) expect(text).not.toContain(banned);
  });
});

test.describe("Cabecera", () => {
  test("escritorio: barra de contacto con teléfono, WhatsApp y correo, y menú «Más» accesible", async ({ page, isMobile }) => {
    test.skip(isMobile, "solo escritorio");
    await page.goto("/");
    const bar = page.locator("header").first().locator("xpath=preceding-sibling::div[1]");
    await expect(bar.getByRole("link", { name: /960 382 362/ })).toHaveAttribute("href", "tel:+34960382362");
    await expect(bar.getByRole("link", { name: /WhatsApp/ })).toHaveAttribute("href", /^https:\/\/wa\.me\/34687128139/);
    await expect(bar.getByRole("link", { name: /comercial@asesoriafiscaldigital.es/ })).toHaveAttribute("href", "mailto:comercial@asesoriafiscaldigital.es");

    const more = page.getByRole("button", { name: "Más" });
    await expect(more).toHaveAttribute("aria-expanded", "false");
    await more.click();
    await expect(more).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByRole("link", { name: /Alta de autónomo/ }).first()).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(more).toHaveAttribute("aria-expanded", "false");
    await expect(more).toBeFocused();
  });

  test("las rutas protegidas por la CSP se enlazan con <a> simple y la cabecera es pegajosa", async ({ page }) => {
    await page.goto("/");
    // Con <a> simple no hay prefetch RSC: tras cargar no se ha pedido ?_rsc= de estas rutas.
    const rsc: string[] = [];
    page.on("request", (r) => /\/(acceso|registro|precios|app)\/\?_rsc=/.test(r.url()) && rsc.push(r.url()));
    await page.evaluate(() => window.scrollTo(0, 600));
    await page.waitForTimeout(500);
    expect(rsc).toEqual([]);
    for (const href of ["/acceso/", "/registro/", "/precios/"]) await expect(page.locator(`header a[href="${href}"]`).first()).toBeAttached();
    const top = await page.locator("header").first().evaluate((el) => Math.round(el.getBoundingClientRect().top));
    expect(top).toBe(0);
  });

  test("móvil: el menú son exactamente las cuatro entradas de siempre; la barra de contacto va aparte, fija abajo", async ({ page, isMobile }) => {
    test.skip(!isMobile, "solo móvil");
    await page.goto("/");
    const nav = page.getByRole("navigation", { name: "Principal móvil" });
    await expect(nav.getByRole("link")).toHaveText(["Calculadoras", "Calendario", "Precios", "Integraciones IA"]);
    await expect(page.getByRole("navigation", { name: "Contacto rápido" }).getByRole("link", { name: /^WhatsApp/ })).toBeVisible();
  });

  for (const width of [1024, 1280]) {
    test(`escritorio ${width}px: la barra principal cabe en una línea sin desbordar`, async ({ page, isMobile }) => {
      test.skip(isMobile, "solo escritorio");
      await page.setViewportSize({ width, height: 800 });
      await page.goto("/");
      const header = page.locator("header").first();
      expect(await header.evaluate((el) => el.getBoundingClientRect().height)).toBeLessThan(110);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await page.getByRole("button", { name: "Más" }).click();
      const panel = page.locator("header button[aria-controls] + div");
      const box = (await panel.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    });
  }
});

test.describe("Formulario de contacto", () => {
  test("valida en línea, enlaza cada error con su campo y prepara el mensaje", async ({ page }) => {
    await page.goto("/contacto/");
    const form = page.getByRole("form", { name: "Preparar un mensaje" });
    await form.getByRole("button", { name: "Enviar por WhatsApp" }).click();
    const name = form.getByLabel("Nombre");
    await expect(name).toHaveAttribute("aria-invalid", "true");
    await expect(name).toBeFocused();
    await expect(form.getByText("Dinos cómo te llamas.")).toBeVisible();
    const describedBy = await name.getAttribute("aria-describedby");
    await expect(page.locator(`#${describedBy}`)).toContainText("Dinos cómo te llamas");
    await expect(form.getByRole("alert")).toContainText("Revisa los campos marcados");

    await name.fill("Marta");
    await form.getByLabel("Correo electrónico").fill("marta@");
    await form.getByLabel("Correo electrónico").blur();
    await expect(form.getByText(/formato nombre@dominio/)).toBeVisible();
    await form.getByLabel("Correo electrónico").fill("marta@example.com");
    await form.getByLabel("Tema").selectOption("planes");
    await form.getByLabel("Mensaje").fill("Quiero saber qué incluye el plan Digital.");

    // Sin red externa: wa.me se responde en local (y así el test no depende de la redirección de WhatsApp).
    await page.context().route("https://wa.me/**", (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<title>WhatsApp</title>" }));
    const popup = page.waitForEvent("popup");
    await form.getByRole("button", { name: "Enviar por WhatsApp" }).click();
    const wa = await popup;
    expect(wa.url()).toMatch(/^https:\/\/wa\.me\/34687128139/);
    expect(decodeURIComponent(wa.url())).toContain("Quiero saber qué incluye el plan Digital.");
    await expect(page.getByRole("status")).toContainText("Mensaje preparado");
  });
});

test.describe("Accesibilidad de las pantallas rediseñadas (WCAG 2.2 AA)", () => {
  for (const path of ["/acceso/", "/registro/", "/recuperar/", "/modelos/", "/herramientas/"]) {
    test(`sin violaciones graves en ${path}`, async ({ page }) => {
      await page.goto(path);
      const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
      const serious = r.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
      expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(" | ")}`)).toEqual([]);
    });
  }

  test("con el menú «Más» abierto y la situación elegida tampoco hay violaciones", async ({ page, isMobile }) => {
    await page.goto("/");
    if (!isMobile) await page.getByRole("button", { name: "Más" }).click();
    await page.locator("#situacion").getByRole("radio", { name: /local/ }).check({ force: true });
    const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
    expect(r.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id)).toEqual([]);
  });
});

test("con movimiento reducido no hay animaciones de entrada", async ({ browser }) => {
  const ctx = await browser.newContext({ reducedMotion: "reduce" });
  const page = await ctx.newPage();
  await page.goto("/");
  const ms = await page.locator("h1").locator("xpath=..").evaluate((el) => parseFloat(getComputedStyle(el).animationDuration) * 1000);
  expect(ms).toBeLessThan(1);
  await ctx.close();
});
