import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * Puerta al servicio profesional desde las páginas gratuitas: bloque «¿Prefieres que lo revise un asesor?» tras el
 * resultado de las calculadoras y al final de las guías, y barra de contacto fija solo en móvil.
 */
const axe = async (page: Page) => {
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  return r.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(" | ")}`);
};

test.describe("Bloque de asesor", () => {
  test("calculadora: tras el resultado, con servicio contextual, teléfono y WhatsApp", async ({ page }) => {
    await page.goto("/modelos/modelo-130/");
    const cta = page.getByTestId("advisor-cta");
    await expect(cta).toBeVisible();
    await expect(cta.getByText("¿Prefieres que lo revise un asesor?")).toBeVisible();
    await expect(cta.getByTestId("advisor-cta-request")).toHaveAttribute("href", "/con-asesor/?servicio=trimestrales#solicitud");
    await expect(cta.getByRole("link", { name: /960 382 362/ })).toHaveAttribute("href", "tel:+34960382362");
    await expect(cta.getByRole("link", { name: /WhatsApp/ })).toHaveAttribute("href", /^https:\/\/wa\.me\/34687128139/);
    await expect(cta).toContainText("39,90");
    // Va después del área de resultados: debajo del propio formulario de la calculadora.
    const calc = await page.getByRole("heading", { level: 1 }).boundingBox();
    const box = await cta.boundingBox();
    expect(box!.y).toBeGreaterThan(calc!.y);
  });

  test("guía: al final, con el servicio de la guía preseleccionado", async ({ page }) => {
    await page.goto("/alta-autonomo/");
    const cta = page.getByTestId("advisor-cta");
    await expect(cta).toBeVisible();
    await expect(cta.getByTestId("advisor-cta-request")).toHaveAttribute("href", "/con-asesor/?servicio=alta-autonomo#solicitud");
  });

  test("el enlace lleva al formulario con el servicio elegido", async ({ page }) => {
    await page.goto("/con-asesor/?servicio=trimestrales#solicitud");
    await expect(page.getByLabel("Servicio", { exact: true })).toHaveValue("trimestrales");
    await expect(page.getByTestId("free-consultation")).toContainText("Primera consulta de 15 minutos gratis");
    await expect(page.getByTestId("advisory-facts")).toContainText("Sin permanencia");
    await expect(page.getByTestId("advisory-facts")).toContainText("24 horas laborables");
    await expect(page.getByTestId("advisory-facts")).toContainText("39,90");
    await expect(page.getByTestId("advisory-facts")).toContainText("89,90");
  });

  test("sin incumplimientos graves de accesibilidad (WCAG 2.2 AA)", async ({ page }) => {
    await page.goto("/modelos/modelo-130/");
    await expect(page.getByTestId("advisor-cta")).toBeVisible();
    expect(await axe(page)).toEqual([]);
  });
});

test.describe("Barra de contacto del móvil", () => {
  test.use({ viewport: { width: 390, height: 760 }, hasTouch: true, isMobile: true });

  test("se ve en móvil con tres acciones y no tapa el final de la página", async ({ page }) => {
    await page.goto("/modelos/modelo-130/");
    const bar = page.getByTestId("mobile-contact-bar");
    await expect(bar).toBeVisible();
    await expect(bar.getByRole("link", { name: /Llamar/ })).toHaveAttribute("href", "tel:+34960382362");
    await expect(bar.getByRole("link", { name: /WhatsApp/ })).toHaveAttribute("href", /^https:\/\/wa\.me\/34687128139/);
    await expect(bar.getByRole("link", { name: "Pedir presupuesto" })).toHaveAttribute("href", "/con-asesor/#solicitud");
    // Con el aviso de cookies abierto, la barra queda por debajo de él (no lo tapa).
    const banner = page.getByRole("region", { name: /cookies/i });
    if (await banner.isVisible().catch(() => false)) {
      const z = await Promise.all([banner, bar].map((l) => l.evaluate((el) => Number(getComputedStyle(el.closest("section") ?? el).zIndex))));
      expect(z[0]).toBeGreaterThan(z[1]);
    }
    // Al final del documento, el pie sigue siendo alcanzable: la barra no lo cubre.
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const footerLast = await page.getByRole("contentinfo").boundingBox();
    const barBox = await bar.boundingBox();
    expect(footerLast!.y + footerLast!.height).toBeLessThanOrEqual(barBox!.y + 1);
  });

  test("no tapa la píldora de resultado de la calculadora", async ({ page }) => {
    await page.goto("/modelos/modelo-130/");
    // El aviso de cookies (z-50) va por encima de todo mientras está abierto: se cierra antes de medir.
    const consent = page.getByRole("button", { name: "Rechazar", exact: true });
    await consent.click({ timeout: 5000 }).catch(() => {}); // aparece tras hidratar; si no sale, no hay nada que cerrar
    await expect(page.getByRole("region", { name: /cookies/i })).toBeHidden();
    const bar = page.getByTestId("mobile-contact-bar");
    const pill = page.locator('a.fixed[href="#resultado"]');
    await expect(bar).toBeVisible();
    await expect(pill).toBeVisible();
    const [p, b] = await Promise.all([pill.boundingBox(), bar.boundingBox()]);
    expect(p!.y + p!.height).toBeLessThanOrEqual(b!.y);
    await pill.click(); // sin «intercepts pointer events»
  });

  test("no aparece en /con-asesor/ ni en el acceso", async ({ page }) => {
    await page.goto("/con-asesor/");
    await expect(page.getByTestId("mobile-contact-bar")).toHaveCount(0);
    await page.goto("/acceso/");
    await expect(page.getByTestId("mobile-contact-bar")).toHaveCount(0);
  });

  test("no aparece en /app/ (redirige al acceso sin sesión)", async ({ page }) => {
    await page.goto("/app/");
    await expect(page.getByTestId("mobile-contact-bar")).toHaveCount(0);
  });

  test("sin incumplimientos graves de accesibilidad con la barra visible", async ({ page }) => {
    await page.goto("/modelos/modelo-130/");
    await expect(page.getByTestId("mobile-contact-bar")).toBeVisible();
    expect(await axe(page)).toEqual([]);
  });
});

test.describe("Barra de contacto en escritorio", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("está oculta desde md", async ({ page }) => {
    await page.goto("/modelos/modelo-130/");
    await expect(page.getByTestId("mobile-contact-bar")).toBeHidden();
  });
});
