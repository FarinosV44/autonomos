import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

/**
 * /precios/: tarjetas de planes con IVA transparente + matriz completa. La regla comprobada aquí es la misma que la unitaria
 * (tests/unit/plan-matrix.test.ts): lo que no existe sale «Próximamente», nunca con tic. /app/plan/ exige sesión de Supabase,
 * que el e2e no tiene: solo se comprueba la frontera.
 */
test.describe("Planes y precios", () => {
  test("cuatro planes con su lema y el IVA desglosado antes de contratar", async ({ page }) => {
    await page.goto("/precios/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Planes y precios");
    const cards = page.locator("[data-plan]");
    await expect(cards).toHaveCount(4);
    for (const lema of ["Entiende tus impuestos", "Controla y gestiona tus impuestos", "Automatiza y optimiza tu fiscalidad", "Delega tus obligaciones fiscales"]) await expect(page.getByText(lema).first()).toBeVisible();
    const digital = page.getByTestId("iva-digital");
    await expect(digital).toContainText("IVA 21 %");
    await expect(digital).toContainText("11,98");
    await expect(page.getByTestId("iva-pro")).toContainText("24,08");
    await expect(page.locator("[data-plan=profesional]")).toContainText("desde");
    await expect(page.getByTestId("advisory-tiers")).toContainText("Esencial");
    await expect(page.getByTestId("advisory-tiers")).toContainText("Avanzado");
    // Cambio de requisito (2026-12-03): Con asesor abierto, con solicitud y hoja de encargo de Praetoria Abogados.
    const pro = page.locator("[data-plan=profesional]");
    await expect(pro.getByText("Bajo encargo", { exact: true })).toBeVisible();
    await expect(pro).not.toContainText("próximamente");
    await expect(pro.getByRole("link", { name: "Solicitar Con asesor" })).toHaveAttribute("href", "/con-asesor/#solicitud");
    await expect(page.locator("main")).not.toContainText(/no está abierto|todavía no está abierto|Aún no está abierto/);
    await expect(page.locator("body")).not.toContainText("Apoyas el desarrollo");
  });

  test("la matriz: solo lo que existe (y el servicio bajo encargo); nada «Próximamente» a la venta", async ({ page, isMobile }) => {
    await page.goto("/precios/");
    const matrix = page.getByTestId("plan-matrix");
    await expect(matrix).toBeVisible();
    const scope = isMobile ? matrix.locator("[data-row-mobile]") : matrix.locator("tr[data-row]");
    expect(await scope.count()).toBeGreaterThan(15);
    await expect(matrix.locator("[data-state=soon]")).toHaveCount(0);
    const row = (id: string) => (isMobile ? matrix.locator(`[data-row-mobile=${id}]`) : matrix.locator(`tr[data-row=${id}]`));
    // Existe: tics y límites.
    await expect(row("calculadoras").locator("[data-state=yes]").first()).toBeVisible();
    await expect(row("libros").locator("[data-state=yes]").first()).toBeVisible();
    await expect(row("simulaciones")).toContainText("5");
    await expect(row("operaciones")).toContainText("20/mes");
    await expect(row("almacenamiento")).toContainText("2 GB");
    // No existe todavía: no se muestra (la lectura con IA solo aparece si está activada en el servidor).
    for (const id of ["buzon", "mcp-privado"]) await expect(row(id), id).toHaveCount(0);
    // La importación documental masiva sí existe (subida en cola, solo Pro): tic en Pro y Con asesor.
    await expect(row("masiva").locator("[data-state=yes]").first()).toBeVisible();
    await expect(row("masiva").locator("[data-state=soon]")).toHaveCount(0);
    // La predicción de tesorería sí existe (motor 0.16.0, /app/tesoreria/): tic en Pro y Con asesor.
    await expect(row("tesoreria").locator("[data-state=yes]").first()).toBeVisible();
    // Amortizaciones sí existe (cuadro por bien, #28): tic en Pro y Con asesor.
    await expect(row("amortizaciones").locator("[data-state=yes]").first()).toBeVisible();
    // La conciliación bancaria sí existe (extractos Norma 43 y CSV, #26): tic en Pro y Con asesor.
    await expect(row("conciliacion").locator("[data-state=yes]").first()).toBeVisible();
    await expect(row("conciliacion").locator("[data-state=soon]")).toHaveCount(0);
    await expect(row("revision")).toContainText("Bajo encargo");
    await expect(row("revision")).not.toContainText("próximamente");
    await expect(row("presentacion").locator("[data-state=yes]")).toHaveCount(0);
  });

  test("escritorio: tabla con cabecera fija; móvil: fichas apiladas sin scroll horizontal", async ({ page, isMobile }) => {
    await page.goto("/precios/");
    if (isMobile) {
      await expect(page.getByTestId("plan-matrix").locator("table")).toBeHidden();
    } else {
      await expect(page.getByRole("table", { name: "Funciones incluidas en cada plan" })).toBeVisible();
      await expect(page.getByTestId("plan-matrix").locator("thead th").first()).toHaveCSS("position", "sticky");
      await page.getByTestId("plan-matrix").scrollIntoViewIfNeeded();
      await page.evaluate(() => window.scrollBy(0, 600));
      const top = await page.getByTestId("plan-matrix").locator("thead th").nth(1).evaluate((el) => el.getBoundingClientRect().top);
      expect(top).toBeGreaterThanOrEqual(0);
      expect(top).toBeLessThan(120);
    }
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test("preguntas frecuentes: IVA, cancelación y fundadores", async ({ page }) => {
    await page.goto("/precios/");
    for (const q of ["¿Los precios llevan IVA?", "¿Puedo cancelar cuando quiera?", "¿Qué es un cliente fundador?"]) {
      const d = page.locator("details", { hasText: q });
      await expect(d).toHaveCount(1);
      await d.locator("summary").click();
      await expect(d).toHaveAttribute("open", "");
    }
  });

  test("sin violaciones graves de accesibilidad (WCAG 2.2 AA) con la matriz", async ({ page }) => {
    await page.goto("/precios/");
    const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
    expect(r.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(" | ")}`)).toEqual([]);
  });

  test("el aviso de que las suscripciones aún no se pagan en línea sigue ahí y no hay botones de contratar", async ({ page }) => {
    await page.goto("/precios/");
    await expect(page.getByText("Las suscripciones de la plataforma todavía no se pagan en línea")).toBeVisible();
    await expect(page.getByRole("link", { name: /^Contratar/ })).toHaveCount(0);
  });
});

test.describe("Plan y suscripción sin sesión", () => {
  for (const path of ["/app/plan/", "/app/plan/?plan=pro", "/app/suscripcion/", "/app/suscripcion/?plan=digital"]) {
    test(`${path} redirige al acceso sin enseñar nada`, async ({ page }) => {
      await page.goto(path);
      await expect(page).toHaveURL(/\/acceso\//);
      await expect(page.locator("body")).not.toContainText("Plan y suscripción");
    });
  }
});
