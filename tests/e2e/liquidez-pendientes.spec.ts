import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * Resumen: «Tu liquidez real» (saldo manual frente a beneficio y reserva fiscal) y «Pendientes de cobro y de pago».
 * El e2e no tiene sesión de Supabase: se comprueba la frontera (todo lo privado exige sesión) y las dos tarjetas en
 * /vista-previa/liquidez/ (solo existe con UI_PREVIEW=1, que fija playwright.config.ts) con datos de ejemplo de fecha fija
 * (30/11/2026). El flujo con sesión se cubre en tests/unit/liquidity-payables.test.ts y rls-liquidity.test.ts.
 */
const AXE = ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"];

async function noHorizontalOverflow(page: Page) {
  const w = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
  expect(w.scroll).toBeLessThanOrEqual(w.client);
}

async function axe(page: Page) {
  const r = await new AxeBuilder({ page }).withTags(AXE).analyze();
  const serious = r.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(serious.map((v) => v.id + ": " + v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(" | "))).toEqual([]);
}

test.describe("Resumen sin sesión", () => {
  for (const path of ["/app/", "/app/facturas/?tipo=gasto&filtro=por-pagar"]) {
    test(`redirige al acceso: ${path}`, async ({ page }) => {
      await page.goto(path);
      await expect(page).toHaveURL(/\/acceso\//);
    });
  }
});

test.describe("Liquidez y pendientes (vista previa)", () => {
  test.skip(Boolean(process.env.E2E_BASE_URL), "La vista previa solo existe en el servidor de pruebas (UI_PREVIEW=1).");

  test("con saldo holgado: compara saldo, reserva y beneficio, y enseña el dinero libre", async ({ page }) => {
    const res = await page.goto("/vista-previa/liquidez/");
    expect(res?.status()).toBe(200);
    await expect(page.locator("meta[name=robots]")).toHaveAttribute("content", /noindex/);
    const card = page.getByTestId("liquidity");
    await expect(card.getByRole("heading", { name: "Tu liquidez real" })).toBeVisible();
    await expect(card.getByTestId("liquidity-status")).toContainText("Estás cubierto");
    await expect(card.getByText("Saldo de tu cuenta").first()).toBeVisible();
    await expect(card.getByText("45.000,00 €").first()).toBeVisible();
    await expect(card.getByText("Reserva fiscal").first()).toBeVisible();
    await expect(card.getByText("Beneficio del año")).toBeVisible();
    await expect(card.getByTestId("liquidity-free")).toContainText("€");
    await expect(card.getByText(/Debes a proveedores/)).toBeVisible();
    await expect(card.getByText(/Cuando cobres lo que te deben/)).toBeVisible();
    // El formulario de actualización está plegado y tiene etiquetas.
    await card.getByText("Actualizar mi saldo").click();
    await expect(card.getByLabel("Saldo de tu cuenta (€)")).toBeVisible();
    await expect(card.getByLabel("Fecha del saldo")).toHaveValue("2026-11-30");
    await expect(card.getByRole("button", { name: "Quitar mi saldo" })).toBeVisible();
    await noHorizontalOverflow(page);
    await axe(page);
  });

  test("con un saldo que no llega avisa de cuánto falta", async ({ page }) => {
    await page.goto("/vista-previa/liquidez/?caso=falta");
    const status = page.getByTestId("liquidity-status");
    await expect(status).toContainText("Tu saldo no llega para lo que debes");
    await expect(status).toContainText("faltan");
    await expect(page.getByTestId("liquidity-free")).toHaveClass(/text-aviso/);
    await noHorizontalOverflow(page);
    await axe(page);
  });

  test("sin saldo invita a indicarlo a mano y no promete conexión con el banco", async ({ page }) => {
    await page.goto("/vista-previa/liquidez/?caso=vacio");
    const card = page.getByTestId("liquidity");
    await expect(card.getByText(/Escríbelo a mano/)).toBeVisible();
    await expect(card.getByRole("button", { name: "Guardar saldo" })).toBeVisible();
    await expect(card.getByText(/No conectamos con tu banco/)).toBeVisible();
    await card.getByLabel("Saldo de tu cuenta (€)").fill("3.450,20");
    await expect(card.getByLabel("Saldo de tu cuenta (€)")).toHaveValue("3.450,20");
    await axe(page);
  });

  test("pendientes: suma los dos lados, resalta lo vencido y avisa de lo que vence pronto", async ({ page }) => {
    await page.goto("/vista-previa/liquidez/");
    const card = page.getByTestId("pending-items");
    await expect(card.getByRole("heading", { name: "Pendientes de cobro y de pago" })).toBeVisible();
    await expect(card.getByTestId("pending-overdue")).toContainText("2 facturas vencidas");
    await expect(card.getByTestId("pending-due-soon")).toContainText("1 pago vence en los próximos días");
    const owed = card.getByTestId("receivables-side");
    const owe = card.getByTestId("payables-side");
    await expect(owed.getByRole("heading", { name: "Te deben" })).toBeVisible();
    await expect(owe.getByRole("heading", { name: "Debes" })).toBeVisible();
    // Reformas Lopez: 4.000 € + IVA, venció el 10/09; Estudio Marina aún no vence.
    await expect(owed.getByTestId("receivables-side-total")).toHaveText("10.890,00 €");
    await expect(owed.getByText("Vencida hace 81 días")).toBeVisible();
    await expect(owe.getByText("Vencida hace 15 días")).toBeVisible();
    await expect(owe.getByText("Vence pronto")).toBeVisible();
    // Lo vencido va con borde de aviso y el texto del estado (no solo color).
    expect(await owed.locator('li[data-overdue="true"]').count()).toBe(1);
    expect(await owe.locator('li[data-overdue="true"]').count()).toBe(1);
    await expect(owe.getByRole("link", { name: "Ver las facturas por pagar" })).toHaveAttribute("href", /tipo=gasto&filtro=por-pagar/);
    await expect(owed.getByRole("link", { name: "Ver las facturas por cobrar" })).toHaveAttribute("href", /tipo=ingreso&filtro=pendientes/);
    await noHorizontalOverflow(page);
    await axe(page);
  });

  test("el reparto del dinero muestra los gastos por pagar como parte propia", async ({ page }) => {
    await page.goto("/vista-previa/liquidez/");
    await expect(page.getByTestId("money-vs-tax").getByText("Facturas de gastos por pagar")).toBeVisible();
  });

  test("los destinos de las partidas llevan a la factura y no desbordan el móvil", async ({ page }) => {
    await page.goto("/vista-previa/liquidez/");
    const first = page.getByTestId("receivables-side").getByRole("link").first();
    await expect(first).toHaveAttribute("href", /\/app\/facturas\/[0-9a-f-]+/);
    const box = await page.getByTestId("pending-items").boundingBox();
    const vp = page.viewportSize();
    expect(box && vp && box.x + box.width <= vp.width + 1).toBe(true);
  });
});
