import AxeBuilder from "@axe-core/playwright";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { CONSENT_COOKIE, CONSENT_VERSION } from "../../src/lib/consent/consent";

/**
 * Aviso de cookies y Google Tag Manager con consentimiento previo (LSSI art. 22.2, RGPD, guía AEPD 2023).
 * Ninguna prueba toca la red de Google: las peticiones a googletagmanager.com se simulan con un script vacío y las de
 * Google Analytics se abortan. Se cuentan las peticiones para demostrar cuándo salen y cuándo no.
 */
const AXE = ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"];
const GTM_URL = /googletagmanager\.com\/gtm\.js\?id=GTM-TWMZ6G7B/;
const PUBLIC_ROUTES = ["/", "/herramientas/", "/legal/cookies/"];
const PRIVATE_ROUTES = ["/acceso/", "/registro/", "/recuperar/", "/aceptar-condiciones/", "/app/", "/admin/"];

async function stubGoogle(context: BrowserContext) {
  const googleRequests: string[] = [];
  await context.route(/(googletagmanager|google-analytics|analytics\.google|doubleclick)\.(com|net)/, async (route) => {
    googleRequests.push(route.request().url());
    if (/googletagmanager\.com\/gtm\.js/.test(route.request().url())) {
      await route.fulfill({ status: 200, contentType: "application/javascript", body: "window.__gtmMock = true;" });
    } else {
      await route.abort();
    }
  });
  return googleRequests;
}

async function seedConsent(context: BrowserContext, analytics: boolean, marketing: boolean, version = CONSENT_VERSION) {
  const value = encodeURIComponent(JSON.stringify({ v: version, analytics, marketing, t: Date.now() }));
  await context.addCookies([{ name: CONSENT_COOKIE, value, domain: "localhost", path: "/" }]);
}

const banner = (page: Page) => page.getByRole("region", { name: /Cookies en asesoriafiscaldigital/ });
const panel = (page: Page) => page.getByRole("dialog", { name: "Configurar cookies" });

async function settle(page: Page) {
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(600); // por encima de wait_for_update (500 ms)
}

async function consentCookie(context: BrowserContext, base: string) {
  const c = (await context.cookies(base)).find((x) => x.name === CONSENT_COOKIE);
  return c ? JSON.parse(decodeURIComponent(c.value)) : null;
}

test.describe("Primera visita: GTM cargado con todo denegado", () => {
  for (const path of PUBLIC_ROUTES) {
    test(`${path}: aviso visible, solo gtm.js y ninguna cookie de Google`, async ({ page, context, baseURL }) => {
      const google = await stubGoogle(context);
      await page.goto(path);
      await expect(banner(page)).toBeVisible();
      await settle(page);
      expect(google.length).toBeGreaterThan(0);
    expect(google.every((u) => GTM_URL.test(u)), google.join(" ")).toBe(true);
      expect((await context.cookies(baseURL)).filter((c) => /^_g/.test(c.name))).toEqual([]);
      expect(await consentCookie(context, baseURL!)).toBeNull();
    });
  }

  test("el consentimiento por defecto (todo denegado) se encola en dataLayer antes de cualquier carga", async ({ page, context }) => {
    await stubGoogle(context);
    await page.goto("/");
    await expect(banner(page)).toBeVisible();
    const first = await page.evaluate(() => Array.from((window as unknown as { dataLayer: ArrayLike<unknown>[] }).dataLayer[0]));
    expect(first[0]).toBe("consent");
    expect(first[1]).toBe("default");
    expect(first[2]).toEqual({
      ad_storage: "denied",
      ad_user_data: "denied",
      ad_personalization: "denied",
      analytics_storage: "denied",
      functionality_storage: "granted",
      security_storage: "granted",
      wait_for_update: 500,
    });
  });

  test("teclado: el aviso es lo primero que alcanza el Tabulador y no roba el foco al cargar", async ({ page, isMobile }) => {
    test.skip(isMobile, "El recorrido con teclado se comprueba en escritorio");
    await page.goto("/");
    await expect(banner(page)).toBeVisible();
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
    await page.keyboard.press("Tab");
    await expect(banner(page).getByRole("link", { name: "Política de cookies" })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(banner(page).getByRole("button", { name: "Aceptar", exact: true })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(banner(page).getByRole("button", { name: "Rechazar", exact: true })).toBeFocused();
  });

  test("«Aceptar» y «Rechazar» tienen el mismo tamaño y estilo, y hay «Configurar» y enlace a la política", async ({ page }) => {
    await page.goto("/");
    const a = await banner(page).getByRole("button", { name: "Aceptar", exact: true }).boundingBox();
    const r = await banner(page).getByRole("button", { name: "Rechazar", exact: true }).boundingBox();
    expect(a && r).toBeTruthy();
    expect(Math.round(a!.height)).toBe(Math.round(r!.height));
    expect(Math.abs(a!.width - r!.width)).toBeLessThanOrEqual(1);
    const style = (name: string) =>
      banner(page).getByRole("button", { name, exact: true }).evaluate((el) => {
        const s = getComputedStyle(el);
        return [s.backgroundColor, s.color, s.borderColor, s.fontWeight, s.fontSize].join("|");
      });
    expect(await style("Aceptar")).toBe(await style("Rechazar"));
    await expect(banner(page).getByRole("button", { name: "Configurar", exact: true })).toBeVisible();
    await expect(banner(page).getByRole("link", { name: "Política de cookies" })).toHaveAttribute("href", "/legal/cookies/");
  });

  test("el aviso no bloquea el contenido: se puede seguir leyendo y navegando sin contestar", async ({ page }) => {
    await page.goto("/");
    await expect(banner(page)).toBeVisible();
    await page.getByRole("link", { name: /Calculadoras|Herramientas/i }).first().waitFor();
    await expect(page.locator("h1").first()).toBeVisible();
    expect(await page.evaluate(() => document.body.hasAttribute("inert") || document.querySelector("main")?.hasAttribute("inert"))).toBeFalsy();
  });
});

test.describe("Elección del visitante", () => {
  test("«Aceptar»: se pide gtm.js, se guarda la elección y no se vuelve a preguntar", async ({ page, context, baseURL }) => {
    const google = await stubGoogle(context);
    await page.goto("/");
    await banner(page).getByRole("button", { name: "Aceptar", exact: true }).click();
    await expect(banner(page)).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => (window as unknown as { __gtmMock?: boolean }).__gtmMock)).toBe(true);
    expect(await consentCookie(context, baseURL!)).toMatchObject({ v: CONSENT_VERSION, analytics: true, marketing: true });
    // El consentimiento se actualiza a «granted» y la secuencia respeta el orden: default → update → gtm.js.
    const layer = await page.evaluate(() => (window as unknown as { dataLayer: ArrayLike<unknown>[] }).dataLayer.map((x) => Array.from(x).slice(0, 2).join(":")));
    expect(layer.indexOf("consent:default")).toBe(0);
    expect(layer.indexOf("consent:update")).toBeGreaterThan(0);

    google.length = 0;
    await page.reload();
    await expect(page.locator("main").first()).toBeVisible();
    await expect.poll(() => google.some((u) => GTM_URL.test(u))).toBe(true);
    await expect(banner(page)).toHaveCount(0);
  });

  test("«Rechazar»: consentimiento denegado, solo gtm.js y no se vuelve a preguntar", async ({ page, context, baseURL }) => {
    const google = await stubGoogle(context);
    await page.goto("/");
    await banner(page).getByRole("button", { name: "Rechazar", exact: true }).click();
    await expect(banner(page)).toHaveCount(0);
    await settle(page);
    expect(await consentCookie(context, baseURL!)).toMatchObject({ analytics: false, marketing: false });
    await page.reload();
    await expect(page.locator("main").first()).toBeVisible();
    await settle(page);
    await expect(banner(page)).toHaveCount(0);
    expect(google.length).toBeGreaterThan(0);
    expect(google.every((u) => GTM_URL.test(u)), google.join(" ")).toBe(true);
  });

  test("elección guardada con otra versión: se vuelve a preguntar y no se carga Google", async ({ page, context }) => {
    const google = await stubGoogle(context);
    await seedConsent(context, true, true, CONSENT_VERSION - 1);
    await page.goto("/");
    await expect(banner(page)).toBeVisible();
    await settle(page);
    expect(google.length).toBeGreaterThan(0);
    expect(google.every((u) => GTM_URL.test(u)), google.join(" ")).toBe(true);
  });

  test("«Configurar»: categorías (analítica y publicidad apagadas), guardar la selección y reabrir desde el pie", async ({ page, context, baseURL }) => {
    const google = await stubGoogle(context);
    await page.goto("/");
    await banner(page).getByRole("button", { name: "Configurar", exact: true }).click();
    await expect(panel(page)).toBeVisible();
    const necesarias = panel(page).getByRole("checkbox", { name: /Necesarias/ });
    await expect(necesarias).toBeChecked();
    await expect(necesarias).toBeDisabled();
    await expect(panel(page).getByRole("checkbox", { name: /Analítica/ })).not.toBeChecked();
    await expect(panel(page).getByRole("checkbox", { name: /Publicidad/ })).not.toBeChecked();

    await panel(page).getByRole("checkbox", { name: /Analítica/ }).check();
    await panel(page).getByRole("button", { name: "Guardar selección" }).click();
    await expect(panel(page)).toHaveCount(0);
    expect(await consentCookie(context, baseURL!)).toMatchObject({ analytics: true, marketing: false });

    // El pie reabre el panel con la elección actual y se puede retirar el consentimiento.
    await page.getByRole("button", { name: "Configurar cookies" }).click();
    await expect(panel(page)).toBeVisible();
    await expect(panel(page).getByRole("checkbox", { name: /Analítica/ })).toBeChecked();
    await panel(page).getByRole("button", { name: "Rechazar todas" }).click();
    await expect(panel(page)).toHaveCount(0);
    expect(await consentCookie(context, baseURL!)).toMatchObject({ analytics: false, marketing: false });
    expect(google.filter((u) => GTM_URL.test(u))).toHaveLength(1);
  });

  test("teclado: el panel atrapa el foco, Escape lo cierra sin guardar y el aviso sigue ahí", async ({ page, isMobile }) => {
    test.skip(isMobile, "El recorrido con teclado se comprueba en escritorio");
    await page.goto("/");
    await banner(page).getByRole("button", { name: "Configurar", exact: true }).focus();
    await page.keyboard.press("Enter");
    await expect(panel(page)).toBeVisible();
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press("Tab");
      // Dentro del diálogo, o fuera de la página (el navegador): nunca en el contenido de detrás.
      expect(await page.evaluate(() => !!document.activeElement?.closest("dialog") || document.activeElement === document.body)).toBe(true);
    }
    await page.keyboard.press("Escape");
    await expect(panel(page)).toHaveCount(0);
    await expect(banner(page)).toBeVisible();
  });

  test("el pie de la política de cookies también reabre el panel", async ({ page, context }) => {
    await stubGoogle(context);
    await seedConsent(context, false, false);
    await page.goto("/legal/cookies/");
    await expect(banner(page)).toHaveCount(0);
    await page.getByRole("main").getByRole("button", { name: "Configurar cookies" }).click();
    await expect(panel(page)).toBeVisible();
  });
});

test.describe("Accesibilidad (WCAG 2.2 AA)", () => {
  test("aviso de primera capa sin violaciones de axe", async ({ page }) => {
    await page.goto("/");
    await expect(banner(page)).toBeVisible();
    const r = await new AxeBuilder({ page }).withTags(AXE).analyze();
    expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(" | ")}`)).toEqual([]);
  });
  test("panel de configuración sin violaciones de axe", async ({ page }) => {
    await page.goto("/");
    await banner(page).getByRole("button", { name: "Configurar", exact: true }).click();
    await expect(panel(page)).toBeVisible();
    const r = await new AxeBuilder({ page }).withTags(AXE).analyze();
    expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(" | ")}`)).toEqual([]);
  });
  test("la política de cookies con el aviso visible, sin violaciones de axe", async ({ page }) => {
    await page.goto("/legal/cookies/");
    await expect(banner(page)).toBeVisible();
    const r = await new AxeBuilder({ page }).withTags(AXE).analyze();
    expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(" | ")}`)).toEqual([]);
  });
  test("móvil o escritorio: el aviso no desborda horizontalmente", async ({ page }) => {
    await page.goto("/");
    await expect(banner(page)).toBeVisible();
    // Solo el aviso: el hero de la portada ya desborda unos píxeles en móvil por sí mismo (decoración absoluta).
    const fits = await banner(page).evaluate((el) => {
      const r = el.getBoundingClientRect();
      return r.left >= 0 && r.right <= window.innerWidth + 0.5 && Array.from(el.querySelectorAll("*")).every((c) => c.getBoundingClientRect().right <= r.right + 0.5);
    });
    expect(fits).toBe(true);
  });
});

test.describe("Alcance: rutas privadas y de acceso nunca cargan Google", () => {
  for (const path of PRIVATE_ROUTES) {
    test(`${path}: sin aviso, sin dataLayer y sin peticiones a Google aunque haya consentimiento`, async ({ page, context }) => {
      const google = await stubGoogle(context);
      await seedConsent(context, true, true);
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      await page.waitForTimeout(600);
      await expect(banner(page)).toHaveCount(0);
      expect(await page.evaluate(() => typeof (window as unknown as { dataLayer?: unknown }).dataLayer)).toBe("undefined");
      expect(google).toEqual([]);
    });
  }

  test("las CSP de las rutas de acceso no abren ningún origen de Google; la de /precios/ (estricta y pública) sí", async ({ request }) => {
    for (const p of ["/acceso/", "/registro/", "/recuperar/", "/aceptar-condiciones/"]) {
      const csp = (await request.get(p)).headers()["content-security-policy"] ?? "";
      expect(csp, p).toContain("'strict-dynamic'");
      expect(csp, p).not.toMatch(/google/i);
    }
    const precios = (await request.get("/precios/")).headers()["content-security-policy"] ?? "";
    expect(precios).toContain("'strict-dynamic'");
    expect(precios).toMatch(/connect-src [^;]*https:\/\/www\.google-analytics\.com/);
  });

  test("/precios/ (CSP estricta con nonce): tras aceptar, el script de GTM que crea nuestro módulo lo permite 'strict-dynamic'", async ({ page, context }) => {
    const google = await stubGoogle(context);
    const violations: string[] = [];
    page.on("console", (m) => {
      if (/content security policy|violates the following/i.test(m.text())) violations.push(m.text().slice(0, 200));
    });
    await page.goto("/precios/");
    await expect(banner(page)).toBeVisible();
    await settle(page);
    expect(google.length).toBeGreaterThan(0);
    expect(google.every((u) => GTM_URL.test(u)), google.join(" ")).toBe(true);
    await banner(page).getByRole("button", { name: "Aceptar", exact: true }).click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __gtmMock?: boolean }).__gtmMock)).toBe(true);
    expect(violations).toEqual([]);
  });
});

test.describe("Sitio estático", () => {
  test("las páginas públicas siguen siendo estáticas y cacheables con el aviso montado", async ({ request }) => {
    for (const p of ["/", "/herramientas/", "/legal/cookies/"]) {
      const res = await request.get(p);
      const cc = res.headers()["cache-control"] ?? "";
      expect(cc, p).not.toMatch(/private|no-store/);
      expect(await res.text(), p).not.toContain("Cookies en asesoriafiscaldigital"); // el aviso se pinta tras hidratar
    }
  });
});
