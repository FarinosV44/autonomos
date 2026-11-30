import { describe, expect, it } from "vitest";
import { plainText } from "@/components/seo/structured-data";
import { catalog } from "@/content/catalog";
import { GLOSSARY, glossaryEntryPath } from "@/content/glossary";
import { GUIDES, getGuide } from "@/content/guides";
import { SERVICES } from "@/content/services";
import { SITE } from "@/content/site";
import { llmsFullTxt, llmsTxt, pageMarkdown } from "@/server/agent-markdown";

/** Pilares y glosario: SEO-STRATEGY §3.3 (clusters 1, 2 y 8) y delimitación de docs/BUSINESS-SCOPE.md. */
const HUB_SLUGS = [`gastos-deducibles-autonomos`, `autonomos/impuestos`];
const hubs = HUB_SLUGS.map((s) => getGuide(s)!);
const OFFICIAL = /^https:\/\/(www\.boe\.es|sede\.agenciatributaria\.gob\.es|portal\.seg-social\.gob\.es|www\.seg-social\.es)\//;
const INLINE = /\[([^\]]+)\]\((\/[^)\s]*)\)/g;
const TERMS = [`base-imponible`, `cuota-tributaria`, `devengo`, `saldo-deudor-y-acreedor`, `prescripcion-deudas-hacienda`, `libros-contables-obligatorios`, `retencion`, `recargo-de-equivalencia`, `prorrata-de-iva`, `rendimiento-neto`, `estimacion-directa-simplificada`, `regimen-de-modulos`, `inversion-del-sujeto-pasivo`, `factura-rectificativa`, `epigrafe-iae`];

/** Todo el texto visible de un pilar o entrada, para revisar enlaces y alcance. */
const textOf = (v: unknown) => JSON.stringify(v);
const linksIn = (v: unknown) => [...textOf(v).matchAll(INLINE)].map((m) => m[2]);

describe(`Pilares y glosario en el catálogo`, () => {
  const paths = catalog().map((e) => e.path);
  it(`publica los dos pilares, el índice y las 15 entradas del glosario`, () => {
    for (const p of [`/gastos-deducibles-autonomos/`, `/autonomos/impuestos/`, `/glosario/`]) expect(paths).toContain(p);
    expect(GLOSSARY.map((e) => e.slug).sort()).toEqual([...TERMS].sort());
    for (const t of TERMS) expect(paths).toContain(`/glosario/${t}/`);
  });
  it(`títulos de 60 caracteres o menos y descripciones de 155 o menos`, () => {
    for (const e of catalog().filter((x) => x.path.startsWith(`/glosario/`) || HUB_SLUGS.some((s) => x.path === `/${s}/`))) {
      expect(e.title.length, e.path + `: ` + e.title).toBeLessThanOrEqual(60);
      expect(e.description.length, e.path).toBeLessThanOrEqual(155);
      expect(e.description.length, e.path).toBeGreaterThan(80);
    }
  });
  it(`cada pilar tiene su servicio y no se activa la contratación`, () => {
    for (const g of hubs) {
      const s = SERVICES.find((x) => x.id === g.serviceId);
      expect(s, g.slug).toBeTruthy();
      expect(s!.active).toBe(false);
    }
  });
});

describe(`Enlaces internos y fuentes`, () => {
  const paths = new Set(catalog().map((e) => e.path));
  it(`todos los enlaces internos de los pilares y del glosario apuntan a páginas del catálogo`, () => {
    for (const g of hubs) {
      for (const l of linksIn(g)) expect(paths.has(l), g.slug + ` → ` + l).toBe(true);
      for (const l of g.links ?? []) expect(paths.has(l.href), g.slug + ` → ` + l.href).toBe(true);
    }
    for (const e of GLOSSARY) {
      for (const l of linksIn(e)) expect(paths.has(l), e.slug + ` → ` + l).toBe(true);
      for (const l of [e.pillar, ...e.related]) expect(paths.has(l.href), e.slug + ` → ` + l.href).toBe(true);
    }
  });
  it(`cada entrada del glosario enlaza a un pilar o guía con ancla descriptiva`, () => {
    for (const e of GLOSSARY) {
      expect([`/autonomos/impuestos/`, `/gastos-deducibles-autonomos/`, `/alta-autonomo/`], e.slug).toContain(e.pillar.href);
      expect(e.pillar.label.length).toBeGreaterThan(12);
    }
  });
  it(`fuentes oficiales con fecha de consulta`, () => {
    for (const g of hubs) {
      expect(g.consultedAt, g.slug).toBe(`2026-11-30`);
      expect(g.sources.length).toBeGreaterThanOrEqual(6);
      for (const s of g.sources) expect(s.url, g.slug).toMatch(OFFICIAL);
    }
    for (const e of GLOSSARY) {
      expect(e.sources.length, e.slug).toBeGreaterThan(0);
      for (const s of e.sources) expect(s.url, e.slug).toMatch(OFFICIAL);
    }
  });
  it(`plainText deja solo el ancla del enlace`, () => {
    expect(plainText(`Mira el [modelo 130](/modelos/modelo-130/) hoy.`)).toBe(`Mira el modelo 130 hoy.`);
  });
});

describe(`Delimitación con European Commerce Compliance`, () => {
  const banned = /\b(amazon|marketplaces?|ioss|oss|eori|gpsr|epr|fba|vat|dropshipping|intrastat)\b/i;
  it(`ni los pilares ni el glosario tratan comercio internacional`, () => {
    for (const g of hubs) expect(textOf(g).match(banned)?.[0], g.slug).toBeUndefined();
    for (const e of GLOSSARY) expect(textOf(e).match(banned)?.[0], e.slug).toBeUndefined();
  });
  it(`la única derivación es la línea contextual del IVA, con el nombre del despacho`, () => {
    const lines = hubs.flatMap((g) => g.sections.filter((s) => s.sisterLine).map((s) => s.sisterLine!));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain(SITE.sister.name);
    expect(lines[0]).not.toMatch(/https?:/);
  });
  it(`la inversión del sujeto pasivo se limita a operaciones nacionales`, () => {
    const e = GLOSSARY.find((x) => x.slug === `inversion-del-sujeto-pasivo`)!;
    expect(textOf(e)).toContain(`establecidos en España`);
  });
});

describe(`Pilar de gastos deducibles`, () => {
  const g = getGuide(`gastos-deducibles-autonomos`)!;
  it(`responde con formato «¿Es deducible…?» a los ocho casos del cluster`, () => {
    const qs = g.faq.map((f) => f.q);
    for (const tema of [`coche`, `móvil`, `comidas`, `gasolina`, `ordenador`, `suministros`, `formación`, `cuota de autónomos`]) {
      expect(qs.some((q) => /^¿(Es|Son) deducibles?/.test(q) && q.includes(tema)), tema).toBe(true);
    }
  });
  it(`cada respuesta cita el artículo que la sustenta`, () => {
    for (const f of g.faq.filter((x) => /^¿(Es|Son) deducibles?/.test(x.q))) expect(f.a, f.q).toMatch(/art\.|arts\.|manual de Renta|Orden de 27/);
  });
  it(`las cifras verificadas en el BOE el 30/11/2026 están donde deben`, () => {
    const t = textOf(g);
    for (const cifra of [`26,67 €`, `53,34 €`, `48,08 €`, `91,35 €`, `30 %`, `500 €`, `1.500 €`, `art. 30.2.5.ª b`, `art. 30.2.5.ª c`, `art. 9.A.3`, `art. 95.Tres.2.ª`, `10 %`, `3.000 €`, `Real Decreto-ley 43/2026`]) expect(t, cifra).toContain(cifra);
    // La dieta con pernocta en España no es 48,08 € (error habitual): ese es el importe sin pernocta en el extranjero.
    expect(t).not.toContain(`48,08 € con pernocta`);
  });
  it(`explica la proporción de suministros con un ejemplo de 10 m² sobre 100 m²`, () => {
    const f = g.faq.find((x) => x.q.includes(`suministros`))!;
    expect(f.a).toContain(`3 % de cada factura`);
  });
});

describe(`Pilar de impuestos del autónomo`, () => {
  const g = getGuide(`autonomos/impuestos`)!;
  it(`recoge IRPF, IVA, cuota, retenciones, 347 e IAE con su artículo`, () => {
    const t = textOf(g);
    for (const x of [`modelo 130`, `modelo 303`, `modelo 390`, `347`, `111`, `115`, `15 %`, `7 %`, `20 %`, `3.005,06 €`, `31,5 %`, `art. 96.2`, `art. 71.4`, `art. 95.1`, `art. 82.1.c`]) expect(t, x).toContain(x);
  });
  it(`solo enlaza a modelos que existen (sin páginas de 111, 115 ni 131 todavía)`, () => {
    const links = linksIn(g);
    expect(links).toContain(`/modelos/modelo-130/`);
    for (const l of links) expect(l).not.toMatch(/modelo-(111|115|131|100|036)/);
  });
  it(`no promete cifras sin verificar de otros años`, () => {
    expect(textOf(g)).not.toMatch(/2028/);
  });
});

describe(`Markdown, llms.txt y JSON-LD de los nuevos contenidos`, () => {
  it(`llms.txt lista el glosario y los pilares; llms-full.txt incluye su texto`, () => {
    const txt = llmsTxt();
    for (const p of [`/glosario/`, `/gastos-deducibles-autonomos/`, `/autonomos/impuestos/`, `/glosario/devengo/`]) expect(txt, p).toContain(`${SITE.url}${p}`);
    const full = llmsFullTxt();
    expect(full).toContain(`# Gastos deducibles de autónomos: cuáles son y cómo justificarlos`);
    expect(full).toContain(`# Qué impuestos paga un autónomo en España`);
    expect(full).toContain(`# Prorrata de IVA`);
  });
  it(`Markdown por ruta con enlaces absolutos y fuentes con fecha`, () => {
    const md = pageMarkdown(`/gastos-deducibles-autonomos/`)!;
    expect(md).toContain(`(${SITE.url}/modelos/modelo-130/)`);
    expect(md).not.toMatch(/\]\(\/[a-z]/);
    expect(md).toContain(`Consultadas el 30 de noviembre de 2026`);
    const term = pageMarkdown(`/glosario/retencion/`)!;
    expect(term.split(`\n`)[0]).toBe(`# Retención`);
    expect(term).toContain(`> La retención es la parte de un pago`);
    expect(term).toContain(`Consultadas el 30 de noviembre de 2026`);
    expect(pageMarkdown(`/glosario/`)!).toContain(`](${SITE.url}/glosario/base-imponible/)`);
    expect(pageMarkdown(`/autonomos/impuestos`)).not.toBeNull();
  });
  it(`la definición es la primera frase y no pasa de una oración corta`, () => {
    for (const e of GLOSSARY) {
      expect(e.definition.endsWith(`.`), e.slug).toBe(true);
      expect(e.definition.length, e.slug).toBeLessThanOrEqual(330);
      expect(pageMarkdown(glossaryEntryPath(e.slug))!, e.slug).toContain(`> ${e.definition}`);
    }
  });
  it(`las guías nuevas siguen la plantilla de las guías existentes`, () => {
    expect(GUIDES.map((x) => x.slug)).toEqual([`alta-autonomo`, `baja-autonomo`, ...HUB_SLUGS]);
  });
});
