import { expect, test, type APIResponse, type Page, type Response } from "@playwright/test";

/**
 * Backoffice /admin: sin sesión de administrador (o sin Supabase, como en este entorno de pruebas) TODO
 * da la misma 404 que una ruta inexistente: sin redirección a /acceso/, sin pistas de que existe, con la
 * política estricta con nonce y fuera de los índices. El contenido real solo se ve con un admin autenticado
 * (pruebas de la guarda en tests/unit/admin-access.test.ts y de la base en tests/unit/admin-rls.test.ts).
 */
const ADMIN_PATHS = ["/admin/", "/admin/usuarios/", "/admin/usuarios/11111111-1111-4111-8111-111111111111/", "/admin/suscripciones/", "/admin/planes/", "/admin/consultas/", "/admin/consultas/11111111-1111-4111-8111-111111111111/", "/admin/contenido/", "/admin/sistema/", "/admin/auditoria/", "/admin/no-existe/"];

async function cspHeaders(res: Response | APIResponse): Promise<string[]> {
  return (await res.headersArray()).filter((h) => h.name.toLowerCase() === "content-security-policy").map((h) => h.value);
}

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

test.describe("/admin sin sesión de administrador", () => {
  for (const p of ADMIN_PATHS) {
    test(`${p} responde 404, sin redirigir, con nonce y noindex`, async ({ page }) => {
      const violations = watchCsp(page);
      const res = await page.goto(p);
      expect(res?.status(), p).toBe(404);
      // Sin redirección a la puerta de acceso: la URL no cambia.
      expect(new URL(page.url()).pathname).toBe(p);
      const policies = await cspHeaders(res!);
      expect(policies, "una sola CSP").toHaveLength(1);
      const nonce = policies[0].match(/script-src[^;]*'nonce-([A-Za-z0-9+/]+={0,2})'/)?.[1];
      expect(nonce, "CSP con nonce").toBeTruthy();
      expect(policies[0]).toContain("'strict-dynamic'");
      expect(policies[0]).not.toMatch(/script-src[^;]*'unsafe-inline'/);
      const html = await res!.text();
      for (const tag of (html.match(/<script\b[^>]*>/gi) ?? []).filter((t) => !/application\/ld\+json/i.test(t))) expect(tag).toContain(`nonce="${nonce}"`);
      expect(res!.headers()["x-robots-tag"] ?? "").toMatch(/noindex/i);
      expect(res!.headers()["cache-control"] ?? "").toMatch(/no-store/);
      // Mismo cuerpo que cualquier 404: nada del backoffice.
      await expect(page.getByRole("heading", { level: 1, name: "No encontramos esta página" })).toBeVisible();
      expect(html).not.toMatch(/Backoffice|Saltar al contenido/);
      await page.waitForFunction(() => "next" in window);
      expect(violations).toEqual([]);
    });
  }

  /** HTML completo (incluido el flujo RSC) con el nonce de la petición normalizado. */
  async function normalized(res: import("@playwright/test").APIResponse): Promise<string> {
    const csp = res.headers()["content-security-policy"] ?? "";
    const nonce = csp.match(/'nonce-([A-Za-z0-9+/]+={0,2})'/)?.[1];
    const html = await res.text();
    // Lo único que el flujo RSC repite de la petición es la propia ruta pedida (\"c\":[\"\",\"admin\",\"usuarios\",\"\"]): se normaliza.
    return (nonce ? html.split(nonce).join("NONCE") : html).replace(/\\"c\\":\[[^\]]*\]/, '\\"c\\":[ROUTE]');
  }

  test("el anónimo recibe EXACTAMENTE la misma 404 (HTML y árbol RSC) en cualquier ruta, método y exportación", async ({ request }) => {
    const paths = ["/admin/usuarios/", "/admin/sistema/", "/admin/usuarios/11111111-1111-4111-8111-111111111111/", "/admin/auditoria/?accion=x", "/admin/lo-que-sea/", "/admin/usuarios/export/?q=a"];
    const bodies = await Promise.all(paths.map(async (p) => {
      const res = await request.get(p, { maxRedirects: 0 });
      expect(res.status(), p).toBe(404);
      expect(res.headers()["content-type"] ?? "", p).not.toContain("text/csv");
      return normalized(res);
    }));
    for (const [i, body] of bodies.entries()) expect(body === bodies[0], paths[i]).toBe(true);
    expect(bodies[0]).not.toMatch(/Backoffice|usuarios|sistema|auditoria|protected/i);
    // Cualquier método.
    for (const method of ["POST", "PUT", "DELETE"] as const) {
      const res = await request.fetch("/admin/usuarios/", { method, data: {}, maxRedirects: 0 });
      expect(res.status(), method).toBe(404);
    }
  });

  test("las variantes de la ruta tampoco filtran nada", async ({ request }) => {
    for (const p of ["/ADMIN/usuarios/", "/%61dmin/usuarios/"]) {
      const res = await request.get(p, { maxRedirects: 0 });
      expect([404, 308, 500], p).toContain(res.status());
      if (res.status() === 404) expect(res.headers()["content-type"] ?? "").not.toContain("text/csv");
      if (res.status() === 308) expect(res.headers().location ?? "", p).not.toMatch(/acceso/);
      if (res.status() === 500) expect(await res.text(), p).not.toContain("<script");
    }
  });

  test("/admin no figura en el sitemap, ni en robots.txt (listarlo delataría la ruta), ni se enlaza desde el sitio público", async ({ request }) => {
    const sitemap = await (await request.get("/sitemap.xml")).text();
    expect(sitemap).not.toContain("/admin");
    const home = await (await request.get("/")).text();
    expect(home).not.toMatch(/href="\/admin/);
    const robots = await (await request.get("/robots.txt")).text();
    expect(robots).not.toMatch(/admin/i);
  });
});
