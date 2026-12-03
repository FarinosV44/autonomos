import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const AXE = ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"];

test.describe("Menú del panel en móvil", () => {
  test.use({ viewport: { width: 390, height: 760 }, hasTouch: true, isMobile: true });

  test("ocupa toda la pantalla con su barra fija (logo y cerrar); deslizar desde arriba no mueve nada", async ({ page }) => {
    await page.goto("/vista-previa/menu-movil/");
    await page.getByRole("button", { name: /Cerrar|Menú|Inicio|Panel/ }).first().click();
    const menu = page.getByTestId("mobile-menu");
    await expect(menu).toBeVisible();
    const close = menu.getByRole("button", { name: "Cerrar" });
    await expect(close).toBeFocused();
    const before = await menu.boundingBox();
    const closeBefore = await close.boundingBox();
    // Deslizar desde el logo hacia arriba y hacia abajo (como el gesto que descolocaba la cabecera).
    const logo = menu.getByRole("link", { name: /ir a la página principal/ });
    const lb = (await logo.boundingBox())!;
    await page.mouse.move(lb.x + 10, lb.y + 10);
    await page.mouse.wheel(0, 600);
    await page.mouse.wheel(0, -600);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    // Aunque la página de debajo se desplazara (p. ej. el rebote de iOS), el menú y su barra no se mueven.
    await page.evaluate(() => window.scrollTo(0, 400));
    expect(await menu.boundingBox()).toEqual(before);
    expect(await close.boundingBox()).toEqual(closeBefore);
    expect(before!.y).toBe(0);
    expect(before!.height).toBeGreaterThanOrEqual(759);
    const r = await new AxeBuilder({ page }).include("[data-testid=mobile-menu]").withTags(AXE).analyze();
    expect(r.violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
  });
});
