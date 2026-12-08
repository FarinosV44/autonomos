import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { tableDatasetLd, plainText } from "@/components/seo/structured-data";
import { absolutizeInlineLinks, inlineLinkPaths, inlineLinkRegex } from "@/lib/inline-links";
import { getParams } from "@cuadra/tax-engine";
import { catalog } from "@/content/catalog";
import { GLOSSARY, glossaryEntryPath } from "@/content/glossary";
import { GUIDES, getGuide } from "@/content/guides";
import { SERVICES } from "@/content/services";
import { SITE } from "@/content/site";
import { getTool } from "@/content/tools";
import { MIXED_USE_VAT } from "@/content/vat-mixed-use";
import { llmsFullTxt, llmsTxt, pageMarkdown } from "@/server/agent-markdown";

/** Pilares y glosario: SEO-STRATEGY §3.3 (clusters 1, 2 y 8) y delimitación de docs/BUSINESS-SCOPE.md. */
const HUB_SLUGS = [`gastos-deducibles-autonomos`, `autonomos/impuestos`];
const hubs = HUB_SLUGS.map((s) => getGuide(s)!);
const OFFICIAL = /^https:\/\/(www\.boe\.es|sede\.agenciatributaria\.gob\.es|portal\.seg-social\.gob\.es|www\.seg-social\.es)\//;

const TERMS = [`base-imponible`, `cuota-tributaria`, `devengo`, `iva-devengado`, `saldo-deudor-y-acreedor`, `prescripcion-deudas-hacienda`, `libros-contables-obligatorios`, `retencion`, `recargo-de-equivalencia`, `prorrata-de-iva`, `rendimiento-neto`, `estimacion-directa-simplificada`, `regimen-de-modulos`, `inversion-del-sujeto-pasivo`, `factura-rectificativa`, `epigrafe-iae`, `factura-proforma`];

/** Todo el texto visible de un pilar o entrada, para revisar enlaces y alcance. */
const textOf = (v: unknown) => JSON.stringify(v);
const linksIn = (v: unknown) => inlineLinkPaths(textOf(v));

describe(`Pilares y glosario en el catálogo`, () => {
  const paths = catalog().map((e) => e.path);
  it(`publica los dos pilares, el índice y las 17 entradas del glosario`, () => {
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
  // Cambio de requisito (2026-12-03): servicios abiertos, siempre con hoja de encargo.
  it(`cada pilar tiene su servicio, abierto y con hoja de encargo`, () => {
    for (const g of hubs) {
      const s = SERVICES.find((x) => x.id === g.serviceId);
      expect(s, g.slug).toBeTruthy();
      expect(s!.active).toBe(true);
      expect(s!.requiresEngagementLetter).toBe(true);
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
    // La línea de derivación habla de ventas a la UE a propósito: es la única mención permitida (se comprueba abajo).
    const sinDerivacion = (g: (typeof hubs)[number]) => textOf({ ...g, sections: g.sections.map((s) => ({ ...s, sisterLine: undefined })) });
    for (const g of hubs) expect(sinDerivacion(g).match(banned)?.[0], g.slug).toBeUndefined();
    for (const e of GLOSSARY) expect(textOf(e).match(banned)?.[0], e.slug).toBeUndefined();
  });
  it(`la única derivación es la línea contextual del IVA, con el nombre del despacho`, () => {
    const lines = hubs.flatMap((g) => g.sections.filter((s) => s.sisterLine).map((s) => s.sisterLine!));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain(SITE.sister.name);
    expect(lines[0]).not.toMatch(/https?:/);
    // BUSINESS-SCOPE: por debajo de 10.000 € de ventas a la UE el IVA tributa en España y sigue siendo nuestro.
    expect(lines[0]).toContain(`10.000 €`);
    expect(lines[0]).toContain(`Por debajo de ese importe, tu IVA tributa en España`);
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
    for (const x of [`modelo 130`, `modelo 303`, `modelo 390`, `347`, `111`, `115`, `15 %`, `7 %`, `20 %`, `3.005,06 €`, `31,5 %`, `art. 96.2`, `art. 71.4`, `art. 95.1`, `art. 82.1.c`, `art. 79 de la Ley del IRPF`, `art. 76.1 del Reglamento del IRPF`, `arts. 80 a 86`, `art. 154.Dos`, `art. 129.Uno`, `IGIC`, `IPSI`, `concierto y convenio`, `art. 101.11.a`, `el de 2025`]) expect(t, x).toContain(x);
  });
  it(`enlaza a los modelos 111 y 115 y a la tarifa plana, que ya existen, y no a páginas que no existen`, () => {
    const links = linksIn(g);
    const paths = new Set(catalog().map((e) => e.path));
    for (const l of [`/modelos/modelo-130/`, `/modelos/modelo-111/`, `/modelos/modelo-115/`, `/tarifa-plana-autonomos/`]) {
      expect(links, l).toContain(l);
      expect(paths.has(l), l).toBe(true);
    }
    // Las páginas de los modelos 131 y 036 ya existen (motor 0.5.0): lo que no puede haber son enlaces a páginas inexistentes, como el modelo 100.
    for (const l of links) expect(paths.has(l), l).toBe(true);
    for (const l of links) expect(l).not.toMatch(/modelo-100/);
  });
  it(`el pilar no compite con la página del modelo 303: sin preguntas propias sobre el 303 y con enlace a ella`, () => {
    for (const f of g.faq) expect(f.q, f.q).not.toMatch(/\b303\b/);
    expect(linksIn(g)).toContain(`/modelos/modelo-303/`);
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
    expect(GUIDES.map((x) => x.slug)).toEqual([`alta-autonomo`, `baja-autonomo`, `modelos/modelo-036`, ...HUB_SLUGS, `alta-baja-cambios-autonomo`, `renta-autonomo`, `autonomos/irpf`, `autonomos/declaracion-trimestral`, `autonomos/base-de-cotizacion`, `autonomos/autonomo-societario`, `autonomos/pasar-a-sociedad-limitada`, `factura-electronica-obligatoria`, `gestoria-autonomos`, `autonomos/alta-iae`, `autonomos/pluriactividad`, `cierre-de-ano-autonomos`]);
  });
});

const P = getParams(2026);
const BASE = getParams(2025).irpf;
const es = (v: number) => new Intl.NumberFormat(`es-ES`, { maximumFractionDigits: 2 }).format(v);
const esMiles = (v: number) => new Intl.NumberFormat(`es-ES`, { useGrouping: `always`, maximumFractionDigits: 2, minimumFractionDigits: Number.isInteger(v) ? 0 : 2 }).format(v);
const readSrc = (p: string) => readFileSync(p, `utf8`);

describe(`El texto sigue al motor fiscal (nada de cifras fijas que puedan divergir)`, () => {
  const impuestos = textOf(getGuide(`autonomos/impuestos`)!);
  const gastos = textOf(getGuide(`gastos-deducibles-autonomos`)!);
  const retencion = textOf(GLOSSARY.find((e) => e.slug === `retencion`));
  const rendimiento = textOf(GLOSSARY.find((e) => e.slug === `rendimiento-neto`));
  const estimacion = textOf(GLOSSARY.find((e) => e.slug === `estimacion-directa-simplificada`));
  it(`el pilar de impuestos muestra los parámetros 2026 del motor`, () => {
    const esperado = [
      `${es(P.modelo130.rate)} %`,
      `${es(P.irpf.professionalWithholdingRate)} %`,
      `${es(P.irpf.professionalWithholdingNewRate)} %`,
      `${es(P.retenciones.rentalRate)} %`,
      `${es(P.reta.totalRate)} %`,
      `${es(P.iva.general)} %`,
      `${es(P.iva.reduced)} %`,
      `${es(P.iva.superReduced)} %`,
      `${esMiles(P.modelo347.threshold)} €`,
    ];
    for (const x of esperado) expect(impuestos, x).toContain(x);
  });
  it(`la disposición adicional 67.ª solo aparece mientras el motor use un porcentaje distinto del base`, () => {
    const activa = P.irpf.edsHardToJustifyRate !== BASE.edsHardToJustifyRate || P.irpf.edsHardToJustifyCap !== BASE.edsHardToJustifyCap;
    expect(gastos.includes(`disposición adicional 67.ª`), `pilar`).toBe(activa);
    expect(estimacion.includes(`disposición adicional 67.ª`), `glosario`).toBe(activa);
    expect(gastos).toContain(`el ${es(BASE.edsHardToJustifyRate)} % con un máximo de ${esMiles(BASE.edsHardToJustifyCap)} €`);
    if (activa) {
      expect(gastos).toContain(`hasta el ${es(P.irpf.edsHardToJustifyRate)} %, con un tope de ${esMiles(P.irpf.edsHardToJustifyCap)} €`);
      expect(gastos).toContain(`${es(P.irpf.edsHardToJustifyRate - BASE.edsHardToJustifyRate)} puntos porcentuales`);
      expect(estimacion).toContain(`${es(P.irpf.edsHardToJustifyRate)} % con un tope de ${esMiles(P.irpf.edsHardToJustifyCap)} €`);
    }
  });
  it(`los ejemplos del glosario salen de los tipos del motor`, () => {
    const cuota = (1000 * P.iva.general) / 100;
    const ret = (1000 * P.irpf.professionalWithholdingRate) / 100;
    expect(retencion).toContain(`${esMiles(cuota)} € de IVA con una retención del ${es(P.irpf.professionalWithholdingRate)} % (${esMiles(ret)} €) deja un total a cobrar de ${esMiles(1000 + cuota - ret)} €`);
    expect(rendimiento).toContain(`el ${es(P.modelo130.rate)} % del rendimiento neto acumulado`);
    const base = textOf(GLOSSARY.find((e) => e.slug === `base-imponible`));
    expect(base).toContain(`la cuota de IVA es de ${esMiles(cuota)} € y el total, de ${esMiles(1000 + cuota)} €`);
    const recargo = textOf(GLOSSARY.find((e) => e.slug === `recargo-de-equivalencia`));
    expect(recargo).toContain(`lleva ${esMiles(cuota)} € de IVA y 52 € de recargo`);
  });
  it(`los ficheros de contenido no llevan cifras del motor escritas a mano`, () => {
    const prohibidos = [`cinco puntos`, `tope de 3.000 €`, `de IVA y 52 €`, `es de 210 €`, `entre 1,21`, `retención del 15 %`, `el 20 % del rendimiento`, `1.060 €`];
    for (const f of [`src/content/guides-hubs.ts`, `src/content/glossary.ts`]) {
      const src = readSrc(f);
      for (const x of prohibidos) expect(src.includes(x), f + ` contiene «` + x + `» escrito a mano`).toBe(false);
    }
  });
});

describe(`Enlaces internos: una sola expresión`, () => {
  const bs = String.fromCharCode(92);
  it(`enlaza rutas del sitio y no los destinos que empiezan por dos barras o por barra y contrabarra, que el navegador resuelve como otro origen`, () => {
    expect(inlineLinkPaths(`Ver [modelo 130](/modelos/modelo-130/) y [glosario](/glosario/).`)).toEqual([`/modelos/modelo-130/`, `/glosario/`]);
    expect(inlineLinkPaths(`[x](//evil.example/ruta)`)).toEqual([]);
    expect(inlineLinkPaths(`[x](/` + bs + `evil.example/ruta)`)).toEqual([]);
    expect(inlineLinkPaths(`[x](https://evil.example/)`)).toEqual([]);
  });
  it(`plainText y el Markdown usan la misma expresión`, () => {
    expect(plainText(`[x](//evil.example/a) y [y](/ok/)`)).toBe(`[x](//evil.example/a) y y`);
    expect(absolutizeInlineLinks(`[x](//evil.example/a) y [y](/ok/)`, SITE.url)).toBe(`[x](//evil.example/a) y [y](` + SITE.url + `/ok/)`);
  });
  it(`la expresión es nueva en cada llamada (sin estado entre usos)`, () => {
    const a = inlineLinkRegex();
    const b = inlineLinkRegex();
    expect(a).not.toBe(b);
    expect(a.flags).toContain(`g`);
  });
});

describe(`Revisión independiente: IVA de uso mixto, equipos, alimentos, retenciones, 303 y canibalización`, () => {
  const gastos = getGuide(`gastos-deducibles-autonomos`)!;
  const impuestos = getGuide(`autonomos/impuestos`)!;
  const entry = (slug: string) => GLOSSARY.find((e) => e.slug === slug)!;
  it(`el pilar y la FAQ del 303 dicen lo mismo sobre el IVA de uso mixto`, () => {
    const faq303 = getTool(`modelo-303`)!.faq.find((f) => f.q.includes(`gasolina o el móvil`))!;
    expect(faq303.a).toContain(MIXED_USE_VAT);
    const movil = gastos.faq.find((f) => f.q.includes(`móvil`))!;
    expect(movil.a).toContain(MIXED_USE_VAT);
    expect(MIXED_USE_VAT).toContain(`art. 95.Dos.2.º`);
    expect(MIXED_USE_VAT).toContain(`art. 95.Tres`);
    expect(MIXED_USE_VAT).toContain(`punto discutido`);
    expect(faq303.a).not.toContain(`Solo la parte afecta`);
    expect(textOf(gastos)).not.toMatch(/no da derecho a deducir \(art\. 95\.Dos\.2/);
    expect(textOf(gastos)).not.toMatch(/DGT|consulta vinculante/i);
  });
  it(`ordenador: libertad de amortización, doble coeficiente y uso personal accesorio según el art. 22.4`, () => {
    const f = gastos.faq.find((x) => x.q.includes(`ordenador`))!.a;
    for (const x of [`300 €`, `25.000 €`, `art. 12.3.e de la Ley del IS`, `art. 30.1.ª del Reglamento del IRPF`, `art. 103 de la Ley del IS`, `días u horas inhábiles`]) expect(f, x).toContain(x);
    expect(f).not.toContain(`no se considera afecto (art. 22.2`);
  });
  it(`alimentos y bebidas: la excepción de reventa del art. 96.Dos en tabla, lista y FAQ`, () => {
    const t = textOf(gastos);
    expect(t.split(`art. 96.Dos`).length - 1).toBeGreaterThanOrEqual(2);
    expect(gastos.faq.find((f) => f.q.includes(`comidas`))!.a).toContain(`art. 96.Dos.2.º y 3.º`);
  });
  it(`retención en factura: solo si el cliente es empresa, entidad o profesional (art. 76.1)`, () => {
    const a = textOf(impuestos);
    expect(a).toContain(`un particular no retiene (art. 76.1 del Reglamento del IRPF)`);
    expect(textOf(entry(`retencion`))).toContain(`un particular no retiene (art. 76.1 del Reglamento del IRPF)`);
  });
  it(`excepciones del 303: solo recargo de equivalencia y solo régimen agrícola`, () => {
    const a = textOf(impuestos);
    expect(a).toContain(`art. 154.Dos de la Ley`);
    expect(a).toContain(`art. 129.Uno`);
  });
  it(`cada pregunta de la FAQ del pilar de impuestos no duplica la intención del 303 ni la de la retención del glosario`, () => {
    const r = entry(`retencion`);
    expect(r.metaTitle).not.toMatch(/15 %|7 %/);
    expect(r.metaDescription).not.toMatch(/15 %|7 %/);
    expect(impuestos.faq.some((f) => f.q.includes(`${es(P.irpf.professionalWithholdingNewRate)} %`))).toBe(true);
  });
  it(`factura rectificativa y epígrafe del IAE son definiciones cortas, sin pasos prácticos`, () => {
    for (const [slug, titulo] of [[`factura-rectificativa`, `Qué es una factura rectificativa`], [`epigrafe-iae`, `Qué es el epígrafe del IAE: definición y las tres secciones`]] as const) {
      const e = entry(slug);
      expect(e.metaTitle).toBe(titulo);
      expect(e.sections).toHaveLength(1);
      expect(e.sections.flatMap((s) => s.body).join(` `).length, slug).toBeLessThan(900);
      expect(textOf(e)).not.toMatch(/cómo se emite|cuatro años|paso a paso|declaración-liquidación rectificativa/i);
    }
  });
  it(`el régimen de módulos enlaza la Orden HAC/1425/2025`, () => {
    expect(entry(`regimen-de-modulos`).sources.some((s) => s.url.endsWith(`BOE-A-2025-25272`) && s.title.includes(`HAC/1425/2025`))).toBe(true);
  });
  it(`Dataset: solo la tabla de dietas, y con todas las columnas medidas`, () => {
    const tablas = (g: typeof gastos) => g.sections.flatMap((s) => (s.table ? [s.table] : []));
    expect(tablas(impuestos).filter((t) => t.dataset)).toHaveLength(0);
    const conDataset = tablas(gastos).filter((t) => t.dataset);
    expect(conDataset).toHaveLength(1);
    const ld = tableDatasetLd(conDataset[0], `/gastos-deducibles-autonomos/`, `2026-11-30`) as unknown as { variableMeasured: string[] };
    expect(ld.variableMeasured[0]).toContain(`En España 26,67 €`);
    expect(ld.variableMeasured[0]).toContain(`En el extranjero 48,08 €`);
  });
  it(`pago fraccionado 2027: usa el último periodo con plazo terminado y excluye actividades agrarias`, () => {
    const a = textOf(impuestos);
    for (const x of [`art. 101.11.a`, `sin contar las agrícolas, ganaderas, forestales y pesqueras`, `para los pagos de 2027, el de 2025`]) expect(a, x).toContain(x);
    expect(a).not.toContain(`del ejercicio anterior es inferior a 250.000 €`);
  });
  it(`territorios: Canarias, Ceuta y Melilla fuera del IVA y País Vasco y Navarra con IVA estatal`, () => {
    const a = textOf(impuestos);
    for (const x of [`IGIC en Canarias`, `IPSI en Ceuta y Melilla`, `las normas del IVA son las del Estado`]) expect(a, x).toContain(x);
    expect(a).not.toContain(`el IRPF y el IVA siguen su normativa foral`);
  });
});
