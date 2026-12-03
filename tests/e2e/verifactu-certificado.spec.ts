import { expect, test } from "@playwright/test";

/**
 * VERI*FACTU fase 2-A sin sesión (el e2e no tiene Supabase): la página del certificado no se ve y la remisión periódica solo
 * acepta el secreto del cron. La subida, el cifrado, la cadena y la remisión se prueban en tests/unit/verifactu-*.test.ts y
 * rls-verifactu-certificates.test.ts (PGlite y dobles; nada se envía a la AEAT).
 */
test.describe("VERI*FACTU: certificado y remisión sin sesión", () => {
  test("/app/ajustes/verifactu/ sin sesión redirige a /acceso/", async ({ page }) => {
    await page.goto("/app/ajustes/verifactu/");
    await expect(page).toHaveURL(/\/acceso\//);
  });

  test("la remisión exige el secreto del cron: sin él o con uno falso, 401; GET no se admite", async ({ request }) => {
    expect((await request.post("/api/verifactu/remision", { maxRedirects: 0 })).status()).toBe(401);
    expect((await request.post("/api/verifactu/remision", { headers: { authorization: "Bearer " + "x".repeat(40) }, maxRedirects: 0 })).status()).toBe(401);
    expect((await request.get("/api/verifactu/remision", { maxRedirects: 0 })).status()).toBe(405);
  });
});
