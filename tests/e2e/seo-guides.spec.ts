import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/** Guías del mapa de keywords (docs/SEO-KEYWORD-MAP.md) y el índice /autonomos/. */
const GUIDES: Array<[string, string]> = [
  [`/autonomos/irpf/`, `IRPF de autónomos: cuánto se paga y cómo se calcula`],
  [`/autonomos/declaracion-trimestral/`, `Declaración trimestral de autónomos: modelos y plazos`],
  [`/autonomos/base-de-cotizacion/`, `Base de cotización de autónomos: cómo elegirla y cambiarla`],
  [`/autonomos/autonomo-societario/`, `Autónomo societario: quién lo es y cuánto paga`],
  [`/autonomos/pasar-a-sociedad-limitada/`, `Pasar de autónomo a sociedad limitada: cuándo y cómo`],
  [`/factura-electronica-obligatoria/`, `Factura electrónica obligatoria y VeriFactu para autónomos`],
  [`/gestoria-autonomos/`, `Gestoría online para autónomos: qué incluye y cuánto cuesta`],
  [`/autonomos/alta-iae/`, `Alta en el IAE: cómo darse de alta en Hacienda y elegir epígrafe`],
  [`/autonomos/pluriactividad/`, `Pluriactividad: autónomo y asalariado a la vez`],
];

async function jsonLdTypes(page: Page): Promise<unknown[]> {
  const raw = await page.locator(`script`).evaluateAll((els) => els.filter((e) => e.getAttribute(`type`) === `application/ld+json`).map((e) => e.textContent ?? ``));
  return raw.flatMap((r) => {
    const v = JSON.parse(r);
    return (Array.isArray(v) ? v : [v]).map((d: Record<string, unknown>) => d[`@type`]);
  });
}

test.describe(`Guías del mapa de keywords`, () => {
  for (const [path, h1] of GUIDES) {
    test(`${path}: un h1, canonical, migas, fuentes y datos estructurados`, async ({ page }) => {
      await page.goto(path);
      await expect(page.getByRole(`heading`, { level: 1 })).toHaveCount(1);
      await expect(page.getByRole(`heading`, { level: 1 })).toHaveText(h1);
      await expect(page.locator(`link[rel=canonical]`)).toHaveAttribute(`href`, new RegExp(path + `$`));
      await expect(page.getByRole(`navigation`, { name: `Migas de pan` })).toBeVisible();
      await expect(page.getByRole(`heading`, { name: `Fuentes oficiales` })).toBeVisible();
      const types = await jsonLdTypes(page);
      for (const t of [`Article`, `FAQPage`, `BreadcrumbList`]) expect(types, t).toContain(t);
      const title = await page.title();
      expect(title.length).toBeLessThanOrEqual(60);
    });
  }

  test(`/autonomos/ enlaza todas las guías y pasa axe`, async ({ page }) => {
    await page.goto(`/autonomos/`);
    await expect(page.getByRole(`heading`, { level: 1 })).toHaveText(`Guías para autónomos`);
    const hrefs = await page.locator(`a`).evaluateAll((as) => as.map((a) => a.getAttribute(`href`) ?? ``));
    for (const [path] of GUIDES) expect(hrefs, path).toContain(path);
    expect(await jsonLdTypes(page)).toContain(`CollectionPage`);
    const results = await new AxeBuilder({ page }).withTags([`wcag2a`, `wcag2aa`]).analyze();
    expect(results.violations).toEqual([]);
  });

  test(`la guía del IRPF pasa axe (tablas con cabeceras)`, async ({ page }) => {
    await page.goto(`/autonomos/irpf/`);
    const results = await new AxeBuilder({ page }).withTags([`wcag2a`, `wcag2aa`]).analyze();
    expect(results.violations).toEqual([]);
  });

  for (const path of [`/autonomos/alta-iae/`, `/autonomos/pluriactividad/`]) {
    test(`${path}: fecha de consulta de las fuentes, sin enlaces a precios y pasa axe`, async ({ page }) => {
      await page.goto(path);
      await expect(page.getByText(`Consultadas el 2 de diciembre de 2026`)).toBeVisible();
      const hrefs = await page.locator(`.prosa a`).evaluateAll((as) => as.map((a) => a.getAttribute(`href`) ?? ``));
      expect(hrefs.filter((h) => h.startsWith(`/precios`))).toEqual([]);
      const results = await new AxeBuilder({ page }).withTags([`wcag2a`, `wcag2aa`, `wcag21aa`, `wcag22aa`]).analyze();
      expect(results.violations).toEqual([]);
    });
  }
});
