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

/**
 * Importación documental masiva (plan Pro): el componente se prueba en la vista previa (sin sesión) con /api/documentos/subir
 * SIMULADO por page.route: aquí se comprueba la cola, el cupo, los estados y la accesibilidad; que el servidor aplica
 * los límites del plan lo prueban tests/unit/document-upload.test.ts y document-volume.test.ts.
 */
test.describe("Importación masiva (vista previa)", () => {
  test.skip(Boolean(process.env.E2E_BASE_URL), "La vista previa solo existe en el servidor de pruebas (UI_PREVIEW=1).");

  const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  const files = (names: string[]) => names.map((name) => ({ name, mimeType: name.endsWith(".txt") ? "text/plain" : name.endsWith(".pdf") ? "application/pdf" : "image/png", buffer: PNG }));

  async function mockUpload(page: import("@playwright/test").Page, calls: string[], decide: (name: string, n: number) => { status: number; body: unknown; headers?: Record<string, string> }) {
    await page.route("**/api/documentos/subir", async (route) => {
      const text = route.request().postData() ?? "";
      const name = /filename="([^"]+)"/.exec(text)?.[1] ?? "?";
      calls.push(name);
      const r = decide(name, calls.length);
      await route.fulfill({ status: r.status, contentType: "application/json", headers: r.headers, body: JSON.stringify(r.body) });
    });
  }
  const okBody = (name: string) => ({ results: [{ name, ok: true, id: "00000000-0000-4000-8000-0000000000" + String(name.length).padStart(2, "0"), status: "uploaded" }] });

  test("es accesible, el selector es un input file múltiple operable con teclado y hay región en vivo", async ({ page }) => {
    await page.goto("/vista-previa/escaner/");
    const zone = page.getByTestId("bulk-uploader").first();
    await expect(zone).toBeVisible();
    await expect(zone.getByTestId("bulk-quota")).toContainText("Te quedan 3 lecturas este mes");
    const input = zone.getByTestId("bulk-input");
    await expect(input).toHaveAttribute("type", "file");
    await expect(input).toHaveAttribute("multiple", "");
    await expect(zone.getByTestId("bulk-live")).toHaveAttribute("aria-live", "polite");
    await expect(page.getByTestId("bulk-disabled")).toContainText("no está disponible");
    await input.focus();
    await expect(input).toBeFocused();
    const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
    const serious = r.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    expect(serious.map((v) => v.id + ": " + v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(" | "))).toEqual([]);
  });

  test("tanda mixta: subido, repetido y rechazado con su motivo; resumen y región en vivo", async ({ page }) => {
    const calls: string[] = [];
    await mockUpload(page, calls, (name) =>
      name === "dup.png"
        ? { status: 201, body: { results: [{ name, ok: true, id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee", status: "duplicate" }] } }
        : name === "bad.png"
          ? { status: 422, body: { results: [{ name, ok: false, error: "Formato no admitido: sube una foto o un PDF." }] } }
          : { status: 201, body: okBody(name) },
    );
    await page.goto("/vista-previa/escaner/");
    const zone = page.getByTestId("bulk-uploader").first();
    await zone.getByTestId("bulk-input").setInputFiles(files(["a1.png", "a2.png", "dup.png", "bad.png", "notes.txt"]));
    // El .txt se rechaza en local, antes de subir; el resto está en cola.
    await expect(zone.getByText("Formato no admitido: foto o PDF.")).toBeVisible();
    await zone.getByTestId("bulk-start").click();
    await expect(zone.getByTestId("bulk-summary")).toContainText("5 de 5", { timeout: 15_000 });
    await expect(zone.getByTestId("bulk-summary")).toContainText("2 subidos");
    await expect(zone.getByTestId("bulk-summary")).toContainText("1 repetidos");
    await expect(zone.getByTestId("bulk-summary")).toContainText("2 con error");
    await expect(zone.getByText("Ya lo habías subido.")).toBeVisible();
    await expect(zone.getByText("Formato no admitido: sube una foto o un PDF.")).toBeVisible();
    await expect(zone.getByTestId("bulk-live")).toContainText("Terminado");
    expect([...calls].sort()).toEqual(["a1.png", "a2.png", "bad.png", "dup.png"]);
  });

  test("más archivos que lecturas: avisa antes, sube todos y marca los que quedan sin leer; o solo los que se leerán", async ({ page }) => {
    const calls: string[] = [];
    await mockUpload(page, calls, (name) => ({ status: 201, body: okBody(name) }));
    await page.goto("/vista-previa/escaner/");
    const zone = page.getByTestId("bulk-uploader").first();
    await zone.getByTestId("bulk-input").setInputFiles(files(["f1.png", "f2.png", "f3.png", "f4.png", "f5.png"]));
    await expect(zone.getByTestId("bulk-overquota")).toContainText("Hoy se leerán 3 de los 5");
    await zone.getByTestId("bulk-start").click();
    await expect(zone.getByTestId("bulk-summary")).toContainText("5 de 5", { timeout: 15_000 });
    await expect(zone.getByTestId("bulk-summary")).toContainText("5 subidos (2 sin lectura hoy)");
    await expect(zone.getByText("Subido, sin leer")).toHaveCount(2);
    expect(calls).toHaveLength(5);

    // Segunda tanda: solo los que se leerán.
    calls.length = 0;
    await zone.getByTestId("bulk-input").setInputFiles(files(["g1.png", "g2.png", "g3.png", "g4.png"]));
    await zone.getByTestId("bulk-start-readable").click();
    await expect(zone.getByTestId("bulk-summary")).toContainText("4 de 4", { timeout: 15_000 });
    await expect(zone.getByTestId("bulk-summary")).toContainText("1 sin subir");
    expect(calls).toHaveLength(3);
  });

  test("el tope diario de lecturas manda sobre el cupo: se avisa, y los que no se leerán hoy no dicen «Lo estamos leyendo»", async ({ page }) => {
    const calls: string[] = [];
    await mockUpload(page, calls, (name) => ({ status: 201, body: okBody(name) }));
    await page.goto("/vista-previa/escaner/");
    const zone = page.getByTestId("bulk-uploader").nth(1);
    await expect(zone.getByTestId("bulk-quota")).toContainText("Hoy se pueden leer hasta 2 documentos");
    await zone.getByTestId("bulk-input").setInputFiles(files(["d1.png", "d2.png", "d3.png", "d4.png", "d5.png"]));
    await expect(zone.getByTestId("bulk-overquota")).toContainText("Hoy se leerán 2 de los 5");
    await expect(zone.getByTestId("bulk-overquota")).toContainText("a partir de mañana");
    await expect(zone.getByTestId("bulk-start-readable")).toContainText("Subir solo los 2 que se leerán hoy");
    await zone.getByTestId("bulk-start").click();
    await expect(zone.getByTestId("bulk-summary")).toContainText("5 de 5", { timeout: 15_000 });
    await expect(zone.getByText("Subido, se leerá mañana")).toHaveCount(3);
    await expect(zone.getByText("Lo estamos leyendo.")).toHaveCount(2);
  });

  test("foco: al empezar va a «Parar» y al terminar al resumen; «Parar» corta la espera y marca «Sin confirmar» lo que iba en vuelo", async ({ page }) => {
    const calls: string[] = [];
    await page.route("**/api/documentos/subir", async (route) => {
      calls.push(route.request().postData()?.match(/filename="([^"]+)"/)?.[1] ?? "?");
      await new Promise((r) => setTimeout(r, 600));
      await route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify(okBody("x.png")) }).catch(() => {});
    });
    await page.goto("/vista-previa/escaner/");
    const zone = page.getByTestId("bulk-uploader").first();
    await zone.getByTestId("bulk-input").setInputFiles(files(["p1.png", "p2.png"]));
    await zone.getByTestId("bulk-start").click();
    await expect(zone.getByTestId("bulk-stop")).toBeFocused();
    await expect(zone.getByTestId("bulk-summary")).toContainText("2 de 2", { timeout: 15_000 });
    await expect(zone.getByTestId("bulk-summary")).toBeFocused();

    // Parar con peticiones en vuelo y más archivos en cola (concurrencia 2).
    await page.unroute("**/api/documentos/subir");
    await page.route("**/api/documentos/subir", async (route) => {
      await new Promise((r) => setTimeout(r, 5_000));
      await route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify(okBody("y.png")) }).catch(() => {});
    });
    await zone.getByTestId("bulk-input").setInputFiles(files(["s1.png", "s2.png", "s3.png", "s4.png"]));
    await zone.getByTestId("bulk-start").click();
    await expect(zone.getByText("Subiendo…")).toHaveCount(2);
    await zone.getByTestId("bulk-stop").click();
    await expect(zone.getByTestId("bulk-summary")).toContainText("4 de 4", { timeout: 10_000 });
    await expect(zone.getByTestId("bulk-summary")).toContainText("2 sin confirmar");
    await expect(zone.getByText("Puede que se haya subido: revisa la bandeja de documentos.").first()).toBeVisible();
    await expect(zone.getByText("Parado antes de subirlo.").first()).toBeVisible();
    await expect(zone.getByTestId("bulk-summary")).toBeFocused();
  });

  test("el límite por minuto espera y reintenta; el diario para la cola y deja el resto sin subir", async ({ page }) => {
    const calls: string[] = [];
    await mockUpload(page, calls, (name, n) =>
      n === 1
        ? { status: 429, headers: { "Retry-After": "1" }, body: { error: "Has subido muchos documentos seguidos: espera un minuto.", code: "rate_minute" } }
        : name === "z3.png"
          ? { status: 429, headers: { "Retry-After": "3600" }, body: { error: "Has llegado al máximo de 30 documentos subidos en 24 horas.", code: "rate_day" } }
          : { status: 201, body: okBody(name) },
    );
    await page.goto("/vista-previa/escaner/");
    const zone = page.getByTestId("bulk-uploader").first();
    await zone.getByTestId("bulk-input").setInputFiles(files(["z1.png", "z2.png", "z3.png", "z4.png", "z5.png", "z6.png"]));
    await zone.getByTestId("bulk-start").click();
    await expect(zone.getByText("Has llegado al máximo de 30 documentos")).toBeVisible({ timeout: 20_000 });
    await expect(zone.getByTestId("bulk-start")).toHaveCount(0);
    await expect(zone.getByText("Parado antes de subirlo.").first()).toBeVisible();
  });

  test("más de 50 archivos: se quedan fuera con aviso; en móvil no hay desbordamiento horizontal con nombres largos", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto("/vista-previa/escaner/");
    const zone = page.getByTestId("bulk-uploader").first();
    const many = files(Array.from({ length: 52 }, (_, i) => (i === 0 ? "factura-con-un-nombre-larguisimo-sin-espacios-" + "x".repeat(80) + ".png" : "m" + i + ".png")));
    await zone.getByTestId("bulk-input").setInputFiles(many);
    await expect(zone.getByTestId("bulk-notice")).toContainText("Caben 50 archivos por tanda: 2 se han quedado fuera");
    // El aviso también llega a la región en vivo (lectores de pantalla).
    await expect(zone.getByTestId("bulk-live")).toContainText("2 se han quedado fuera");
    await expect(zone.getByTestId("bulk-start")).toContainText("Subir 50 archivos");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
});
