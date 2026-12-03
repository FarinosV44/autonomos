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
  await page.getByLabel("Domicilio del cliente").fill("Avenida de Prueba 2, 46021 Valencia");
  await page.getByLabel("Descripción").fill("Diseño de la web corporativa");
  await page.getByLabel("Cantidad").fill("2");
  await page.getByLabel("Precio unitario (sin IVA)").fill("500,00");
}

test.describe("Emitir factura (vista previa)", () => {
  test.skip(Boolean(process.env.E2E_BASE_URL), "La vista previa solo existe en el servidor de pruebas (UI_PREVIEW=1).");

  test("el número se asigna al emitir y los importes se calculan al escribir", async ({ page }) => {
    const res = await page.goto("/vista-previa/emitir-factura/");
    expect(res?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1, name: "Emitir factura" })).toBeVisible();
    await expect(page.getByTestId("numero-auto")).toContainText("Se asigna al emitir");
    await expect(page.getByLabel("Tu domicilio fiscal")).toHaveValue("Calle Mayor 1, 46001 Valencia"); // del perfil
    await page.getByLabel("Cantidad").fill("2");
    await page.getByLabel("Precio unitario (sin IVA)").fill("500,00");
    const totals = page.getByRole("definition");
    await expect(totals.nth(0)).toContainText("1.000,00");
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
    ["number_not_unique", /ya está en otra factura emitida.*se ha anulado: su número queda sin usar/],
    ["invalid_series", /La serie no puede llevar guiones/],
    ["period_filed", /El trimestre de esa fecha ya está presentado/],
    ["sif_not_configured", /todavía no está activada/],
    ["chain_busy", /pendiente de registro/],
  ];
  for (const [code, text] of cases) {
    test(`error del registro traducido: ${code}`, async ({ page }) => {
      await open(page, `/vista-previa/emitir-factura/?error=${code}`);
      await fillValid(page);
      await page.getByRole("button", { name: "Emitir y registrar factura" }).click();
      const msg = page.getByTestId("issue-message");
      await expect(msg).toContainText(text);
      await expect(msg).not.toContainText(code);
      // Cada mensaje dice lo que de verdad ha pasado con la factura.
      if (!["number_not_unique", "chain_busy"].includes(code)) await expect(msg).toContainText("No se ha creado ninguna factura.");
      if (code === "issuer_unverified") await expect(msg.getByRole("link", { name: "Ir a Certificado y VeriFactu" })).toHaveAttribute("href", "/app/ajustes/verifactu/");
    });
  }

  test("tras un error no se pierde nada de lo escrito (campos controlados)", async ({ page }) => {
    await open(page, "/vista-previa/emitir-factura/?error=period_filed&domicilio=no");
    await fillValid(page);
    await page.getByLabel("Tu domicilio fiscal").fill("Calle Nueva 5, 46002 Valencia");
    await page.getByLabel("Fecha de la operación").fill("2026-11-20");
    await page.getByRole("button", { name: "Emitir y registrar factura" }).click();
    await expect(page.getByTestId("issue-message")).toContainText("El trimestre de esa fecha ya está presentado");
    await expect(page.getByLabel("Serie")).toHaveValue("A");
    await expect(page.getByLabel("Nombre o razón social")).toHaveValue("Cliente de Ejemplo, S.L.");
    await expect(page.getByLabel("NIF", { exact: true })).toHaveValue("B12345674");
    await expect(page.getByLabel("Domicilio del cliente")).toHaveValue("Avenida de Prueba 2, 46021 Valencia");
    await expect(page.getByLabel("Tu domicilio fiscal")).toHaveValue("Calle Nueva 5, 46002 Valencia");
    await expect(page.getByLabel("Descripción")).toHaveValue("Diseño de la web corporativa");
    await expect(page.getByLabel("Cantidad")).toHaveValue("2");
    await expect(page.getByLabel("Precio unitario (sin IVA)")).toHaveValue("500,00");
    await expect(page.getByLabel("Fecha de la operación")).toHaveValue("2026-11-20");
    // Y con errores de campo, igual.
    await page.getByLabel("Serie").fill("A-B");
    await page.getByRole("button", { name: "Emitir y registrar factura" }).click();
    await expect(page.locator("#series-error")).toBeVisible();
    await expect(page.getByLabel("Descripción")).toHaveValue("Diseño de la web corporativa");
    await expect(page.getByLabel("Serie")).toHaveValue("A-B");
  });

  test("token de envío: oculto, presente y distinto tras cada respuesta", async ({ page }) => {
    await open(page, "/vista-previa/emitir-factura/?error=period_filed");
    const token = page.locator('input[type=hidden][name="request_id"]');
    const first = await token.inputValue();
    expect(first).toMatch(/^[0-9a-f-]{36}$/);
    await fillValid(page);
    await page.getByRole("button", { name: "Emitir y registrar factura" }).click();
    await expect(page.getByTestId("issue-message")).toBeVisible();
    await expect(token).not.toHaveValue(first);
  });

  test("criterio de caja: aviso y botón desactivado", async ({ page }) => {
    await page.goto("/vista-previa/emitir-factura/?bloqueo=caja");
    await expect(page.getByTestId("blocker-cash_basis")).toContainText("criterio de caja");
    await expect(page.getByRole("button", { name: "Emitir y registrar factura" })).toBeDisabled();
  });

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
    // El foco va a la opción segura.
    await expect(confirm.getByRole("button", { name: "Cancelar" })).toBeFocused();
    await expect(confirm).toContainText("¿Anular la factura A-2026-0007?");
    await expect(page.getByTestId("void-confirm-yes")).not.toHaveClass(/btn-primario/);
    await confirm.getByRole("button", { name: "Cancelar" }).click();
    await expect(page.getByTestId("void-confirm")).toHaveCount(0);
    await expect(page.getByTestId("void-open")).toBeFocused();
    await page.getByTestId("void-open").click();
    await a11yAndOverflow(page);
    await page.getByTestId("void-confirm-yes").click();
    await expect(page.getByTestId("void-message")).toContainText("El trimestre de esta factura ya está presentado");
    await expect(page.getByTestId("void-message")).toContainText("La factura sigue vigente.");
    await expect(page.getByTestId("void-message").locator("..")).toBeFocused();
    expect(dialogs).toBe(0);
  });

  test("pendiente de registro: «Reintentar el registro» y, si vuelve a fallar, lo dice con el foco en el mensaje", async ({ page }) => {
    await open(page, "/vista-previa/factura-registrada/?estado=pendiente_registro");
    const panel = page.getByTestId("pending-registration");
    await expect(panel).toContainText("Pendiente de registro en VERI*FACTU");
    await page.getByTestId("retry-registration").click();
    const msg = page.getByTestId("retry-message");
    await expect(msg).toContainText("queda pendiente de registro");
    await expect(msg.locator("..")).toBeFocused();
    await a11yAndOverflow(page);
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
