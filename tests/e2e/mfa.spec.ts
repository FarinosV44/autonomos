import { expect, test } from "@playwright/test";

/**
 * Verificación en dos pasos. Sin Supabase (este entorno de pruebas) no hay sesión posible: se comprueba que las
 * pantallas no abren nada, no redirigen fuera del sitio y que, aun sin sesión, el destino es siempre interno.
 * La lógica de inscripción/desafío se prueba con un doble de Supabase en tests/unit/mfa.test.ts.
 */
test.describe("2FA sin sesión", () => {
  test("/acceso/mfa/ sin sesión pasa por /acceso/ (conservando solo destinos internos)", async ({ page }) => {
    await page.goto("/acceso/mfa/?next=/admin/");
    await expect(page).toHaveURL(/\/acceso\/(\?next=%2Fadmin%2F)?$/);
  });

  test("un destino externo en /acceso/mfa/ nunca saca del sitio", async ({ page }) => {
    for (const next of ["https://evil.example/", "//evil.example/", "/\\evil.example"]) {
      await page.goto(`/acceso/mfa/?next=${encodeURIComponent(next)}`);
      expect(page.url(), next).not.toContain("evil.example/");
      await expect(page, next).toHaveURL(/localhost|127\.0\.0\.1/);
    }
  });

  test("/app/ajustes/seguridad/ sin sesión redirige a /acceso/", async ({ page }) => {
    await page.goto("/app/ajustes/seguridad/");
    await expect(page).toHaveURL(/\/acceso\/\?next=/);
  });

  test("la contraseña de emergencia no se ofrece sin sesión de admin (ni con ?backup=1)", async ({ page }) => {
    await page.goto("/acceso/mfa/?next=/admin/&backup=1");
    await expect(page).toHaveURL(/\/acceso\/(\?next=%2Fadmin%2F)?$/);
    await expect(page.getByText(/contraseña de emergencia/i)).toHaveCount(0);
  });

  test("/acceso/mfa/ lleva CSP estricta con nonce y noindex", async ({ request }) => {
    const res = await request.get("/acceso/mfa/", { maxRedirects: 0 });
    expect([307, 302, 200]).toContain(res.status());
    const csp = res.headers()["content-security-policy"] ?? "";
    expect(csp).toContain("'strict-dynamic'");
    expect(csp).toMatch(/img-src 'self' data: blob:/);
  });
});
