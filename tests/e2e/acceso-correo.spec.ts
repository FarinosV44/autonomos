import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * Correos de acceso (docs/EMAIL.md, apartado 3).
 * - «/auth/confirm/» sin Supabase: corre siempre. Página intermedia que NO verifica al cargar; tipos no admitidos o token
 *   ausente → «Enlace no válido».
 * - Con E2E_AUTH_SERVERS=1 (Supabase «configurado» con URL falsa; el navegador se simula con page.route): el botón verifica
 *   desde el NAVEGADOR (POST /auth/v1/verify) y lleva a `next` o al desafío MFA; alta, reenvío y «¿Has olvidado tu
 *   contraseña?» en el modo Supabase (sin RESEND_API_KEY) siguen saliendo del navegador como antes. Nada se envía.
 */
const AXE = ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"];
const PORT = Number(process.env.E2E_PORT ?? 3217);
const OFF = `http://localhost:${PORT + 2}`;
const SUPABASE = "http://127.0.0.1:54321";
const authServers = process.env.E2E_AUTH_SERVERS === "1";
const HASH = "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c";

test.describe("/auth/confirm/ (página intermedia)", () => {
  test("tipo no admitido o sin token → «Enlace no válido», sin botón", async ({ page }) => {
    for (const q of [`?token_hash=${HASH}&type=invite`, `?token_hash=${HASH}&type=magiclink`, "?type=signup", `?token_hash=corto&type=recovery`]) {
      const res = await page.goto(`/auth/confirm/${q}`);
      expect(res?.status(), q).toBe(200);
      await expect(page.getByRole("heading", { name: "Enlace no válido" }), q).toBeVisible();
      await expect(page.getByRole("button", { name: /confirmar mi cuenta|cambiar la contraseña/i }), q).toHaveCount(0);
    }
  });

  test("enlace bien formado: muestra el botón, no llama a Supabase al cargar, CSP estricta, noindex y axe limpio", async ({ page, request }) => {
    const supabaseCalls: string[] = [];
    page.on("request", (r) => {
      if (r.url().includes("/auth/v1/")) supabaseCalls.push(r.url());
    });
    await page.goto(`/auth/confirm/?token_hash=${HASH}&type=signup&next=%2Fapp%2Fbienvenida%2F`);
    await expect(page.getByRole("button", { name: "Confirmar mi cuenta" })).toBeVisible();
    await page.goto(`/auth/confirm/?token_hash=${HASH}&type=recovery&next=%2Fapp%2Fnueva-contrasena%2F`);
    await expect(page.getByRole("button", { name: "Continuar para cambiar la contraseña" })).toBeVisible();
    expect(supabaseCalls).toEqual([]);
    const r = await new AxeBuilder({ page }).withTags(AXE).analyze();
    expect(r.violations.map((v) => v.id)).toEqual([]);
    const res = await request.get(`/auth/confirm/?token_hash=${HASH}&type=signup`);
    expect(res.headers()["content-security-policy"]).toContain("'strict-dynamic'");
    expect(await res.text()).toMatch(/<meta name="robots" content="noindex, nofollow"/);
  });

  test("sin Supabase configurado, el botón dice que no está disponible", async ({ page }) => {
    test.skip(authServers, "La compilación con Supabase configurado no aplica");
    await page.goto(`/auth/confirm/?token_hash=${HASH}&type=recovery`);
    await page.getByRole("button", { name: "Continuar para cambiar la contraseña" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "no está disponible" })).toBeVisible();
  });
});

const b64url = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
/** Sesión de prueba (JWT sin firma válida: el navegador solo lo decodifica para leer el aal). */
function fakeSession(factors: { status: string; factor_type: string }[] = []) {
  const now = Math.floor(Date.now() / 1000);
  const user = { id: "00000000-0000-4000-8000-000000000001", aud: "authenticated", email: "ana@example.com", factors, app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() };
  const access_token = `${b64url({ alg: "HS256", typ: "JWT" })}.${b64url({ sub: user.id, aal: "aal1", amr: [{ method: "otp", timestamp: now }], exp: now + 3600, session_id: "s1", role: "authenticated" })}.${Buffer.from("firma-de-prueba").toString("base64url")}`;
  return { access_token, refresh_token: "r1", token_type: "bearer", expires_in: 3600, expires_at: now + 3600, user };
}

/** Simula GoTrue en el navegador y apunta las llamadas (método, ruta, cuerpo sin contraseña). */
async function mockGoTrue(page: Page, verify: { status: number; body: unknown }) {
  const calls: { path: string; body: Record<string, unknown>; redirectTo: string | null }[] = [];
  await page.route(`${SUPABASE}/auth/v1/**`, async (route) => {
    const u = new URL(route.request().url());
    let body: Record<string, unknown> = {};
    try {
      body = JSON.parse(route.request().postData() ?? "{}");
    } catch {}
    delete body.password;
    calls.push({ path: u.pathname, body, redirectTo: u.searchParams.get("redirect_to") });
    // El cliente del navegador puede pedir el usuario (con sus factores) además de leer la sesión guardada.
    if (u.pathname.endsWith("/user") && verify.status === 200) return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify((verify.body as { user: unknown }).user) });
    if (u.pathname.endsWith("/verify")) return route.fulfill({ status: verify.status, contentType: "application/json", body: JSON.stringify(verify.body) });
    if (u.pathname.endsWith("/signup")) return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ id: "u1", aud: "authenticated", email: body.email, identities: [{}], user_metadata: {} }) });
    if (u.pathname.endsWith("/resend") || u.pathname.endsWith("/recover")) return route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
    return route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ msg: "no simulado" }) });
  });
  return calls;
}

test.describe("Con Supabase configurado (navegador simulado)", () => {
  test.skip(!authServers, "Requiere E2E_AUTH_SERVERS=1 y una compilación con Supabase configurado");

  test("/auth/confirm/: el botón verifica DESDE EL NAVEGADOR y lleva a next saneado", async ({ page }) => {
    const calls = await mockGoTrue(page, { status: 200, body: fakeSession() });
    await page.goto(`${OFF}/auth/confirm/?token_hash=${HASH}&type=recovery&next=${encodeURIComponent("https://evil.example/")}`);
    expect(calls).toEqual([]);
    const nav = page.waitForRequest((r) => r.isNavigationRequest() && new URL(r.url()).pathname.startsWith("/app/"));
    await page.getByRole("button", { name: "Continuar para cambiar la contraseña" }).click();
    expect(new URL((await nav).url()).pathname).toBe("/app/nueva-contrasena/"); // destino externo → el de la recuperación
    const verify = calls.find((c) => c.path === "/auth/v1/verify");
    expect(verify?.body).toMatchObject({ token_hash: HASH, type: "recovery" });
  });

  test("/auth/confirm/: con segundo factor verificado → desafío MFA con el destino", async ({ page }) => {
    await mockGoTrue(page, { status: 200, body: fakeSession([{ status: "verified", factor_type: "totp" }]) });
    await page.goto(`${OFF}/auth/confirm/?token_hash=${HASH}&type=recovery&next=%2Fapp%2Fnueva-contrasena%2F`);
    const nav = page.waitForRequest((r) => r.isNavigationRequest() && new URL(r.url()).pathname.startsWith("/acceso/mfa/"));
    await page.getByRole("button", { name: "Continuar para cambiar la contraseña" }).click();
    expect(new URL((await nav).url()).searchParams.get("next")).toBe("/app/nueva-contrasena/");
  });

  test("/auth/confirm/: enlace caducado o usado → mensaje claro y enlace para pedir otro", async ({ page }) => {
    await mockGoTrue(page, { status: 403, body: { code: "otp_expired", error_code: "otp_expired", msg: "Email link is invalid or has expired" } });
    await page.goto(`${OFF}/auth/confirm/?token_hash=${HASH}&type=recovery`);
    await page.getByRole("button", { name: "Continuar para cambiar la contraseña" }).click();
    const alert = page.getByRole("alert").filter({ hasText: "El enlace ha caducado o ya se ha usado" });
    await expect(alert).toBeVisible();
    await expect(alert.getByRole("link", { name: "Pedir otro enlace" })).toHaveAttribute("href", "/recuperar/");
    await expect(page).toHaveURL(/\/auth\/confirm\//);
  });

  test("/registro/ (modo Supabase): alta y reenvío desde el navegador, con consentimiento y vuelta a /auth/callback/", async ({ page }) => {
    const calls = await mockGoTrue(page, { status: 400, body: {} });
    await page.clock.install();
    await page.goto(`${OFF}/registro/`);
    await page.getByLabel("Correo electrónico").fill("ana@example.com");
    await page.getByLabel("Contraseña", { exact: true }).fill("una frase larga y segura");
    await page.getByRole("checkbox").check();
    await page.getByRole("button", { name: "Crear cuenta" }).click();
    const screen = page.getByTestId("verify-email");
    await expect(screen.getByRole("heading", { name: "Revisa tu correo" })).toBeVisible();
    const signup = calls.find((c) => c.path === "/auth/v1/signup");
    expect(signup?.body.data).toMatchObject({ privacy_accepted: true });
    expect(new URL(signup!.redirectTo!).pathname).toBe("/auth/callback/");
    // La cuenta atrás reprograma un temporizador por segundo tras cada render: se avanza segundo a segundo.
    for (let i = 0; i < 62; i++) await page.clock.runFor(1_000);
    await expect(screen.getByTestId("resend")).toBeEnabled();
    await screen.getByTestId("resend").click();
    await expect(screen.getByText("Correo reenviado. Revisa también el spam.")).toBeVisible();
    expect(calls.find((c) => c.path === "/auth/v1/resend")?.body).toMatchObject({ type: "signup", email: "ana@example.com" });
  });

  test("/registro/: una contraseña de más de 72 bytes se rechaza en el formulario (sin llamar a Supabase)", async ({ page }) => {
    const calls = await mockGoTrue(page, { status: 400, body: {} });
    await page.goto(`${OFF}/registro/`);
    await page.getByLabel("Correo electrónico").fill("ana@example.com");
    // Primero la casilla: al salir del campo aparece el error de la contraseña y desplazaría la casilla.
    await page.getByRole("checkbox").check();
    await page.getByLabel("Contraseña", { exact: true }).fill("x".repeat(80));
    await page.getByRole("button", { name: "Crear cuenta" }).click();
    await expect(page.getByText(/demasiado larga/)).toBeVisible();
    expect(calls.filter((c) => c.path.endsWith("/signup"))).toEqual([]);
  });

  test("«¿Has olvidado tu contraseña?» → /recuperar/ → recover desde el navegador hacia /app/nueva-contrasena/", async ({ page }) => {
    const calls = await mockGoTrue(page, { status: 400, body: {} });
    await page.goto(`${OFF}/acceso/`);
    await page.getByRole("link", { name: "¿Has olvidado tu contraseña?" }).click();
    await expect(page).toHaveURL(/\/recuperar\/$/);
    await page.getByLabel("Correo electrónico").fill("no-es-correo");
    await page.getByRole("button", { name: "Enviar enlace" }).click();
    await expect(page.getByText(/formato nombre@dominio/)).toBeVisible();
    await page.getByLabel("Correo electrónico").fill("ana@example.com");
    await page.getByRole("button", { name: "Enviar enlace" }).click();
    await expect(page.getByText("Si existe una cuenta con ese correo, recibirás un enlace para crear una contraseña nueva.")).toBeVisible();
    const recover = calls.find((c) => c.path === "/auth/v1/recover");
    expect(recover?.body.email).toBe("ana@example.com");
    expect(new URL(recover!.redirectTo!).searchParams.get("next")).toBe("/app/nueva-contrasena/");
  });
});
