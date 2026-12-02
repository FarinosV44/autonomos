import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * Conciliación bancaria (/app/conciliacion/). El e2e no tiene sesión de Supabase: se comprueba la frontera (todo lo privado
 * exige sesión) y la pantalla en /vista-previa/conciliacion/ (solo existe con UI_PREVIEW=1, que fija playwright.config.ts) con
 * datos SINTÉTICOS. El flujo con sesión (importar, confirmar, deshacer, bloqueos) se cubre en tests/unit/rls-bank.test.ts y
 * los lectores y el emparejamiento en tests/unit/bank-readers.test.ts y bank-match.test.ts.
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

test.describe("Conciliación sin sesión", () => {
  test("redirige al acceso", async ({ page }) => {
    await page.goto("/app/conciliacion/");
    await expect(page).toHaveURL(/\/acceso\//);
  });
});

test.describe("Conciliación (vista previa)", () => {
  test.skip(Boolean(process.env.E2E_BASE_URL), "La vista previa solo existe en el servidor de pruebas (UI_PREVIEW=1).");

  test("propuestas: confianza, motivos, marcadas por defecto solo las de confianza alta y acciones una a una", async ({ page }) => {
    const res = await page.goto("/vista-previa/conciliacion/");
    expect(res?.status()).toBe(200);
    await expect(page.locator("meta[name=robots]")).toHaveAttribute("content", /noindex/);
    const card = page.getByTestId("bank-proposals");
    await expect(card.getByRole("heading", { name: "Coincidencias propuestas" })).toBeVisible();
    const items = card.getByTestId("proposal");
    await expect(items).toHaveCount(5);
    await expect(page.getByTestId("proposals-summary")).toContainText("5 propuestas");
    await expect(page.getByTestId("proposals-summary")).toContainText("3 de confianza alta");
    // Solo las de confianza alta y sin ambigüedad vienen marcadas; la media y la ambigua, no.
    expect(await card.locator('input[name="pair"]:checked').count()).toBe(3);
    await expect(card.locator('[data-testid=proposal][data-confidence=media] input[name="pair"]')).not.toBeChecked();
    await expect(card.locator('[data-testid=proposal][data-ambiguous=true] input[name="pair"]')).not.toBeChecked();
    // Motivos legibles y puntuación.
    const first = items.first();
    await expect(first).toContainText("Confianza alta");
    await expect(first).toContainText("Puntuación 97 de 100");
    await expect(first.getByText("Importe exacto: 1.210,00 €")).toBeVisible();
    await expect(first.getByText("El concepto incluye el número de factura F-2026-0012")).toBeVisible();
    await expect(first.getByText("La factura pasará a cobrada con fecha 03/11/2026.")).toBeVisible();
    // Una a una: botón propio con nombre accesible; la ambigua ofrece alternativas.
    await expect(first.getByRole("button", { name: /^Confirmar: Cobro de 1\.210,00 €/ })).toBeVisible();
    const ambiguous = card.locator("[data-testid=proposal][data-ambiguous=true]");
    await expect(ambiguous).toContainText("Hay otra opción parecida");
    await expect(ambiguous.locator("summary")).toContainText("Otras facturas que también encajan (1)");
    await expect(page.getByRole("button", { name: "Confirmar las marcadas" }).first()).toBeVisible();
    await noHorizontalOverflow(page);
    await axe(page);
  });

  test("las casillas se manejan con el teclado y tienen nombre", async ({ page, isMobile }) => {
    test.skip(isMobile, "El teclado se comprueba en escritorio.");
    await page.goto("/vista-previa/conciliacion/");
    const box = page.getByRole("checkbox", { name: /^Seleccionar: Cobro de 1\.210,00 €/ });
    await box.focus();
    await expect(box).toBeChecked();
    await page.keyboard.press("Space");
    await expect(box).not.toBeChecked();
    await page.keyboard.press("Space");
    await expect(box).toBeChecked();
  });

  test("movimientos sin coincidencia, emparejamientos con «Deshacer» y extractos", async ({ page }) => {
    await page.goto("/vista-previa/conciliacion/");
    const unmatched = page.getByTestId("bank-unmatched");
    await expect(unmatched.getByRole("heading", { name: /Movimientos sin coincidencia \(1\)/ })).toBeVisible();
    await unmatched.getByText("Ver los movimientos").click();
    await expect(unmatched.getByText("CUOTA AUTONOMOS").filter({ visible: true }).first()).toBeVisible();
    const matched = page.getByTestId("bank-matched");
    await expect(matched.getByTestId("matched")).toHaveCount(1);
    await expect(matched.getByRole("button", { name: /^Deshacer el emparejamiento de 302,50 €/ })).toBeVisible();
    const statements = page.getByTestId("bank-statements");
    await expect(statements.getByText("Tiene movimientos casados")).toBeVisible();
    await expect(statements.getByRole("checkbox", { name: /Confirmo el borrado/ })).toHaveCount(1);
    await expect(statements.getByRole("button", { name: "Borrar extracto" })).toHaveCount(1);
    await noHorizontalOverflow(page);
    await axe(page);
  });

  test("subir un extracto: etiqueta, límites y mensaje claro (sin sesión no se lee nada)", async ({ page }) => {
    await page.goto("/vista-previa/conciliacion/");
    await expect(page.getByLabel("Archivo del extracto")).toBeVisible();
    await expect(page.getByText(/Norma 43 o CSV, de hasta 600 KB y 3000 movimientos/)).toBeVisible();
    const read = page.getByRole("button", { name: "Leer el extracto" });
    await expect(read).toBeDisabled();
    await page.getByLabel("Archivo del extracto").setInputFiles({ name: "extracto.csv", mimeType: "text/csv", buffer: Buffer.from("Fecha;Concepto;Importe\n03/11/2026;Cobro;12,10\n") });
    await expect(read).toBeEnabled();
    await read.click();
    await expect(page.getByText(/Tu sesión ha caducado|No se ha podido leer el archivo/)).toBeVisible();
    await noHorizontalOverflow(page);
  });

  test("revisión de un CSV: formato, avisos, errores de fila, mapeo de columnas y botón de guardar", async ({ page }) => {
    await page.goto("/vista-previa/conciliacion/?caso=columnas");
    const prev = page.getByTestId("bank-preview");
    await expect(prev.getByRole("heading", { name: "Esto es lo que hemos entendido" })).toBeVisible();
    await expect(prev).toContainText("CSV del banco");
    await expect(prev).toContainText("4 movimientos");
    await expect(prev.getByText("Revisa estos avisos")).toBeVisible();
    await expect(prev.getByText("1 fila no se ha podido leer y no se guardarán")).toBeVisible();
    await expect(prev.getByText("Fila 9: «31/02/2026» no es una fecha válida")).toBeVisible();
    const columns = prev.getByRole("heading", { name: "Columnas del archivo" });
    await expect(columns).toBeVisible();
    await expect(prev.getByText("Fecha valor", { exact: true }).first()).toBeVisible();
    await expect(prev.getByRole("button", { name: "Guardar 4 movimientos" })).toBeEnabled();
    await noHorizontalOverflow(page);
    await axe(page);
  });

  test("sin extractos: estado vacío que invita a subir uno", async ({ page }) => {
    await page.goto("/vista-previa/conciliacion/?caso=vacio");
    await expect(page.getByTestId("bank-proposals").getByText("No hay coincidencias por confirmar")).toBeVisible();
    await expect(page.getByText(/Sube un extracto y aquí verás/)).toBeVisible();
    await expect(page.getByTestId("bank-statements")).toHaveCount(0);
    await noHorizontalOverflow(page);
    await axe(page);
  });
});
