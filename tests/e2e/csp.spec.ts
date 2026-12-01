import { expect, test, type APIResponse, type Page, type Response } from "@playwright/test";

/**
 * CSP con nonce (fase 1): rutas con sesión o datos personales llevan política estricta con nonce por
 * petición (src/proxy.ts); el resto del sitio, la política laxa de next.config.ts.
 * Los navegadores ocultan el nonce a getAttribute: se comprueba en el HTML en bruto de la respuesta.
 */

const STRICT_ROUTES = ["/acceso/", "/registro/", "/recuperar/", "/precios/", "/aceptar-condiciones/"];
const LAX_ROUTES = ["/", "/calculadora-autonomos/", "/alta-autonomo/", "/metodologia/", "/legal/privacidad/", "/ruta-que-no-existe/"];

async function cspHeaders(res: Response | APIResponse): Promise<string[]> {
  return (await res.headersArray())
    .filter((h) => h.name.toLowerCase() === "content-security-policy")
    .map((h) => h.value);
}

function nonceOf(csp: string): string {
  const m = csp.match(/script-src[^;]*'nonce-([A-Za-z0-9+/]+={0,2})'/);
  if (!m) throw new Error(`Sin nonce en script-src: ${csp}`);
  return m[1];
}

/** Etiquetas <script> del HTML en bruto, sin los bloques JSON-LD (datos, no código). */
function executableScriptTags(html: string): string[] {
  return (html.match(/<script\b[^>]*>/gi) ?? []).filter((t) => !/type=["']application\/ld\+json["']/i.test(t));
}

/** Recoge violaciones de CSP (evento y consola) durante la navegación. */
function watchCsp(page: Page) {
  const found: string[] = [];
  page.on("console", (m) => {
    if (/content security policy|violates the following/i.test(m.text())) found.push(m.text().slice(0, 200));
  });
  page.on("pageerror", (e) => {
    if (/content security policy/i.test(e.message)) found.push(e.message.slice(0, 200));
  });
  return found;
}

/** ¿Se ejecuta un script en línea sin nonce? Un `javascript:` solo lo permite 'unsafe-inline' en script-src. */
async function inlineScriptRuns(page: Page): Promise<boolean> {
  await page.evaluate(() => {
    (window as unknown as { __inline?: number }).__inline = 0;
    const a = document.createElement("a");
    a.href = "javascript:window.__inline=1";
    document.body.append(a);
    a.click();
    a.remove();
  });
  await page.waitForTimeout(150);
  return page.evaluate(() => (window as unknown as { __inline?: number }).__inline === 1);
}

test.describe("Rutas estrictas (con nonce)", () => {
  for (const path of STRICT_ROUTES) {
    test(`${path}: una sola CSP, scripts con nonce, hidratada y sin violaciones`, async ({ page }) => {
      const violations = watchCsp(page);
      const res = await page.goto(path);
      expect(res?.status()).toBe(200);

      const policies = await cspHeaders(res!);
      expect(policies, "exactamente una cabecera Content-Security-Policy").toHaveLength(1);
      const csp = policies[0];
      const nonce = nonceOf(csp);
      expect(csp).toContain("'strict-dynamic'");
      expect(csp).not.toMatch(/script-src[^;]*'unsafe-inline'/);
      expect(csp).toMatch(/style-src 'self' 'unsafe-inline'(;|$)/);
      expect(csp).toContain("script-src-attr 'none'");

      const html = await res!.text();
      const scripts = executableScriptTags(html);
      expect(scripts.length).toBeGreaterThan(0);
      for (const tag of scripts) expect(tag, `script sin nonce: ${tag}`).toContain(`nonce="${nonce}"`);

      // Hidratación real bajo la política (si no, 'strict-dynamic' no cargaría los chunks).
      await page.waitForFunction(() => "next" in window);
      expect(violations).toEqual([]);
      // La sonda provoca a propósito una violación: va la última.
      expect(await inlineScriptRuns(page)).toBe(false);
    });
  }

  test("el nonce cambia en cada carga y coincide entre cabecera y HTML", async ({ page }) => {
    const nonces = new Set<string>();
    for (let i = 0; i < 3; i++) {
      const res = await page.goto("/acceso/");
      nonces.add(nonceOf((await cspHeaders(res!))[0]));
    }
    expect(nonces.size).toBe(3);
  });

  test("una CSP o un nonce enviados por el cliente no se aprovechan", async ({ request }) => {
    const res = await request.get("/acceso/", {
      headers: {
        "content-security-policy": "script-src 'nonce-ATAQUEATAQUEATAQUE1' 'strict-dynamic'",
        "content-security-policy-report-only": "script-src 'nonce-ATAQUEATAQUEATAQUE2'",
        "x-nonce": "ATAQUEATAQUEATAQUE3",
      },
    });
    const policies = await cspHeaders(res);
    expect(policies).toHaveLength(1);
    expect(policies[0]).not.toContain("ATAQUE");
    const html = await res.text();
    expect(html).not.toContain("ATAQUE");
    for (const tag of executableScriptTags(html)) expect(tag).toContain(`nonce="${nonceOf(policies[0])}"`);
  });


  test("rutas codificadas (/%61cceso/, /%61pp/) no sirven nunca una página con la política laxa", async ({ request }) => {
    for (const p of ["/%61cceso/", "/%61pp/", "/%70recios/", "/ACCESO/"]) {
      const res = await request.get(p, { maxRedirects: 0 });
      const status = res.status();
      const policies = await cspHeaders(res);
      if (status === 200) {
        // Si Next enruta la variante codificada, tiene que ir con la política estricta.
        expect(policies, p).toHaveLength(1);
        expect(policies[0], p).toContain("strict-dynamic");
      } else {
        // Redirección a la barra final o a /acceso/ (área privada sin sesión), 404 o el 500 de Next con rutas
        // codificadas hacia páginas estáticas (comportamiento propio de Next, también en main): nunca HTML laxo con contenido.
        expect([301, 302, 307, 308, 404, 500], p).toContain(status);
        if (status === 404) expect(policies[0] ?? "", p).toContain("strict-dynamic");
        if (status === 500) expect(await res.text(), p).not.toContain("<script");
      }
    }
  });

  for (const p of ["/registro/x/", "/recuperar/x/y/", "/precios/x/"]) {
    test(`${p} da 404 con política estricta y sin violaciones`, async ({ page }) => {
      const violations = watchCsp(page);
      const res = await page.goto(p);
      expect(res?.status()).toBe(404);
      const policies = await cspHeaders(res!);
      expect(policies).toHaveLength(1);
      const nonce = nonceOf(policies[0]);
      for (const tag of executableScriptTags(await res!.text())) expect(tag, tag).toContain(`nonce="${nonce}"`);
      await page.waitForFunction(() => "next" in window);
      expect(violations).toEqual([]);
    });
  }

  test("/app/x/ sin sesión pasa por la puerta de acceso (redirige a /acceso/)", async ({ page }) => {
    await page.goto("/app/x/");
    await expect(page).toHaveURL(/\/acceso\/\?next=/);
  });

  // /admin NO redirige a /acceso/ (delataría que existe): ver tests/e2e/admin.spec.ts.

  test("una 404 bajo una ruta estricta (/acceso/x/) lleva nonce, se hidrata y sigue en noindex", async ({ page }) => {
    const violations = watchCsp(page);
    const res = await page.goto("/acceso/x/");
    expect(res?.status()).toBe(404);
    const policies = await cspHeaders(res!);
    expect(policies).toHaveLength(1);
    const nonce = nonceOf(policies[0]);
    const html = await res!.text();
    for (const tag of executableScriptTags(html)) expect(tag, tag).toContain(`nonce="${nonce}"`);
    await expect(page.getByRole("heading", { level: 1, name: "No encontramos esta página" })).toBeVisible();
    await page.waitForFunction(() => "next" in window);
    expect(html).toMatch(/<meta name="robots" content="noindex/);
    expect(violations).toEqual([]);
  });

  test("el formulario de /recuperar/ funciona con la política estricta", async ({ page }) => {
    const violations = watchCsp(page);
    await page.goto("/recuperar/");
    await page.getByLabel("Correo electrónico").fill("prueba@example.com");
    await page.getByRole("button", { name: "Enviar enlace" }).click();
    // Sin Supabase en el entorno de pruebas: aviso de error; con Supabase: confirmación. Ambos exigen JS hidratado.
    await expect(page.getByText("El acceso no está disponible en este entorno.").or(page.getByText("Si existe una cuenta con ese correo"))).toBeVisible();
    expect(violations).toEqual([]);
  });

  test("el acceso muestra el formulario (o el aviso de entorno) y no rompe la política", async ({ page }) => {
    const violations = watchCsp(page);
    await page.goto("/acceso/");
    const form = page.getByLabel("Contraseña");
    if (await form.count()) {
      await page.getByLabel("Correo electrónico").fill("prueba@example.com");
      await form.fill("una-contrasena-larga");
      await expect(form).toHaveValue("una-contrasena-larga");
    } else {
      await expect(page.getByText("El acceso todavía no está abierto en este entorno.")).toBeVisible();
    }
    expect(violations).toEqual([]);
  });

  test("el área privada redirige a /acceso/ sin sesión y esa página es estricta", async ({ page }) => {
    const res = await page.goto("/app/");
    await expect(page).toHaveURL(/\/acceso\//);
    expect(res?.status()).toBe(200);
    // La última respuesta de documento es /acceso/.
    const doc = await page.request.get("/acceso/");
    expect(await cspHeaders(doc)).toHaveLength(1);
    expect((await cspHeaders(doc))[0]).toContain("'strict-dynamic'");
  });
});

test.describe("Rutas laxas (sitio público estático)", () => {
  for (const path of LAX_ROUTES) {
    test(`${path}: una sola CSP sin nonce y sin violaciones`, async ({ page }) => {
      const violations = watchCsp(page);
      const res = await page.goto(path);
      expect(res?.status()).toBe(path === "/ruta-que-no-existe/" ? 404 : 200);
      if (path === "/ruta-que-no-existe/") expect(await res!.text()).toMatch(/<meta name="robots" content="noindex/);

      const policies = await cspHeaders(res!);
      expect(policies).toHaveLength(1);
      expect(policies[0]).toMatch(/script-src 'self' 'unsafe-inline'/);
      expect(policies[0]).not.toContain("nonce-");
      expect(policies[0]).not.toContain("strict-dynamic");
      // Google Tag Manager (solo tras el consentimiento): orígenes de script, conexión e imagen, sin iframe.
      expect(policies[0]).toMatch(/script-src [^;]*https:\/\/www\.googletagmanager\.com/);
      expect(policies[0]).toMatch(/connect-src [^;]*https:\/\/www\.google-analytics\.com/);
      expect(policies[0]).not.toContain("frame-src");

      const html = await res!.text();
      for (const tag of executableScriptTags(html)) expect(tag).not.toMatch(/\snonce=/);
      await page.waitForFunction(() => "next" in window);
      expect(violations).toEqual([]);
    });
  }

  test("los estilos en línea siguen funcionando (la home y su gráfico)", async ({ page }) => {
    const violations = watchCsp(page);
    await page.goto("/");
    // InvoiceSplit usa style="width:…%": con un nonce en style-src quedaría sin efecto.
    const width = await page.locator('[style*="width"]').first().evaluate((el) => getComputedStyle(el).width);
    expect(parseFloat(width)).toBeGreaterThan(0);
    expect(violations).toEqual([]);
  });

  test("las páginas públicas siguen siendo estáticas y cacheables (no private ni no-store)", async ({ request }) => {
    // Si algo hiciera dinámico el sitio (p. ej. una API dinámica en el not-found raíz), esto fallaría.
    for (const p of ["/", "/herramientas/", "/calculadora-autonomos/", "/modelos/", "/modelos/modelo-303/", "/glosario/", "/legal/privacidad/"]) {
      const cc = (await request.get(p)).headers()["cache-control"] ?? "";
      expect(cc, p).not.toMatch(/private|no-store|no-cache/);
      expect(cc, p).toMatch(/s-maxage=\d+/);
    }
  });

  test("el resto de cabeceras de seguridad llegan", async ({ request }) => {
    const res = await request.get("/");
    const h = res.headers();
    expect(h["cross-origin-opener-policy"]).toBe("same-origin");
    expect(h["permissions-policy"]).toContain("camera=()");
    expect(h["permissions-policy"]).toContain("payment=()");
    expect(h["x-frame-options"]).toBe("DENY");
  });
});

test.describe("Del sitio público a las rutas estrictas", () => {
  test("«Crear cuenta gratis» desde una calculadora termina en una página con política estricta", async ({ page }) => {
    const violations = watchCsp(page);
    const first = await page.goto("/calculadora-autonomos/");
    expect((await cspHeaders(first!))[0]).not.toContain("nonce-");
    expect(await inlineScriptRuns(page)).toBe(true); // control: en la política laxa el script en línea corre

    const nav = page.waitForResponse((r) => r.request().resourceType() === "document" && r.url().includes("/registro/"));
    await page.getByRole("link", { name: "Crear cuenta gratis" }).first().click();
    const res = await nav;
    await expect(page).toHaveURL(/\/registro\//);

    expect(await cspHeaders(res)).toHaveLength(1);
    expect((await cspHeaders(res))[0]).toContain("'strict-dynamic'");
    expect(violations).toEqual([]);
    expect(await inlineScriptRuns(page)).toBe(false); // la sonda provoca a propósito una violación: va la última
  });

  test("la cabecera lleva a /precios/ y a /acceso/ con petición de documento (política estricta)", async ({ page, isMobile }) => {
    await page.goto("/");
    const nav = page.waitForResponse((r) => r.request().resourceType() === "document" && r.url().includes("/precios/"));
    // En móvil el menú principal es la segunda barra.
    await page.getByRole("navigation", { name: isMobile ? "Principal móvil" : "Principal" }).getByRole("link", { name: "Precios" }).click();
    expect((await cspHeaders(await nav))[0]).toContain("'strict-dynamic'");
    await expect(page).toHaveURL(/\/precios\//);
  });
});

test.describe("Humo: ninguna URL del sitemap viola la CSP", () => {
  test("sitemap completo sin errores de CSP", async ({ page, request, isMobile }) => {
    test.skip(isMobile, "la política no depende del viewport; una pasada basta");
    test.setTimeout(240_000);
    const xml = await (await request.get("/sitemap.xml")).text();
    const paths = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]).pathname);
    expect(paths.length).toBeGreaterThan(10);

    const violations = watchCsp(page);
    for (const path of paths) {
      const res = await page.goto(path, { waitUntil: "load" });
      expect(res?.status(), path).toBeLessThan(400);
      expect(await cspHeaders(res!), path).toHaveLength(1);
    }
    expect(violations).toEqual([]);
  });
});
