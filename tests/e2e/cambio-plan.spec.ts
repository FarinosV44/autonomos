import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

/**
 * Cambio de plan con prorrateo e IVA transparente: el e2e no tiene sesión de Supabase ni Stripe. Se comprueba la frontera (sin sesión
 * no se ve la pantalla de confirmación, el cron de conciliación y el webhook rechazan) y el resumen del cambio en
 * /vista-previa/cambio-plan/ (solo con UI_PREVIEW=1): importes con IVA visibles antes de confirmar, bajada sin cobro hoy y bloqueos.
 * El flujo con Stripe simulado se cubre en tests/unit/billing-plan-change.test.ts y stripe-webhook-route.test.ts.
 */
test.describe("Cambio de plan sin sesión", () => {
  test("la pantalla de confirmación redirige al acceso", async ({ page }) => {
    await page.goto("/app/plan/cambiar/?plan=pro&interval=monthly");
    await expect(page).toHaveURL(/\/acceso\//);
  });

  test("el cron de conciliación exige su secreto y no admite GET", async ({ request }) => {
    expect((await request.post("/api/stripe/reconcile", { maxRedirects: 0 })).status()).toBe(401);
    expect((await request.post("/api/stripe/reconcile", { headers: { authorization: "Bearer cualquiera" }, maxRedirects: 0 })).status()).toBe(401);
    expect((await request.get("/api/stripe/reconcile", { maxRedirects: 0 })).status()).toBe(405);
  });

  test("el webhook rechaza lo que no viene firmado por Stripe", async ({ request }) => {
    const res = await request.post("/api/stripe/webhook", { data: { id: "evt_x", type: "customer.subscription.updated" }, maxRedirects: 0 });
    expect([400, 503]).toContain(res.status());
  });
});

test.describe("Resumen del cambio (vista previa)", () => {
  test.skip(Boolean(process.env.E2E_BASE_URL), "La vista previa solo existe en el servidor de pruebas (UI_PREVIEW=1).");

  test("la subida enseña base, IVA y total antes de pagar, y la renovación siguiente", async ({ page }) => {
    const res = await page.goto("/vista-previa/cambio-plan/");
    expect(res?.status()).toBe(200);
    const up = page.getByTestId("preview-upgrade");
    await expect(up.getByTestId("plan-change-kind")).toContainText("se cobra hoy");
    const due = up.getByTestId("plan-change-due");
    await expect(due).toContainText("Base");
    await expect(due).toContainText("IVA (21 %)");
    await expect(up.getByTestId("plan-change-due-total")).toHaveText(/12,10\s*€/);
    await expect(up.getByTestId("plan-change-then")).toContainText("24,08");
    await expect(up).toContainText("Estimado");
    await expect(up.getByTestId("plan-change-confirm")).toContainText("12,10");
  });

  test("la bajada no cobra nada hoy, avisa de la fecha y bloquea si no cabe", async ({ page }) => {
    await page.goto("/vista-previa/cambio-plan/");
    const down = page.getByTestId("preview-downgrade");
    await expect(down.getByTestId("plan-change-kind")).toContainText("No se cobra nada hoy");
    await expect(down.getByTestId("plan-change-due")).toHaveCount(0);
    await expect(down.getByTestId("plan-change-then-total")).toHaveText(/8,35\s*€/);
    await expect(down).toContainText("precio de cliente fundador");
    await expect(down.getByTestId("plan-change-blocked")).toContainText("Almacenamiento");
    await expect(down.getByTestId("plan-change-confirm")).toBeDisabled();
  });

  test("es accesible (WCAG 2.2 AA), no se indexa y no desborda en móvil", async ({ page }) => {
    await page.goto("/vista-previa/cambio-plan/");
    await expect(page.locator("meta[name=robots]")).toHaveAttribute("content", /noindex/);
    const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
    const serious = r.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    expect(serious.map((v) => v.id + ": " + v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(" | "))).toEqual([]);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
});
