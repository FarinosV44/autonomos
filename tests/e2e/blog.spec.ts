import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/** Entradas del blog (src/content/blog-posts.ts) con su h1. */
const POSTS: Array<[string, string]> = [
  [`requerimiento-hacienda-autonomo`, `Requerimiento de Hacienda siendo autónomo: qué hacer y en qué plazo`],
  [`cierre-ano-fiscal-autonomos`, `Cierre del año fiscal para autónomos: qué revisar antes del 31 de diciembre`],
  [`declaraciones-enero-cuarto-trimestre`, `Cuarto trimestre de 2026: cuándo se paga el IVA y qué más vence`],
  [`gastos-antes-fin-de-ano-autonomos`, `Gastos que puedes adelantar antes del 31 de diciembre (y los que no conviene forzar)`],
  [`regularizacion-cuota-autonomos`, `Regularización de la cuota de autónomos: cómo funciona y qué se sabe de 2027`],
  [`renuncia-modulos-2027`, `Renunciar a módulos para 2027: plazo hasta el 31 de diciembre y cómo decidir`],
  [`verifactu-2027`, `VeriFactu en 2027: qué plazos te afectan de verdad como autónomo`],
];

async function jsonLd(page: Page): Promise<Array<Record<string, unknown>>> {
  const raw = await page.locator(`script`).evaluateAll((els) => els.filter((e) => e.getAttribute(`type`) === `application/ld+json`).map((e) => e.textContent ?? ``));
  return raw.flatMap((r) => {
    const v = JSON.parse(r);
    return Array.isArray(v) ? v : [v];
  });
}

async function noHorizontalOverflow(page: Page) {
  const { scroll, width } = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, width: window.innerWidth }));
  expect(scroll, `scrollWidth ${scroll} > ${width}`).toBeLessThanOrEqual(width);
}

async function axe(page: Page) {
  const results = await new AxeBuilder({ page }).withTags([`wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa`]).analyze();
  expect(results.violations).toEqual([]);
}

test.describe(`Blog`, () => {
  for (const [slug, h1] of POSTS) {
    const path = `/blog/${slug}/`;
    test(`${path}: un h1, canonical, BlogPosting válido, migas, fuentes, axe y sin desbordes`, async ({ page }) => {
      await page.goto(path);
      await expect(page.getByRole(`heading`, { level: 1 })).toHaveCount(1);
      await expect(page.getByRole(`heading`, { level: 1 })).toHaveText(h1);
      await expect(page.locator(`link[rel=canonical]`)).toHaveAttribute(`href`, new RegExp(`${path}$`));
      await expect(page.locator(`meta[property="og:type"]`)).toHaveAttribute(`content`, `article`);
      await expect(page.locator(`meta[property="og:url"]`)).toHaveAttribute(`content`, new RegExp(`${path}$`));
      expect((await page.title()).length).toBeLessThanOrEqual(60);
      const desc = (await page.locator(`meta[name=description]`).getAttribute(`content`)) ?? ``;
      expect(desc.length).toBeGreaterThanOrEqual(140);
      expect(desc.length).toBeLessThanOrEqual(155);

      await expect(page.getByRole(`navigation`, { name: `Migas de pan` })).toBeVisible();
      await expect(page.getByText(/Por el equipo editorial de Asesoría Fiscal Digital/)).toBeVisible();
      await expect(page.getByText(/min de lectura/).first()).toBeVisible();
      await expect(page.getByRole(`heading`, { name: `Fuentes oficiales` })).toBeVisible();
      await expect(page.getByText(/Consultadas el \d{1,2} de diciembre de 2026/)).toBeVisible();
      const official = await page.locator(`a[href^="https://www.boe.es"], a[href^="https://sede.agenciatributaria.gob.es"], a[href^="https://portal.seg-social.gob.es"]`).count();
      expect(official).toBeGreaterThanOrEqual(3);
      await expect(page.getByRole(`navigation`, { name: `Guías y herramientas relacionadas` })).toBeVisible();
      // Plantilla de artículo: índice «En esta página» en piezas largas, franja editorial, CTA arriba y al final, «Sigue leyendo».
      const toc = page.getByRole(`navigation`, { name: `En esta página` });
      await expect(toc).toBeVisible();
      expect(await toc.locator(`a[href^="#"]`).count()).toBeGreaterThanOrEqual(5);
      await expect(page.getByText(`Última revisión`, { exact: true })).toBeVisible();
      await expect(page.getByText(/pendiente de revisión profesional/)).toBeVisible();
      await expect(page.getByRole(`heading`, { name: `Sigue leyendo` })).toBeVisible();
      await expect(page.getByText(`Pasa de la teoría a tus números`, { exact: true })).toBeVisible();
      const og = await page.locator(`meta[property="og:image"]`).getAttribute(`content`);
      expect(og).toMatch(new RegExp(`/og/blog/${slug}\\.png$`));
      await expect(page.locator(`meta[name="twitter:image"]`)).toHaveAttribute(`content`, /\/og\/blog\//);
      await expect(page.locator(`meta[name="twitter:card"]`)).toHaveAttribute(`content`, `summary_large_image`);
      expect(await page.locator(`h1`).count()).toBe(1);
      expect(await page.locator(`main a[href="/precios/"], article a[href="/precios/"]`).count()).toBe(0);

      const ld = await jsonLd(page);
      const post = ld.find((d) => d[`@type`] === `BlogPosting`);
      expect(post, `BlogPosting`).toBeTruthy();
      expect(post!.headline).toBe(h1);
      expect(String(post!.headline).length).toBeLessThanOrEqual(110);
      expect(String(post!.url)).toMatch(new RegExp(`${path}$`));
      expect(String(post!.image)).toMatch(new RegExp(`/og/blog/${slug}\\.png$`));
      expect(Number(post!.wordCount)).toBeGreaterThan(800);
      expect(post!.datePublished).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(post!.dateModified).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect((post!.author as Record<string, unknown>)[`@type`]).toBe(`Organization`);
      expect((post!.publisher as Record<string, unknown>)[`name`]).toBe(`Asesoría Fiscal Digital`);
      expect(post!.inLanguage).toBe(`es-ES`);
      const crumbs = ld.find((d) => d[`@type`] === `BreadcrumbList`);
      expect(crumbs, `BreadcrumbList`).toBeTruthy();
      const items = crumbs!.itemListElement as Array<Record<string, unknown>>;
      expect(items.map((i) => i.position)).toEqual([1, 2, 3]);
      expect(String(items[1]!.item)).toMatch(/\/blog\/$/);

      await noHorizontalOverflow(page);
      await axe(page);
    });
  }

  test(`/blog/ lista las entradas, pagina, enlaza el RSS y pasa axe`, async ({ page }) => {
    await page.goto(`/blog/`);
    await expect(page.getByRole(`heading`, { level: 1 })).toHaveText(`Blog para autónomos`);
    await expect(page.locator(`link[rel=canonical]`)).toHaveAttribute(`href`, /\/blog\/$/);
    await expect(page.locator(`link[rel=alternate][type="application/rss+xml"]`)).toHaveAttribute(`href`, /\/blog\/rss\.xml$/);
    expect(await page.locator(`main h2 a[href^="/blog/"], h2 a[href^="/blog/"]`).count()).toBe(5);
    await expect(page.getByRole(`navigation`, { name: `Páginas del blog` }).getByRole(`link`, { name: `Página 2` })).toBeVisible();
    expect((await jsonLd(page)).map((d) => d[`@type`])).toContain(`Blog`);
    await noHorizontalOverflow(page);
    await axe(page);

    await page.goto(`/blog/pagina/2/`);
    await expect(page.getByRole(`heading`, { level: 1 })).toHaveText(`Blog para autónomos (página 2)`);
    await expect(page.locator(`link[rel=canonical]`)).toHaveAttribute(`href`, /\/blog\/pagina\/2\/$/);
    expect(await page.locator(`h2 a[href^="/blog/"]`).count()).toBe(2);
    await axe(page);
  });

  test(`/blog/: tarjeta destacada con la entrada más reciente y tarjetas con categoría, fecha y lectura`, async ({ page, request }) => {
    await page.goto(`/blog/`);
    await expect(page.getByText(`Lo último`, { exact: true })).toBeVisible();
    const cards = page.locator(`article`);
    expect(await cards.count()).toBe(5);
    await expect(cards.first().getByText(/min de lectura/)).toBeVisible();
    await expect(cards.nth(1).locator(`time`)).toHaveCount(1);
    const og = await request.get(`/og/blog/cierre-ano-fiscal-autonomos.png`);
    expect(og.status()).toBe(200);
    expect(og.headers()[`content-type`]).toContain(`image/png`);
    expect((await request.get(`/og/blog/no-existe.png`)).status()).toBe(404);
  });

  test(`las páginas del índice que no existen dan 404`, async ({ request }) => {
    for (const p of [`/blog/pagina/1/`, `/blog/pagina/3/`, `/blog/pagina/02/`, `/blog/no-existe/`]) {
      expect((await request.get(p)).status(), p).toBe(404);
    }
  });

  test(`RSS 2.0 válido con todas las entradas`, async ({ page, request }) => {
    const res = await request.get(`/blog/rss.xml`);
    expect(res.status()).toBe(200);
    expect(res.headers()[`content-type`]).toContain(`application/rss+xml`);
    const xml = await res.text();
    await page.goto(`/blog/`);
    const parsed = await page.evaluate((src) => {
      const doc = new DOMParser().parseFromString(src, `application/xml`);
      return {
        error: doc.getElementsByTagName(`parsererror`).length,
        version: doc.documentElement.getAttribute(`version`),
        title: doc.querySelector(`channel > title`)?.textContent ?? ``,
        links: [...doc.querySelectorAll(`item > link`)].map((l) => l.textContent ?? ``),
        dates: [...doc.querySelectorAll(`item > pubDate`)].map((l) => l.textContent ?? ``),
      };
    }, xml);
    expect(parsed.error).toBe(0);
    expect(parsed.version).toBe(`2.0`);
    expect(parsed.title).toContain(`Blog`);
    expect(parsed.links).toHaveLength(POSTS.length);
    for (const [slug] of POSTS) expect(parsed.links.some((l) => l.endsWith(`/blog/${slug}/`)), slug).toBe(true);
    for (const d of parsed.dates) expect(Number.isNaN(Date.parse(d)), d).toBe(false);
  });

  test(`ninguna entrada huérfana: /autonomos/ y el pie enlazan el blog; el Markdown existe`, async ({ page, request }) => {
    await page.goto(`/autonomos/`);
    const hrefs = await page.locator(`a`).evaluateAll((as) => as.map((a) => a.getAttribute(`href`) ?? ``));
    for (const [slug] of POSTS) expect(hrefs, slug).toContain(`/blog/${slug}/`);
    await expect(page.getByRole(`contentinfo`).getByRole(`link`, { name: `Blog`, exact: true })).toHaveAttribute(`href`, `/blog/`);
    for (const [slug, h1] of POSTS) {
      const md = await request.get(`/blog/${slug}.md`);
      expect(md.status(), slug).toBe(200);
      expect(await md.text()).toContain(`# ${h1}`);
    }
    const sitemap = await (await request.get(`/sitemap.xml`)).text();
    for (const [slug] of POSTS) expect(sitemap, slug).toContain(`/blog/${slug}/`);
    const llms = await (await request.get(`/llms.txt`)).text();
    expect(llms).toContain(`## Blog`);
  });
});
