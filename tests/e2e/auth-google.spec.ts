import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * Acceso con Google y pantallas de acceso/registro.
 *
 * - «Callback» (sin Supabase): corre siempre.
 * - «Pantallas» (con Supabase «configurado» y bandera ON/OFF): necesita E2E_AUTH_SERVERS=1 y una compilación con
 *   NEXT_PUBLIC_SUPABASE_URL/ANON_KEY (ver playwright.config.ts y docs/AUTH-GOOGLE.md). Los servidores E2E_PORT+1 (bandera ON)
 *   y E2E_PORT+2 (bandera OFF) usan una URL de Supabase falsa: las llamadas a GoTrue se simulan con page.route y se comprueban
 *   los parámetros (PKCE, redirect_to) de la navegación hacia /auth/v1/authorize.
 */
const AXE = ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"];
const PORT = Number(process.env.E2E_PORT ?? 3217);
const ON = `http://localhost:${PORT + 1}`;
const OFF = `http://localhost:${PORT + 2}`;
const SUPABASE = "http://127.0.0.1:54321";
const authServers = process.env.E2E_AUTH_SERVERS === "1";

const location = (h: Record<string, string>) => new URL(h.location);

test.describe("/auth/callback/", () => {
  test("error del proveedor → /acceso/ con mensaje, sin caché y sin Referer completo", async ({ request }) => {
    const r = await request.get("/auth/callback/?error=access_denied&error_description=el+usuario+cancel%C3%B3", { maxRedirects: 0 });
    expect(r.status()).toBe(307);
    const to = location(r.headers());
    expect(to.pathname + to.search).toBe("/acceso/?error=google_cancelado");
    expect(r.headers()["cache-control"]).toContain("no-store");
    expect(r.headers()["referrer-policy"]).toMatch(/^(no-referrer|strict-origin)/);
  });

  test("sin código, o con un destino externo, nunca sale del sitio", async ({ request }) => {
    for (const q of ["", "?next=https://evil.example/", "?code=x&next=//evil.example/", "?code=x&next=/\\evil.example"]) {
      const r = await request.get(`/auth/callback/${q}`, { maxRedirects: 0 });
      expect(r.status(), q).toBe(307);
      const to = location(r.headers());
      expect(to.pathname, q).toBe("/acceso/");
      expect(to.search, q).toBe("?error=enlace");
      expect(to.hostname, q).not.toContain("evil");
      expect(r.headers()["cache-control"], q).toContain("no-store");
    }
  });
});

test.describe("/aceptar-condiciones/ sin sesión", () => {
  test("pide sesión y no sale del sitio; lleva CSP estricta con nonce y noindex", async ({ request, page }) => {
    const r = await request.get("/aceptar-condiciones/", { maxRedirects: 0 });
    expect([307, 302, 200]).toContain(r.status());
    expect(r.headers()["content-security-policy"] ?? "").toContain("'strict-dynamic'");
    await page.goto("/aceptar-condiciones/");
    await expect(page).toHaveURL(/\/acceso\/(\?next=%2Faceptar-condiciones%2F)?$/);
  });

  test("las rutas hijas dan 404 con CSP estricta", async ({ request }) => {
    const r = await request.get("/aceptar-condiciones/x/", { maxRedirects: 0 });
    expect(r.status()).toBe(404);
    expect(r.headers()["content-security-policy"] ?? "").toContain("'strict-dynamic'");
  });

  test("/app/ sin sesión sigue yendo a /acceso/ (la puerta no se salta con la sesión ausente)", async ({ page }) => {
    await page.goto("/app/");
    await expect(page).toHaveURL(/\/acceso\/\?next=/);
  });
});

async function watchCsp(page: Page) {
  const found: string[] = [];
  page.on("console", (m) => {
    if (/content security policy|violates the following/i.test(m.text())) found.push(m.text().slice(0, 200));
  });
  page.on("pageerror", (e) => {
    if (/content security policy/i.test(e.message)) found.push(e.message.slice(0, 200));
  });
  return found;
}

/** Simula GoTrue: el alta responde bien y el reenvío también. */
async function mockGoTrue(page: Page) {
  const calls: string[] = [];
  await page.route(`${SUPABASE}/auth/v1/**`, async (route) => {
    const u = new URL(route.request().url());
    calls.push(`${route.request().method()} ${u.pathname}`);
    if (u.pathname.endsWith("/authorize")) return route.fulfill({ status: 200, contentType: "text/html", body: "<h1>Google (simulado)</h1>" });
    if (u.pathname.endsWith("/signup")) return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ id: "u1", aud: "authenticated", email: "ana@example.com", identities: [{}], user_metadata: {} }) });
    if (u.pathname.endsWith("/resend")) return route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
    return route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ msg: "no simulado" }) });
  });
  return calls;
}

test.describe("Pantallas de acceso y registro", () => {
  test.skip(!authServers, "Requiere E2E_AUTH_SERVERS=1 y una compilación con Supabase configurado");

  for (const path of ["/acceso/", "/registro/"]) {
    test(`${path} con la bandera ON muestra «Continuar con Google» y el separador`, async ({ page }) => {
      await page.goto(`${ON}${path}`);
      await expect(page.getByRole("button", { name: "Continuar con Google" })).toBeVisible();
      await expect(page.getByRole("separator", { name: "o con tu correo" })).toBeVisible();
      await expect(page.getByLabel("Correo electrónico")).toBeVisible();
    });

    test(`${path} con la bandera OFF no muestra Google (ni separador) y el formulario sigue`, async ({ page }) => {
      await page.goto(`${OFF}${path}`);
      await expect(page.getByLabel("Correo electrónico")).toBeVisible();
      await expect(page.getByRole("button", { name: /google/i })).toHaveCount(0);
      await expect(page.getByRole("separator")).toHaveCount(0);
      await expect(page.getByText(/google/i)).toHaveCount(0);
    });

    for (const [name, base] of [["ON", ON], ["OFF", OFF]] as const) {
      test(`${path} (${name}): axe sin violaciones WCAG 2.2 AA`, async ({ page }) => {
        await page.goto(`${base}${path}`);
        await page.getByLabel("Correo electrónico").waitFor();
        const r = await new AxeBuilder({ page }).withTags(AXE).analyze();
        expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(" | ")}`)).toEqual([]);
      });
    }

    test(`${path}: CSP estricta sin violaciones y sin Google en form-action ni connect-src`, async ({ page, request }) => {
      const found = await watchCsp(page);
      const res = await request.get(`${ON}${path}`);
      const csp = res.headers()["content-security-policy"] ?? "";
      expect(csp).toContain("'strict-dynamic'");
      expect(csp).not.toMatch(/google/i);
      await page.goto(`${ON}${path}`);
      await page.getByRole("button", { name: "Continuar con Google" }).waitFor();
      expect(found).toEqual([]);
    });
  }

  test("/registro/: el aviso RGPD de primera capa aparece una sola vez, justo bajo la casilla de términos, y Google anuncia la aceptación posterior", async ({ page }) => {
    // Diseño aprobado en f03519f (al estilo DECA): en el alta el aviso va bajo la casilla, no junto al botón de Google.
    await page.goto(`${ON}/registro/`);
    const notice = page.getByTestId("data-protection-notice");
    await expect(notice).toHaveCount(1);
    await expect(notice).toBeVisible();
    for (const t of ["Responsable", "Finalidad", "Base jurídica", "Derechos"]) await expect(notice).toContainText(t);
    await expect(page.getByRole("button", { name: "Continuar con Google" })).toHaveAccessibleDescription(/te pediremos que aceptes las condiciones/);
    const consent = (await page.getByRole("checkbox").first().boundingBox())!;
    const n = (await notice.boundingBox())!;
    expect(n.y).toBeGreaterThan(consent.y);
    expect(n.y - (consent.y + consent.height)).toBeLessThan(160);
  });

  for (const path of ["/acceso/"]) {
    test(`${path}: el aviso RGPD de primera capa está junto al botón de Google (una sola vez) y anuncia la aceptación posterior`, async ({ page }) => {
      await page.goto(`${ON}${path}`);
      const notice = page.getByTestId("data-protection-notice");
      await expect(notice).toHaveCount(1);
      await expect(notice).toBeVisible();
      for (const t of ["Responsable", "Finalidad", "Base jurídica", "Derechos"]) await expect(notice).toContainText(t);
      await expect(page.getByRole("button", { name: "Continuar con Google" })).toHaveAccessibleDescription(/te pediremos que aceptes las condiciones/);
      const box = async (l: ReturnType<Page["locator"]>) => (await l.boundingBox())!;
      const b = await box(page.getByRole("button", { name: "Continuar con Google" }));
      const n = await box(notice);
      expect(n.y).toBeGreaterThan(b.y);
      expect(n.y - (b.y + b.height)).toBeLessThan(160);
    });
  }

  test("/registro/: abre /authorize con PKCE y vuelve a /auth/callback/ (la CSP no lo bloquea)", async ({ page, context }) => {
    const found = await watchCsp(page);
    await mockGoTrue(page);
    await page.goto(`${ON}/registro/`);
    const authorize = page.waitForRequest((r) => new URL(r.url()).pathname === "/auth/v1/authorize");
    await page.getByRole("button", { name: "Continuar con Google" }).click();
    const u = new URL((await authorize).url());
    expect(u.searchParams.get("provider")).toBe("google");
    expect(u.searchParams.get("code_challenge")).toBeTruthy();
    expect(u.searchParams.get("code_challenge_method")).toBe("s256");
    expect(u.searchParams.get("prompt")).toBe("select_account");
    expect(u.searchParams.get("redirect_to")).toBe(`${ON}/auth/callback/?next=%2Fapp%2Fbienvenida%2F`);
    await expect(page.getByRole("heading", { name: "Google (simulado)" })).toBeVisible();
    // Verificador PKCE en cookie; ya no hay cookie de aceptación (la pide /aceptar-condiciones/ tras entrar).
    const cookies = await context.cookies(ON);
    expect(cookies.some((c) => /code-verifier/.test(c.name))).toBe(true);
    expect(cookies.some((c) => c.name === "afd_pc")).toBe(false);
    expect(found).toEqual([]);
  });

  test("/acceso/?next=…: el destino viaja codificado y uno externo cae en /app/", async ({ page }) => {
    await mockGoTrue(page);
    for (const [next, expected] of [
      ["/app/libros/?y=2026", "%2Fapp%2Flibros%2F%3Fy%3D2026"],
      ["https://evil.example/", "%2Fapp%2F"],
    ] as const) {
      await page.goto(`${ON}/acceso/?next=${encodeURIComponent(next)}`);
      const authorize = page.waitForRequest((r) => new URL(r.url()).pathname === "/auth/v1/authorize");
      await page.getByRole("button", { name: "Continuar con Google" }).click();
      const u = new URL((await authorize).url());
      expect(u.searchParams.get("redirect_to"), next).toBe(`${ON}/auth/callback/?next=${expected}`);
    }
  });

  test("/acceso/?error=google muestra el mensaje; un código inventado no muestra nada", async ({ page }) => {
    await page.goto(`${ON}/acceso/?error=google`);
    await expect(page.getByRole("alert").filter({ hasText: "No hemos podido iniciar sesión con Google" })).toBeVisible();
    await page.goto(`${ON}/acceso/?error=%3Cimg%20src%3Dx%3E`);
    await page.getByLabel("Correo electrónico").waitFor();
    await expect(page.getByRole("alert").filter({ hasText: /\S/ })).toHaveCount(0);
  });

  test("/registro/ (sin Google): aviso RGPD de primera capa y casilla de términos con enlaces legales", async ({ page }) => {
    await page.goto(`${OFF}/registro/`);
    const notice = page.getByTestId("data-protection-notice");
    for (const t of ["Responsable", "Finalidad", "Base jurídica", "Derechos"]) await expect(notice).toContainText(t);
    await expect(notice.getByRole("link", { name: /política de privacidad/ })).toHaveAttribute("href", "/legal/privacidad/");
    // Casilla única «Acepto los términos y condiciones y la política de privacidad» (f03519f); el aviso legal sigue enlazado en la página.
    for (const href of ["/legal/condiciones/", "/legal/privacidad/"]) await expect(page.locator(`label a[href="${href}"]`)).toHaveCount(1);
    await expect(page.locator(`a[href="/legal/aviso-legal/"]`).first()).toBeAttached();
    for (const href of ["/legal/condiciones/", "/legal/aviso-legal/", "/legal/privacidad/"]) {
      const r = await page.request.get(`${OFF}${href}`);
      expect(r.status(), href).toBe(200);
    }
  });

  test("/registro/: la casilla es obligatoria para crear la cuenta con correo", async ({ page }) => {
    const calls = await mockGoTrue(page);
    await page.goto(`${OFF}/registro/`);
    await page.getByLabel("Correo electrónico").fill("ana@example.com");
    await page.getByLabel("Contraseña", { exact: true }).fill("una frase larga y segura");
    await page.getByRole("button", { name: "Crear cuenta" }).click();
    await expect(page.getByText("tienes que aceptar las condiciones")).toBeVisible();
    await expect(page.getByRole("checkbox")).toBeFocused();
    expect(calls).toEqual([]);
  });

  test("/registro/: alta con correo → «Revisa tu correo» (reenvío con espera, corregir dirección) y axe limpio", async ({ page }) => {
    const calls = await mockGoTrue(page);
    await page.goto(`${OFF}/registro/`);
    await page.getByLabel("Correo electrónico").fill("ana@example.com");
    await page.getByLabel("Contraseña", { exact: true }).fill("una frase larga y segura");
    await page.getByRole("checkbox").check();
    await page.getByRole("button", { name: "Crear cuenta" }).click();
    const screen = page.getByTestId("verify-email");
    await expect(screen.getByRole("heading", { name: "Revisa tu correo" })).toBeFocused();
    await expect(screen).toContainText("ana@example.com");
    await expect(screen.getByTestId("resend")).toBeDisabled();
    await expect(screen).toContainText("Podrás reenviarlo en");
    // Sin RESEND_API_KEY (modo Supabase) el alta sale del navegador, como siempre.
    expect(calls.some((c) => c.endsWith("/signup"))).toBe(true);
    const r = await new AxeBuilder({ page }).withTags(AXE).analyze();
    expect(r.violations.map((v) => v.id)).toEqual([]);
    await screen.getByRole("button", { name: "Me he equivocado de correo" }).click();
    await expect(page.getByLabel("Correo electrónico")).toBeFocused();
    await expect(page.getByLabel("Correo electrónico")).toHaveValue("ana@example.com");
  });

  test("la contraseña se puede mostrar y ocultar con el teclado", async ({ page }) => {
    await page.goto(`${OFF}/acceso/`);
    const pw = page.getByLabel("Contraseña", { exact: true });
    await expect(pw).toHaveAttribute("type", "password");
    const toggle = page.getByRole("button", { name: "Mostrar contraseña" });
    await toggle.focus();
    await page.keyboard.press("Enter");
    await expect(pw).toHaveAttribute("type", "text");
    await expect(page.getByRole("button", { name: "Ocultar contraseña" })).toHaveAttribute("aria-pressed", "true");
  });
});
