import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

/**
 * Escaneo de tickets y facturas: el e2e no tiene sesión de Supabase. Se comprueba la frontera (sin sesión no se ve la
 * bandeja ni se sube nada) y el componente de captura en /vista-previa/escaner/ (solo existe con UI_PREVIEW=1, que fija
 * playwright.config.ts): accesibilidad y atributos de la cámara en móvil. El flujo con sesión se cubre en
 * tests/unit/document-*.test.ts con clientes simulados y PGlite.
 */
test.describe("Documentos sin sesión", () => {
  for (const path of ["/app/documentos/", "/app/documentos/escanear/", "/app/documentos/00000000-0000-4000-8000-000000000000/", "/app/ajustes/reglas/"]) {
    test("redirige al acceso: " + path, async ({ page }) => {
      await page.goto(path);
      await expect(page).toHaveURL(/\/acceso\//);
    });
  }

  test("la subida rechaza sin sesión (401, sin caché) y no acepta GET", async ({ request, baseURL }) => {
    const r = await request.post("/api/documentos/subir", { multipart: { files: { name: "a.jpg", mimeType: "image/jpeg", buffer: Buffer.from([0xff, 0xd8, 0xff, 0]) } }, headers: { origin: baseURL! }, maxRedirects: 0 });
    expect(r.status()).toBe(401);
    expect(r.headers()["cache-control"]).toContain("no-store");
    expect(await r.json()).toEqual({ error: expect.any(String) });
    expect((await request.get("/api/documentos/subir", { maxRedirects: 0 })).status()).toBe(405);
  });

  test("reanudar la lectura y descargar el original también exigen sesión", async ({ request, baseURL }) => {
    const p = await request.post("/api/documentos/procesar", { data: { ids: ["00000000-0000-4000-8000-000000000000"] }, headers: { origin: baseURL!, "content-type": "application/json" }, maxRedirects: 0 });
    expect(p.status()).toBe(401);
    const f = await request.get("/api/documentos/00000000-0000-4000-8000-000000000000/archivo", { maxRedirects: 0 });
    expect(f.status()).toBe(401);
  });
});

test.describe("Componente de captura (vista previa)", () => {
  test.skip(Boolean(process.env.E2E_BASE_URL), "La vista previa solo existe en el servidor de pruebas (UI_PREVIEW=1).");

  test("se ve, es accesible (WCAG 2.2 AA) y no se indexa", async ({ page }) => {
    const res = await page.goto("/vista-previa/escaner/");
    expect(res?.status()).toBe(200);
    await expect(page.getByTestId("document-uploader").first()).toBeVisible();
    await expect(page.getByText("Hacer una foto").first()).toBeVisible();
    await expect(page.getByText("Elegir fotos o PDF").first()).toBeVisible();
    await expect(page.getByTestId("uploader-disabled")).toContainText("no está disponible");
    await expect(page.locator("meta[name=robots]")).toHaveAttribute("content", /noindex/);
    const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
    const serious = r.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    expect(serious.map((v) => v.id + ": " + v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(" | "))).toEqual([]);
  });

  test("la cámara trasera del móvil, la galería con varios archivos y formatos foto o PDF", async ({ page }) => {
    await page.goto("/vista-previa/escaner/");
    const camera = page.getByTestId("camera-input").first();
    await expect(camera).toHaveAttribute("type", "file");
    await expect(camera).toHaveAttribute("capture", "environment");
    await expect(camera).toHaveAttribute("accept", "image/*,application/pdf");
    const files = page.getByTestId("files-input").first();
    await expect(files).toHaveAttribute("multiple", "");
    await expect(files).toHaveAttribute("accept", "image/*,application/pdf");
    // La etiqueta visible abre el selector: en móvil, el botón de la cámara ocupa el ancho y se puede pulsar.
    const label = page.getByText("Hacer una foto").first();
    const box = await label.boundingBox();
    expect(box && box.height >= 44).toBe(true);
  });

  test("elegir un archivo lo muestra en la lista (sin subir nada en la vista previa)", async ({ page }) => {
    await page.goto("/vista-previa/escaner/");
    await page.getByTestId("files-input").first().setInputFiles({ name: "ticket.jpg", mimeType: "image/jpeg", buffer: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]) });
    await expect(page.getByText("ticket.jpg")).toBeVisible();
    await expect(page.getByText(/Vista previa: no se sube nada/)).toBeVisible();
  });
});
