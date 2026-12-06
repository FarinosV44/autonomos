import { expect, test } from "@playwright/test";

/**
 * Todas las páginas del sitemap: Open Graph completo (imagen, sitio, idioma, tipo), título que no se trunca en Google
 * y descripción acotada. Next REEMPLAZA el openGraph del layout cuando una página define el suyo: aquí se ve si alguna lo pierde.
 */
test.describe("Metadatos de todas las páginas del sitemap", () => {
  test("og:image, og:site_name, og:locale y og:type en cada página; título y descripción dentro de límites", async ({ request }) => {
    test.setTimeout(180_000);
    const xml = await (await request.get("/sitemap.xml")).text();
    const paths = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]).pathname);
    expect(paths.length).toBeGreaterThan(50);
    const meta = (html: string, prop: string) =>
      html.match(new RegExp(`<meta[^>]+(?:property|name)="${prop}"[^>]+content="([^"]*)"`, "i"))?.[1] ?? html.match(new RegExp(`<meta[^>]+content="([^"]*)"[^>]+(?:property|name)="${prop}"`, "i"))?.[1];
    const problems: string[] = [];
    for (const path of paths) {
      const res = await request.get(path);
      if (res.status() !== 200) {
        problems.push(`${path}: HTTP ${res.status()}`);
        continue;
      }
      const html = await res.text();
      for (const prop of ["og:image", "og:site_name", "og:locale", "og:type", "twitter:image"]) if (!meta(html, prop)) problems.push(`${path}: falta ${prop}`);
      const title = html.match(/<title>([^<]*)<\/title>/)?.[1] ?? "";
      if (title.length > 65 || title.length < 25) problems.push(`${path}: título de ${title.length} caracteres («${title}»)`);
      const description = meta(html, "description") ?? "";
      if (description.length > 160) problems.push(`${path}: descripción de ${description.length} caracteres`);
    }
    expect(problems).toEqual([]);
  });
});

test.describe("Archivos de descubrimiento", () => {
  test("/favicon.ico es un icono y /.well-known/security.txt cumple el RFC 9116", async ({ request }) => {
    const ico = await request.get("/favicon.ico");
    expect(ico.status()).toBe(200);
    expect(ico.headers()["content-type"]).toContain("image/x-icon");
    const bytes = await ico.body();
    expect([...bytes.subarray(0, 4)]).toEqual([0, 0, 1, 0]);
    expect([...bytes.subarray(22, 26)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
    const sec = await request.get("/.well-known/security.txt");
    expect(sec.status()).toBe(200);
    expect(sec.headers()["content-type"]).toContain("text/plain");
    const txt = await sec.text();
    expect(txt).toMatch(/^Contact: mailto:\S+@\S+$/m);
    expect(txt).toMatch(/^Expires: \d{4}-\d{2}-\d{2}T/m);
  });
  test("la API y el MCP se anuncian en el dominio raíz y responden ahí", async ({ request }) => {
    const card = await (await request.get("/.well-known/mcp/server-card.json")).json();
    expect(card.endpoint).toMatch(/^https:\/\/asesoriafiscaldigital\.es\/api\/mcp$/);
    const spec = await (await request.get("/api/v1/openapi.json")).json();
    expect(spec.servers[0].url).toBe("https://asesoriafiscaldigital.es/api/v1");
    expect((await request.get("/llms.txt")).ok()).toBe(true);
    const mcp = await request.post("/api/mcp", { headers: { accept: "application/json, text/event-stream" }, data: { jsonrpc: "2.0", id: 1, method: "tools/list" } });
    expect(mcp.status()).toBe(200);
  });
});
