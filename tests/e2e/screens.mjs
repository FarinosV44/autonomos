// Capturas de las páginas principales en escritorio y móvil: node tests/e2e/screens.mjs [baseURL]
import { chromium } from "@playwright/test";
const base = process.argv[2] ?? "http://localhost:3217";
const pages = ["/", "/calculadora-autonomos/", "/calculadora-iva/", "/autonomo-o-sociedad-limitada/", "/calendario-fiscal/", "/herramientas/", "/precios/", "/mcp/"];
const browser = await chromium.launch({ channel: "chrome" });
for (const [name, viewport] of [["desktop", { width: 1366, height: 900 }], ["mobile", { width: 390, height: 844 }]]) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(`${e.message}`));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  for (const p of pages) {
    await page.goto(base + p, { waitUntil: "load" });
    const file = `docs/screenshots/${name}${p === "/" ? "-home" : p.replace(/\//g, "-").replace(/-$/, "")}.png`;
    await page.screenshot({ path: file, fullPage: true });
  }
  console.log(name, errors.length ? errors : "sin errores de consola");
  await ctx.close();
}
await browser.close();
