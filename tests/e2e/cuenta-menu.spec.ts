import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const AXE = ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"];

/** Bloque de cuenta del menú (vista previa sin sesión): plan bajo el correo, alineados, y «Cerrar sesión» aparte. */
test.describe("Bloque de cuenta del menú", () => {
  test("la píldora del plan y el correo van alineados, nada desborda y «Cerrar sesión» ocupa su fila", async ({ page }) => {
    await page.goto("/vista-previa/cuenta/");
    const cards = page.getByTestId("account-card");
    await expect(cards).toHaveCount(3);
    for (let i = 0; i < 3; i++) {
      const card = cards.nth(i);
      const email = await card.locator("p").first().boundingBox();
      const pill = await card.getByTestId("plan-pill").boundingBox();
      const button = await card.getByRole("button", { name: "Cerrar sesión" }).boundingBox();
      const box = await card.boundingBox();
      // Mismo borde izquierdo para correo y plan; la píldora no se sale de la tarjeta.
      expect(Math.abs(email!.x - pill!.x)).toBeLessThanOrEqual(1);
      expect(pill!.x + pill!.width).toBeLessThanOrEqual(box!.x + box!.width);
      // El botón va debajo de todo y a lo ancho.
      expect(button!.y).toBeGreaterThan(pill!.y + pill!.height);
      expect(button!.width).toBeGreaterThan(box!.width * 0.8);
      expect(await card.evaluate((el) => el.scrollWidth > el.clientWidth + 1)).toBe(false);
    }
    await expect(cards.nth(2).getByTestId("plan-pill")).toHaveAttribute("title", "Profesional · cortesía");
    const r = await new AxeBuilder({ page }).include("main").withTags(AXE).analyze();
    expect(r.violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
  });
});
