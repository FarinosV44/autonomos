import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

/**
 * Panel «Cortesía» de la ficha de usuario del backoffice. No hay forma legítima de entrar como admin en el e2e (sin Supabase), así que se
 * revisa su interfaz en /vista-previa/cortesia/ (solo con UI_PREVIEW=1, datos de ejemplo y acciones vacías): lo que se muestra, que no hay
 * desbordes, que es accesible y que el motivo es obligatorio en el propio HTML. La lógica (validación, fechas, auditoría, guarda con aal2)
 * está en tests/unit/admin-courtesy.test.ts.
 */
test.describe("Panel de cortesía (vista previa)", () => {
  test.skip(Boolean(process.env.E2E_BASE_URL), "La vista previa solo existe en el servidor de pruebas (UI_PREVIEW=1).");

  test("con cortesía activa: plan, fin, motivo y quién la dio; aviso de suscripción y de ampliación", async ({ page }) => {
    const res = await page.goto("/vista-previa/cortesia/?estado=activa");
    expect(res?.status()).toBe(200);
    const cur = page.getByTestId("courtesy-current");
    await expect(cur).toContainText("Activa");
    await expect(cur).toContainText("Pro");
    await expect(cur).toContainText("10/02/2027");
    await expect(cur).toContainText("Cliente piloto del despacho");
    await expect(cur).toContainText("admin@asesoriafiscaldigital.es");
    await expect(page.getByTestId("courtesy-effective")).toContainText("Cortesía hasta el 10/02/2027");
    await expect(page.getByText("Ya tiene una suscripción de pago activa (Digital)")).toBeVisible();
    await expect(page.getByText("SUMAN desde esa fecha, no desde hoy")).toBeVisible();
    // el atajo de 3 meses suma desde el fin vigente (10/02/2027 + 3 meses)
    await expect(page.getByText("3 meses").first()).toContainText("10/05/2027");
    await expect(page.getByText("Stripe", { exact: false }).first()).toBeVisible();
    await expect(page.getByTestId("courtesy-purchases")).toContainText("Cortesía");
  });

  test("sin cortesía: sin formulario de retirar; con cortesía caducada lo dice", async ({ page }) => {
    await page.goto("/vista-previa/cortesia/?estado=ninguna");
    await expect(page.getByTestId("courtesy-current")).toContainText("Sin cortesía");
    await expect(page.getByTestId("courtesy-revoke-form")).toHaveCount(0);
    await expect(page.getByText("El motivo es obligatorio")).toBeVisible();
    await page.goto("/vista-previa/cortesia/?estado=caducada");
    await expect(page.getByTestId("courtesy-current")).toContainText("Caducada el 10/11/2026");
    await expect(page.getByTestId("courtesy-revoke-form")).toBeVisible();
  });

  test("el motivo y la confirmación son obligatorios en el formulario", async ({ page }) => {
    await page.goto("/vista-previa/cortesia/?estado=ninguna");
    const form = page.getByTestId("courtesy-grant-form");
    await expect(form.getByLabel(/Motivo/)).toHaveAttribute("required", "");
    await expect(form.getByLabel(/Motivo/)).toHaveAttribute("minlength", "3");
    await expect(form.getByRole("checkbox", { name: /Confirmo dar el plan elegido gratis/ })).toHaveAttribute("required", "");
    await expect(page.getByTestId("courtesy-gift-form").getByLabel(/Motivo/)).toHaveAttribute("required", "");
  });

  for (const estado of ["activa", "ninguna", "caducada"]) {
    test(`es accesible (WCAG 2.2 AA) y no desborda (${estado})`, async ({ page }) => {
      await page.goto(`/vista-previa/cortesia/?estado=${estado}`);
      await expect(page.locator("meta[name=robots]")).toHaveAttribute("content", /noindex/);
      const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
      const serious = r.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
      expect(serious.map((v) => v.id + ": " + v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(" | "))).toEqual([]);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow).toBeLessThanOrEqual(0);
    });
  }
});
