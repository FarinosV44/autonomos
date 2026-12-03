import { expect, test, type Page } from "@playwright/test";

/**
 * Correos de acceso desde el servidor (src/server/auth/email-access.ts):
 * - «/auth/confirm/» (sin Supabase): corre siempre. Tipos no admitidos, token ausente y destinos externos → /acceso/?error=enlace
 *   o nunca fuera del sitio; HEAD no gasta el enlace.
 * - Formularios de alta, reenvío y «¿Has olvidado tu contraseña?»: necesitan E2E_AUTH_SERVERS=1 (servidores con Supabase
 *   «configurado» y el doble tests/e2e/mock-gotrue.mjs). Sin RESEND_API_KEY en esos servidores: modo Supabase (signUp, resend y
 *   resetPasswordForEmail desde el servidor). Nada se envía.
 */
const PORT = Number(process.env.E2E_PORT ?? 3217);
const OFF = `http://localhost:${PORT + 2}`;
const MOCK = "http://127.0.0.1:54321";
const authServers = process.env.E2E_AUTH_SERVERS === "1";
const HASH = "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c";

const location = (h: Record<string, string>) => new URL(h.location);

test.describe("/auth/confirm/", () => {
  test("tipo no admitido, sin token o sin Supabase → /acceso/?error=enlace, sin caché", async ({ request }) => {
    for (const q of [`?token_hash=${HASH}&type=invite`, `?token_hash=${HASH}&type=sms`, "?type=signup", `?token_hash=${HASH}&type=signup&next=%2Fapp%2F`]) {
      const r = await request.get(`/auth/confirm/${q}`, { maxRedirects: 0 });
      expect(r.status(), q).toBe(307);
      const to = location(r.headers());
      expect(to.pathname + to.search, q).toBe("/acceso/?error=enlace");
      expect(r.headers()["cache-control"], q).toContain("no-store");
    }
  });

  test("un destino externo nunca saca del sitio", async ({ request, baseURL }) => {
    for (const next of ["https://evil.example/", "//evil.example/", "/\\evil.example"]) {
      const r = await request.get(`/auth/confirm/?token_hash=${HASH}&type=recovery&next=${encodeURIComponent(next)}`, { maxRedirects: 0 });
      const to = location(r.headers());
      expect([new URL(baseURL!).host, "asesoriafiscaldigital.es"]).toContain(to.host);
    }
  });

  test("HEAD (analizadores de enlaces del correo) no verifica ni redirige", async ({ request }) => {
    const r = await request.head(`/auth/confirm/?token_hash=${HASH}&type=signup`, { maxRedirects: 0 });
    expect(r.status()).toBe(204);
    expect(r.headers()["location"]).toBeUndefined();
  });
});

type MockCall = { method: string; path: string; redirectTo: string | null; email: string | null; type: string | null; data: Record<string, unknown> | null; hasPassword: boolean; pkce: boolean };

async function serverCalls(page: Page, email: string): Promise<MockCall[]> {
  const r = await page.request.get(`${MOCK}/__calls`);
  return ((await r.json()) as MockCall[]).filter((c) => c.email === email);
}

/** Correo único por prueba y proyecto: las pruebas corren en paralelo contra el mismo doble. */
const uniqueEmail = (tag: string, project: string) => `${tag}-${project}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;

test.describe("Formularios de acceso con correo (acciones del servidor)", () => {
  test.skip(!authServers, "Requiere E2E_AUTH_SERVERS=1 y una compilación con Supabase configurado");

  test("/registro/: el alta sale del servidor (signUp con consentimiento y vuelta a /auth/callback/) y se puede reenviar", async ({ page }, info) => {
    const email = uniqueEmail("alta", info.project.name);
    const browserCalls: string[] = [];
    await page.route(`${MOCK}/auth/v1/**`, (route) => {
      browserCalls.push(new URL(route.request().url()).pathname);
      return route.fulfill({ status: 400, contentType: "application/json", body: "{}" });
    });
    await page.clock.install();
    await page.goto(`${OFF}/registro/`);
    await page.getByLabel("Correo electrónico").fill(email);
    await page.getByLabel("Contraseña", { exact: true }).fill("una frase larga y segura");
    await page.getByRole("checkbox").check();
    await page.getByRole("button", { name: "Crear cuenta" }).click();
    const screen = page.getByTestId("verify-email");
    await expect(screen.getByRole("heading", { name: "Revisa tu correo" })).toBeVisible();
    await expect(screen).toContainText(email);
    expect(browserCalls.filter((p) => /\/(signup|resend|recover)$/.test(p))).toEqual([]);

    const [signup] = await serverCalls(page, email);
    expect(signup).toMatchObject({ method: "POST", path: "/auth/v1/signup", hasPassword: true, pkce: true });
    expect(signup!.data).toMatchObject({ privacy_accepted: true });
    expect(new URL(signup!.redirectTo!).pathname).toBe("/auth/callback/");
    expect(new URL(signup!.redirectTo!).searchParams.get("next")).toBe("/app/bienvenida/");

    // Pasada la espera de 60 s, «Reenviar el correo» llama a resend (tipo signup) desde el servidor.
    // La cuenta atrás reprograma un temporizador por segundo tras cada render: se avanza segundo a segundo.
    for (let i = 0; i < 62; i++) await page.clock.runFor(1_000);
    await expect(screen.getByTestId("resend")).toBeEnabled();
    await screen.getByTestId("resend").click();
    await expect(screen.getByText("Correo reenviado. Revisa también el spam.")).toBeVisible();
    const resend = (await serverCalls(page, email)).find((c) => c.path === "/auth/v1/resend");
    expect(resend).toMatchObject({ method: "POST", type: "signup" });
  });

  test("/registro/: sin aceptar las condiciones no se llama a Supabase", async ({ page }, info) => {
    const email = uniqueEmail("sin-consent", info.project.name);
    await page.goto(`${OFF}/registro/`);
    await page.getByLabel("Correo electrónico").fill(email);
    await page.getByLabel("Contraseña", { exact: true }).fill("una frase larga y segura");
    await page.getByRole("button", { name: "Crear cuenta" }).click();
    await expect(page.getByText("tienes que aceptar las condiciones")).toBeVisible();
    expect(await serverCalls(page, email)).toEqual([]);
  });

  test("«¿Has olvidado tu contraseña?» → /recuperar/ → «Revisa tu correo» (recover desde el servidor hacia /app/nueva-contrasena/)", async ({ page }, info) => {
    const email = uniqueEmail("recuperar", info.project.name);
    await page.goto(`${OFF}/acceso/`);
    await page.getByRole("link", { name: "¿Has olvidado tu contraseña?" }).click();
    await expect(page).toHaveURL(/\/recuperar\/$/);
    await page.getByLabel("Correo electrónico").fill("no-es-correo");
    await page.getByRole("button", { name: "Enviar enlace" }).click();
    await expect(page.getByText(/formato nombre@dominio/)).toBeVisible();
    await page.getByLabel("Correo electrónico").fill(email);
    await page.getByRole("button", { name: "Enviar enlace" }).click();
    await expect(page.getByText("Si existe una cuenta con ese correo, recibirás un enlace para crear una contraseña nueva.")).toBeVisible();
    const [recover] = await serverCalls(page, email);
    expect(recover).toMatchObject({ method: "POST", path: "/auth/v1/recover", pkce: true });
    expect(new URL(recover!.redirectTo!).searchParams.get("next")).toBe("/app/nueva-contrasena/");
  });
});
