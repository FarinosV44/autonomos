import { expect, test } from "@playwright/test";

test.describe("Redirecciones del proxy", () => {
  test("www → dominio raíz con 301 y en un solo salto (barra final incluida)", async ({ request }) => {
    const host = { host: "www.asesoriafiscaldigital.es" };
    const a = await request.get("/precios", { headers: host, maxRedirects: 0 });
    expect(a.status()).toBe(301);
    expect(a.headers()["location"]).toBe("https://asesoriafiscaldigital.es/precios/");
    const b = await request.get("/blog/?pagina=2", { headers: host, maxRedirects: 0 });
    expect(b.status()).toBe(301);
    expect(b.headers()["location"]).toBe("https://asesoriafiscaldigital.es/blog/?pagina=2");
    const c = await request.get("/llms.txt", { headers: host, maxRedirects: 0 });
    expect(c.status()).toBe(301);
    expect(c.headers()["location"]).toBe("https://asesoriafiscaldigital.es/llms.txt");
  });
  test("el host canónico y el local no se redirigen nunca (sin bucle aunque falte o mienta X-Forwarded-Proto)", async ({ request }) => {
    expect((await request.get("/precios/", { maxRedirects: 0 })).status()).toBe(200);
    const variants: Array<Record<string, string>> = [{ host: "asesoriafiscaldigital.es" }, { host: "asesoriafiscaldigital.es", "x-forwarded-proto": "http" }, { host: "asesoriafiscaldigital.es", "x-forwarded-proto": "https" }];
    for (const headers of variants) {
      expect((await request.get("/precios/", { headers, maxRedirects: 0 })).status()).toBe(200);
    }
  });
  test("anónimo en /app/plan/?plan=digital: el login conserva la consulta en next", async ({ request }) => {
    const res = await request.get("/app/plan/?plan=digital", { maxRedirects: 0 });
    expect(res.status()).toBe(307);
    const loc = new URL(res.headers()["location"], "http://localhost");
    expect(loc.pathname).toBe("/acceso/");
    expect(loc.searchParams.get("next")).toBe("/app/plan/?plan=digital");
  });
});
