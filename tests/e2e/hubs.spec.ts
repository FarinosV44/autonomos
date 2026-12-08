import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/** Pilares «Gastos deducibles» y «Qué impuestos paga un autónomo», e índice y entradas del glosario. */
const TERMS: Array<[string, string]> = [
  [`base-imponible`, `Base imponible`],
  [`cuota-tributaria`, `Cuota tributaria`],
  [`devengo`, `Devengo`],
  [`iva-devengado`, `IVA devengado`],
  [`saldo-deudor-y-acreedor`, `Saldo deudor y saldo acreedor`],
  [`prescripcion-deudas-hacienda`, `Prescripción de deudas con Hacienda`],
  [`libros-contables-obligatorios`, `Libros contables obligatorios`],
  [`retencion`, `Retención`],
  [`recargo-de-equivalencia`, `Recargo de equivalencia`],
  [`prorrata-de-iva`, `Prorrata de IVA`],
  [`rendimiento-neto`, `Rendimiento neto`],
  [`estimacion-directa-simplificada`, `Estimación directa simplificada`],
  [`regimen-de-modulos`, `Régimen de módulos`],
  [`inversion-del-sujeto-pasivo`, `Inversión del sujeto pasivo`],
  [`factura-rectificativa`, `Factura rectificativa`],
  [`epigrafe-iae`, `Epígrafe del IAE`],
  [`factura-proforma`, `Factura proforma`],
];
const PILLARS: Array<[string, string]> = [
  [`/gastos-deducibles-autonomos/`, `Gastos deducibles de autónomos: cuáles son y cómo justificarlos`],
  [`/autonomos/impuestos/`, `Qué impuestos paga un autónomo en España`],
];

async function jsonLd(page: Page): Promise<Array<Record<string, unknown>>> {
  const raw = await page.locator(`script`).evaluateAll((els) => els.filter((e) => e.getAttribute(`type`) === `application/ld+json`).map((e) => e.textContent ?? ``));
  return raw.flatMap((r) => {
    const v = JSON.parse(r);
    return Array.isArray(v) ? v : [v];
  });
}

async function hrefs(page: Page): Promise<string[]> {
  return page.locator(`a`).evaluateAll((as) => as.map((a) => a.getAttribute(`href`) ?? ``));
}

test.describe(`Pilares`, () => {
  for (const [path, h1] of PILLARS) {
    test(`${path}: h1, fuentes con fecha, enlaces y datos estructurados`, async ({ page }) => {
      await page.goto(path);
      await expect(page.getByRole(`heading`, { level: 1 })).toHaveText(h1);
      await expect(page.getByRole(`heading`, { name: `Fuentes oficiales` })).toBeVisible();
      await expect(page.getByText(`Consultadas el 30 de noviembre de 2026`)).toBeVisible();
      await expect(page.getByRole(`navigation`, { name: `Migas de pan` })).toBeVisible();
      await expect(page.locator(`link[rel=canonical]`)).toHaveAttribute(`href`, new RegExp(path + `$`));
      const types = (await jsonLd(page)).map((d) => d[`@type`]);
      for (const t of [`Article`, `FAQPage`, `BreadcrumbList`]) expect(types, t).toContain(t);
      // Solo la tabla numérica de dietas lleva Dataset; la tabla de tratamiento legal y la de obligaciones, no.
      expect(types.filter((t) => t === `Dataset`)).toHaveLength(path.startsWith(`/gastos`) ? 1 : 0);
      expect(await hrefs(page)).toContain(`/modelos/modelo-130/`);
      // El texto visible no deja enlaces Markdown sin convertir y los enlaces internos viven dentro de párrafos.
      const cuerpo = await page.locator(`.articulo`).innerText();
      expect(cuerpo).not.toContain(`](/`);
      expect(cuerpo).not.toMatch(/\[[^\]]+\]\(/);
      await expect(page.locator(`.articulo p a[href="/modelos/modelo-130/"], .articulo li a[href="/modelos/modelo-130/"]`).first()).toBeVisible();
      expect(await page.locator(`.articulo p a[href^="/"]`).count()).toBeGreaterThan(2);
    });
  }

  test(`gastos deducibles: las ocho preguntas ¿Es deducible…? y las dietas verificadas`, async ({ page }) => {
    await page.goto(`/gastos-deducibles-autonomos/`);
    for (const q of [`coche`, `móvil`, `comidas`, `gasolina`, `ordenador`, `suministros`, `formación`, `cuota de autónomos`]) {
      await expect(page.getByRole(`heading`, { level: 3, name: new RegExp(`^¿(Es|Son) deducibles? .*${q}`) })).toBeVisible();
    }
    const dietas = page.getByRole(`table`, { name: `Límite diario de manutención deducible` });
    await expect(dietas).toContainText(`26,67 €`);
    await expect(dietas).toContainText(`53,34 €`);
    await expect(page.getByRole(`navigation`, { name: `Guías y herramientas relacionadas` }).getByRole(`link`, { name: `Rendimiento neto` })).toHaveAttribute(`href`, `/glosario/rendimiento-neto/`);
    const faq = (await jsonLd(page)).find((d) => d[`@type`] === `FAQPage`);
    expect(JSON.stringify(faq)).not.toContain(`](/`);
  });

  test(`impuestos: tabla resumen, derivación contextual única y sin enlaces a modelos inexistentes`, async ({ page }) => {
    await page.goto(`/autonomos/impuestos/`);
    const tabla = page.getByRole(`table`, { name: /Obligaciones fiscales habituales/ });
    await expect(tabla).toContainText(`303`);
    await expect(tabla).toContainText(`3.005,06 €`);
    await expect(page.getByTestId(`sister-line`)).toHaveCount(1);
    const links = await hrefs(page);
    for (const l of [`/modelos/modelo-111/`, `/modelos/modelo-115/`, `/tarifa-plana-autonomos/`]) expect(links, l).toContain(l);
    // El 131 y el 036 ya existen; sigue sin existir el modelo 100.
    expect(links.filter((h) => /modelo-100/.test(h))).toEqual([]);
    for (const l of [`/modelos/modelo-131/`, `/modelos/modelo-036/`]) expect(links, l).toContain(l);
    await expect(page.locator(`.articulo p a[href="/modelos/modelo-111/"]`).first()).toBeVisible();
    expect(links).toContain(`/calendario-fiscal/`);
  });
});

test.describe(`Glosario`, () => {
  test(`índice: 17 términos enlazados y DefinedTermSet`, async ({ page }) => {
    await page.goto(`/glosario/`);
    await expect(page.getByRole(`heading`, { level: 1 })).toHaveText(`Glosario fiscal para autónomos`);
    await expect(page.getByTestId(`glossary-list`).getByRole(`link`)).toHaveCount(TERMS.length);
    const set = (await jsonLd(page)).find((d) => d[`@type`] === `DefinedTermSet`) as { hasDefinedTerm: unknown[] };
    expect(set.hasDefinedTerm).toHaveLength(TERMS.length);
  });

  for (const [slug, term] of TERMS) {
    test(`${slug}: h1, definición, pilar y fuentes`, async ({ page }) => {
      await page.goto(`/glosario/${slug}/`);
      await expect(page.getByRole(`heading`, { level: 1 })).toHaveText(term);
      const def = page.getByTestId(`glossary-definition`);
      await expect(def).toBeVisible();
      expect(((await def.textContent()) ?? ``).length).toBeGreaterThan(40);
      await expect(page.getByTestId(`glossary-pillar`).getByRole(`link`).first()).toBeVisible();
      await expect(page.getByRole(`heading`, { name: `Fuentes oficiales` })).toBeVisible();
      const ld = (await jsonLd(page)).find((d) => d[`@type`] === `DefinedTerm`) as { name: string; inDefinedTermSet: { name: string } };
      expect(ld.name).toBe(term);
      expect(ld.inDefinedTermSet.name).toBe(`Glosario fiscal para autónomos`);
    });
  }
});

test.describe(`Accesibilidad de pilares y glosario (WCAG 2.2 AA)`, () => {
  const rutas = [...PILLARS.map(([p]) => p), `/glosario/`, ...TERMS.map(([s]) => `/glosario/${s}/`)];
  for (const path of rutas) {
    test(`sin violaciones graves en ${path}`, async ({ page }) => {
      await page.goto(path);
      const r = await new AxeBuilder({ page }).withTags([`wcag2a`, `wcag2aa`, `wcag21aa`, `wcag22aa`]).analyze();
      const serious = r.violations.filter((v) => v.impact === `serious` || v.impact === `critical`);
      expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(` `)).slice(0, 3).join(` | `)}`)).toEqual([]);
    });
  }
});

test.describe(`Descubrimiento por IA de los nuevos contenidos`, () => {
  test.skip(({ isMobile }) => isMobile, `Solo una vez`);

  test(`Markdown por ruta, llms.txt y sitemap`, async ({ request }) => {
    const md = await request.get(`/glosario/devengo.md`);
    expect(md.status()).toBe(200);
    expect(md.headers()[`content-type`]).toContain(`text/markdown`);
    expect((await md.text()).startsWith(`# Devengo`)).toBe(true);
    expect(await (await request.get(`/autonomos/impuestos.md`)).text()).toContain(`# Qué impuestos paga un autónomo en España`);
    expect(await (await request.get(`/gastos-deducibles-autonomos.md`)).text()).toContain(`## Preguntas frecuentes`);
    const llms = await (await request.get(`/llms.txt`)).text();
    for (const p of [`/glosario/`, `/glosario/prorrata-de-iva/`, `/gastos-deducibles-autonomos/`, `/autonomos/impuestos/`]) expect(llms).toContain(p);
    const xml = await (await request.get(`/sitemap.xml`)).text();
    for (const p of [`/glosario/`, `/glosario/epigrafe-iae/`, `/gastos-deducibles-autonomos/`, `/autonomos/impuestos/`]) expect(xml).toContain(p);
  });
});
