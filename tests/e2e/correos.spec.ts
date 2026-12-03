import { expect, test } from "@playwright/test";

/**
 * Plantillas de correo (vista previa sin sesión, UI_PREVIEW=1): se pintan con el título, el botón y el pie, y a 375 px de ancho
 * nada desborda (ni el botón, ni la ficha, ni el enlace largo de las plantillas de Supabase). El contenido, el escape y el
 * envío se prueban en tests/unit/email-*.test.ts (nada se envía).
 */
const APP = ["welcome", "login_alert", "password_changed", "mfa_enabled", "mfa_disabled", "verifactu_certificate_saved", "verifactu_certificate_removed", "auth_signup", "auth_recovery"];
const AUTH = ["confirmation", "recovery", "magic_link", "email_change", "invite", "reauthentication"].map((n) => `auth-${n}`);

test.describe("Plantillas de correo", () => {
  test.use({ viewport: { width: 375, height: 800 } });

  for (const tipo of [...APP, ...AUTH]) {
    test(`${tipo}: se pinta y no desborda a 375 px`, async ({ page }) => {
      const res = await page.goto(`/vista-previa/correos/${tipo}/`);
      expect(res?.status()).toBe(200);
      await expect(page.locator("h1")).toBeVisible();
      await expect(page.locator(".afd-brand")).toHaveText("Asesoría Fiscal Digital");
      await expect(page.locator(".afd-footer a[href^='mailto:']")).toHaveText("comercial@asesoriafiscaldigital.es");
      if (tipo !== "auth-reauthentication") {
        const button = page.locator("a.afd-button");
        await expect(button).toBeVisible();
        const box = await button.boundingBox();
        expect(box!.x).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width).toBeLessThanOrEqual(375);
      }
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow).toBeLessThanOrEqual(0);
      // El preheader existe pero no se ve.
      expect(await page.locator("body > div").first().isVisible()).toBe(false);
    });
  }

  test("texto plano y tipos desconocidos", async ({ request }) => {
    const text = await request.get("/vista-previa/correos/login_alert/?formato=texto");
    expect(text.status()).toBe(200);
    expect(text.headers()["content-type"]).toContain("text/plain");
    expect(await text.text()).toContain("Nuevo inicio de sesión");
    expect((await request.get("/vista-previa/correos/marketing/")).status()).toBe(404);
  });
});
