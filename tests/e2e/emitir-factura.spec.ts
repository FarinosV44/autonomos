import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * Emisión de facturas con VERI*FACTU y ficha de una factura registrada. El área privada exige sesión de Supabase y el e2e no la
 * tiene, así que se revisan las pantallas en /vista-previa/emitir-factura/ y /vista-previa/factura-registrada/ (solo con
 * UI_PREVIEW=1, datos de ejemplo y acciones que no escriben nada): errores traducidos, botón bloqueado sin certificado,
 * confirmación de la anulación en la propia página, PDF descargable, accesibilidad (WCAG 2.2 AA) y desbordes en móvil. La
 * orquestación real está en tests/unit/issue-invoice.test.ts y el PDF en tests/unit/invoice-pdf.test.ts.
 */

async function a11yAndOverflow(page: Page) {
  await expect(page.locator("meta[name=robots]")).toHaveAttribute("content", /noindex/);
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  const serious = r.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(serious.map((v) => v.id + ": " + v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(" | "))).toEqual([]);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

/** Abre la página y rechaza el aviso de cookies fijo al pie, que tapa los botones en móvil (el consentimiento tiene su prueba). */
async function open(page: Page, url: string) {
  await page.goto(url);
  await page.getByRole("button", { name: "Rechazar", exact: true }).click();
}

async function fillValid(page: Page) {
  await page.getByLabel("Serie").fill("A");
  await page.getByLabel("Nombre o razón social").fill("Cliente de Ejemplo, S.L.");
  await page.getByLabel("NIF", { exact: true }).fill("B12345674");
  await page.getByLabel("Descripción").fill("Diseño de la web corporativa");
  await page.getByLabel("Base imponible (sin IVA)").fill("1.000,00");
}

test.describe("Emitir factura (vista previa)", () => {
  test.skip(Boolean(process.env.E2E_BASE_URL), "La vista previa solo existe en el servidor de pruebas (UI_PREVIEW=1).");

  test("el número se asigna al emitir y los importes se calculan al escribir", async ({ page }) => {
    const res = await page.goto("/vista-previa/emitir-factura/");
    expect(res?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1, name: "Emitir factura" })).toBeVisible();
    await expect(page.getByTestId("numero-auto")).toContainText("Se asigna al emitir");
    await page.getByLabel("Base imponible (sin IVA)").fill("1.000,00");
    const totals = page.getByRole("definition");
    await expect(totals.nth(1)).toContainText("210,00");
    await expect(totals.nth(3)).toContainText("1.210,00");
    await expect(page.getByRole("button", { name: "Emitir y registrar factura" })).toBeEnabled();
  });

  test("errores de campo traducidos junto a cada campo", async ({ page }) => {
    await open(page, "/vista-previa/emitir-factura/");
    await fillValid(page);
    await page.getByLabel("Serie").fill("A-B");
    await page.getByLabel("NIF", { exact: true }).fill("B12345675");
    await page.getByRole("button", { name: "Emitir y registrar factura" }).click();
    await expect(page.locator("#series-error")).toContainText("La serie no puede llevar guiones");
    await expect(page.locator("#counterparty_tax_id-error")).toContainText("El NIF del cliente no es válido");
    await expect(page.getByLabel("Serie")).toHaveAttribute("aria-invalid", "true");
  });

  const cases: [string, RegExp][] = [
    ["issuer_unverified", /Sube tu certificado en Ajustes → Certificado y VeriFactu/],
    ["number_not_unique", /El número reservado ya estaba en otra factura/],
    ["invalid_series", /La serie no puede llevar guiones/],
    ["period_filed", /El trimestre de esta factura ya está presentado/],
    ["sif_not_configured", /todavía no está activada/],
  ];
  for (const [code, text] of cases) {
    test(`error del registro traducido: ${code}`, async ({ page }) => {
      await open(page, `/vista-previa/emitir-factura/?error=${code}`);
      await fillValid(page);
      await page.getByRole("button", { name: "Emitir y registrar factura" }).click();
      const msg = page.getByTestId("issue-message");
      await expect(msg).toContainText(text);
      await expect(msg).not.toContainText(code);
      if (code === "issuer_unverified") await expect(msg.getByRole("link", { name: "Ir a Certificado y VeriFactu" })).toHaveAttribute("href", "/app/ajustes/verifactu/");
    });
  }

  test("sin certificado: aviso arriba con enlace y botón desactivado", async ({ page }) => {
    await page.goto("/vista-previa/emitir-factura/?bloqueo=certificado");
    const alert = page.getByTestId("blocker-certificate_none");
    await expect(alert).toContainText("sube tu certificado electrónico");
    await expect(alert.getByRole("link", { name: /Certificado y VeriFactu/ })).toHaveAttribute("href", "/app/ajustes/verifactu/");
    await expect(page.getByRole("button", { name: "Emitir y registrar factura" })).toBeDisabled();
  });

  for (const q of ["", "?bloqueo=perfil"]) {
    test(`es accesible y no desborda${q ? " (" + q + ")" : ""}`, async ({ page }) => {
      await page.goto(`/vista-previa/emitir-factura/${q}`);
      await a11yAndOverflow(page);
    });
  }

  test("con errores a la vista sigue siendo accesible y no desborda", async ({ page }) => {
    await open(page, "/vista-previa/emitir-factura/?error=number_not_unique");
    await fillValid(page);
    await page.getByLabel("Serie").fill("A-B");
    await page.getByRole("button", { name: "Emitir y registrar factura" }).click();
    await expect(page.locator("#series-error")).toBeVisible();
    await a11yAndOverflow(page);
  });
});

test.describe("Factura registrada (vista previa)", () => {
  test.skip(Boolean(process.env.E2E_BASE_URL), "La vista previa solo existe en el servidor de pruebas (UI_PREVIEW=1).");

  const estados: [string, RegExp][] = [
    ["pendiente", /Pendiente de envío/],
    ["aceptada", /Aceptado por la AEAT/],
    ["errores", /Aceptado con errores/],
    ["rechazada", /Rechazado por la AEAT/],
  ];
  for (const [estado, label] of estados) {
    test(`estado de remisión: ${estado}`, async ({ page }) => {
      await page.goto(`/vista-previa/factura-registrada/?estado=${estado}`);
      const alta = page.getByTestId("remision-alta");
      await expect(alta).toContainText(label);
      if (estado === "aceptada" || estado === "errores") await expect(alta).toContainText("A-7XK2QH9M3PZ4WD");
      if (estado === "rechazada") await expect(alta).toContainText("4102");
      await a11yAndOverflow(page);
    });
  }

  test("anulada: muestra la anulación y ya no ofrece anular", async ({ page }) => {
    await page.goto("/vista-previa/factura-registrada/?estado=anulada");
    await expect(page.getByTestId("remision-anulacion")).toContainText("Pendiente de envío");
    await expect(page.getByTestId("void-open")).toHaveCount(0);
  });

  test("anular pide confirmación en la página (sin diálogo del navegador), Cancelar vuelve y el error sale traducido", async ({ page }) => {
    let dialogs = 0;
    page.on("dialog", (d) => {
      dialogs++;
      void d.dismiss();
    });
    await open(page, "/vista-previa/factura-registrada/");
    await page.getByTestId("void-open").click();
    const confirm = page.getByTestId("void-confirm");
    await expect(confirm).toBeFocused();
    await expect(confirm).toContainText("¿Anular la factura A-2026-0007?");
    await confirm.getByRole("button", { name: "Cancelar" }).click();
    await expect(page.getByTestId("void-confirm")).toHaveCount(0);
    await expect(page.getByTestId("void-open")).toBeFocused();
    await page.getByTestId("void-open").click();
    await a11yAndOverflow(page);
    await page.getByTestId("void-confirm-yes").click();
    await expect(page.getByTestId("void-message")).toContainText("El trimestre de esta factura ya está presentado");
    expect(dialogs).toBe(0);
  });

  test("Descargar PDF entrega un PDF", async ({ page }) => {
    await page.goto("/vista-previa/factura-registrada/");
    const link = page.getByTestId("pdf-link");
    await expect(link).toHaveAttribute("href", "/vista-previa/factura-registrada/pdf/");
    const res = await page.request.get("/vista-previa/factura-registrada/pdf/");
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toContain("application/pdf");
    const body = await res.body();
    expect(body.subarray(0, 8).toString("latin1")).toBe("%PDF-1.4");
  });
});
