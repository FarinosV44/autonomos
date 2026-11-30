import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

/** PWA instalable: manifiesto, service worker mínimo (solo página sin conexión, nunca sesión) y página /offline/. */
const AXE = ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"];

test.describe("Manifiesto", () => {
  test("es válido: instalable, con alcance, iconos, atajos e id", async ({ request }) => {
    const r = await request.get("/manifest.webmanifest");
    expect(r.status()).toBe(200);
    expect(r.headers()["content-type"]).toContain("manifest");
    const m = await r.json();
    expect(m).toMatchObject({ id: "/app/", name: "Asesoría Fiscal Digital", short_name: "Fiscal Digital", start_url: "/app/", scope: "/", display: "standalone", lang: "es" });
    expect(m.theme_color).toMatch(/^#[0-9a-f]{6}$/i);
    expect(m.background_color).toMatch(/^#[0-9a-f]{6}$/i);
    // Chrome exige iconos de 192 y 512 y que start_url esté dentro del alcance.
    expect(m.start_url.startsWith(m.scope)).toBe(true);
    const sizes = m.icons.map((i: { sizes: string }) => i.sizes);
    expect(sizes).toEqual(expect.arrayContaining(["192x192", "512x512"]));
    expect(m.icons.some((i: { purpose?: string }) => i.purpose === "maskable")).toBe(true);
    for (const icon of m.icons as Array<{ src: string; type: string }>) {
      const res = await request.get(icon.src);
      expect(res.status(), icon.src).toBe(200);
      expect(res.headers()["content-type"]).toContain(icon.type);
    }
    expect(m.shortcuts.length).toBeGreaterThan(0);
    for (const s of m.shortcuts as Array<{ name: string; url: string }>) {
      expect(s.url.startsWith(m.scope), s.url).toBe(true);
      expect(s.name.length).toBeGreaterThan(0);
    }
  });

  test("las páginas enlazan el manifiesto y el icono de iOS, sin añadir elementos al menú", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator('link[rel="manifest"]')).toHaveAttribute("href", /manifest\.webmanifest/);
    await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute("href", /icons\/180/);
    await expect(page.locator('meta[name="apple-mobile-web-app-capable"], meta[name="mobile-web-app-capable"]').first()).toHaveAttribute("content", "yes");
    await expect(page.locator('meta[name="apple-mobile-web-app-title"]')).toHaveAttribute("content", "Fiscal Digital");
  });
});

test.describe("Service worker", () => {
  test("sw.js se sirve como JavaScript, sin caché larga y sin cachear sesión", async ({ request }) => {
    const r = await request.get("/sw.js");
    expect(r.status()).toBe(200);
    expect(r.headers()["content-type"]).toMatch(/javascript/);
    // El navegador debe poder revisar el service worker en cada visita: nada de caché inmutable.
    expect(r.headers()["cache-control"] ?? "").not.toMatch(/immutable|max-age=([1-9]\d{3,})/);
    const body = await r.text();
    for (const p of ["app", "api", "admin", "acceso"]) expect(body).toContain(p);
    expect(body).toContain("/offline/");
    // Las respuestas de navegación jamás se guardan: solo hay cache.put en el precacheo.
    expect(body).toContain('credentials: "omit"');
    expect(body).toMatch(/req\.method !== "GET"\) return/);
  });

  test("/offline/ es accesible, estática y no indexable", async ({ page, request }) => {
    const res = await page.goto("/offline/");
    expect(res?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sin conexión");
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
    await expect(page.getByRole("link", { name: "Reintentar" })).toHaveAttribute("href", "/");
    const r = await new AxeBuilder({ page }).withTags(AXE).analyze();
    expect(r.violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
    expect((await request.get("/sitemap.xml").then((x) => x.text()))).not.toContain("/offline/");
  });

  test("se registra con la CSP estricta, solo guarda lo sin sesión y muestra /offline/ sin red", async ({ browser, isMobile }) => {
    test.skip(isMobile, "El comportamiento del service worker es el mismo; se prueba una sola vez");
    const context = await browser.newContext();
    const page = await context.newPage();
    const violations: string[] = [];
    page.on("console", (m) => {
      if (/content security policy/i.test(m.text())) violations.push(m.text());
    });
    // /acceso/ lleva la CSP estricta con nonce: el registro ha de funcionar desde el JS empaquetado.
    await page.goto("/acceso/");
    const scope = await page.evaluate(async () => (await navigator.serviceWorker.ready).scope);
    expect(scope).toMatch(/\/$/);
    expect(violations).toEqual([]);
    // Visita rutas con sesión (redirigen) y públicas.
    await page.goto("/app/");
    await page.goto("/calculadora-iva/");
    await page.goto("/api/v1/tools");
    const cached = await page.evaluate(async () => {
      const out: string[] = [];
      for (const name of await caches.keys()) for (const req of await (await caches.open(name)).keys()) out.push(new URL(req.url).pathname);
      return out;
    });
    expect(cached).toContain("/offline/");
    for (const p of cached) expect(p, p).not.toMatch(/^\/(app|api|admin|acceso|registro|recuperar|auth|precios)(\/|$)/);
    for (const p of cached) expect(p === "/offline/" || p.startsWith("/_next/static/") || p.startsWith("/icons/") || p === "/favicon.svg", p).toBe(true);

    // Sin red: navegar a cualquier página muestra la de sin conexión.
    await page.reload();
    await context.setOffline(true);
    await page.goto("/calculadora-iva/").catch(() => undefined);
    await expect(page.getByRole("heading", { level: 1, name: "Sin conexión" })).toBeVisible();
    await page.goto("/app/").catch(() => undefined);
    await expect(page.getByRole("heading", { level: 1, name: "Sin conexión" })).toBeVisible();
    await context.setOffline(false);
    await context.close();
  });
});

test.describe("Botón «Instalar app»", () => {
  test("aparece en el pie (no en el menú) cuando el navegador ofrece instalar y llama al aviso nativo", async ({ page }) => {
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    // Simula el evento de Chrome tras la hidratación; el aviso nativo real no se puede lanzar en una prueba.
    await page.evaluate(() => {
      const w = window as unknown as { __prompted: number };
      w.__prompted = 0;
      const e = new Event("beforeinstallprompt") as Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
      e.prompt = async () => {
        w.__prompted += 1;
      };
      e.userChoice = Promise.resolve({ outcome: "dismissed" });
      window.dispatchEvent(e);
    });
    const button = page.getByRole("contentinfo").getByRole("button", { name: "Instalar app" });
    await expect(button).toBeVisible();
    await expect(page.getByRole("banner").getByText("Instalar app")).toHaveCount(0);
    await button.click();
    expect(await page.evaluate(() => (window as unknown as { __prompted: number }).__prompted)).toBe(1);
    await expect(button).toHaveCount(0);
  });

  test("en iOS muestra las instrucciones «Compartir → Añadir a pantalla de inicio»", async ({ browser }) => {
    const context = await browser.newContext({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1" });
    const page = await context.newPage();
    await page.goto("/");
    const button = page.getByRole("contentinfo").getByRole("button", { name: "Instalar app" });
    await expect(button).toBeVisible();
    await expect(button).toHaveAttribute("aria-expanded", "false");
    await button.click();
    await expect(button).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByText("Añadir a pantalla de inicio")).toBeVisible();
    await context.close();
  });
});
