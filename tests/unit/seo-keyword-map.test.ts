import { describe, expect, it } from "vitest";
import { buildCalendar, calculatePluriactividadRefund, getParams, retaMonthlyFee } from "@cuadra/tax-engine";
import { AUTONOMOS_HUB_GROUPS, catalog } from "@/content/catalog";
import { GUIDES, getGuide, guidePath } from "@/content/guides";
import { SEO_GUIDES } from "@/content/guides-seo";
import { GLOSSARY } from "@/content/glossary";
import { getTool } from "@/content/tools";
import { inlineLinkPaths } from "@/lib/inline-links";
import { llmsTxt, pageMarkdown } from "@/server/agent-markdown";

/** Páginas del mapa de keywords (docs/SEO-KEYWORD-MAP.md, DinoRANK 01/12/2026). */
const NEW_PATHS = [
  `/autonomos/`,
  `/autonomos/irpf/`,
  `/autonomos/declaracion-trimestral/`,
  `/autonomos/base-de-cotizacion/`,
  `/autonomos/autonomo-societario/`,
  `/autonomos/pasar-a-sociedad-limitada/`,
  `/factura-electronica-obligatoria/`,
  `/gestoria-autonomos/`,
  `/autonomos/alta-iae/`,
  `/autonomos/pluriactividad/`,
  `/glosario/factura-proforma/`,
];
const text = (v: unknown) => JSON.stringify(v);
const P = getParams(2026);

describe(`Mapa de keywords: páginas nuevas`, () => {
  const entries = catalog();
  const paths = new Set(entries.map((e) => e.path));

  it(`están en el catálogo (sitemap, llms.txt y Markdown) con título ≤ 60 y descripción entre 80 y 155`, () => {
    for (const p of NEW_PATHS) {
      const e = entries.find((x) => x.path === p);
      expect(e, p).toBeTruthy();
      expect(e!.title.length, p).toBeLessThanOrEqual(60);
      expect(e!.description.length, p).toBeLessThanOrEqual(155);
      expect(e!.description.length, p).toBeGreaterThan(80);
      expect(llmsTxt()).toContain(`${p})`);
      expect(pageMarkdown(p), p).toBeTruthy();
    }
  });

  it(`una keyword principal por URL: ningún título se repite en el catálogo`, () => {
    const titles = entries.map((e) => e.title.toLowerCase());
    expect(new Set(titles).size).toBe(titles.length);
  });

  it(`todos los enlaces internos de las guías nuevas apuntan a páginas del catálogo`, () => {
    for (const g of SEO_GUIDES) {
      for (const l of inlineLinkPaths(text(g))) expect(paths.has(l), `${g.slug} → ${l}`).toBe(true);
      for (const l of g.links ?? []) expect(paths.has(l.href), `${g.slug} → ${l.href}`).toBe(true);
    }
  });

  it(`sin páginas huérfanas: /autonomos/ enlaza todas las guías y cada guía nueva recibe enlaces de otra página`, () => {
    const hub = new Set(AUTONOMOS_HUB_GROUPS.flatMap((g) => g.paths));
    for (const g of GUIDES) expect(hub.has(guidePath(g.slug)), g.slug).toBe(true);
    for (const p of hub) expect(paths.has(p), p).toBe(true);
    // Cada ficha del índice se resuelve a una guía o a una herramienta (si no, la página la descartaría sin avisar).
    for (const p of hub) expect(Boolean(getGuide(p.replace(/^\/|\/$/g, ``)) || getTool(p.replace(/^\/(modelos\/)?|\/$/g, ``))), p).toBe(true);
    const others = (slug: string) => GUIDES.filter((g) => g.slug !== slug).map((g) => text(g)).join(` `);
    for (const g of SEO_GUIDES) {
      const o = others(g.slug);
      expect(o.includes(`(${guidePath(g.slug)})`) || o.includes(`"href":"${guidePath(g.slug)}"`), g.slug).toBe(true);
    }
  });

  it(`las cifras salen del motor: tipo de cotización, bases y cuota mínima`, () => {
    const base = text(getGuide(`autonomos/base-de-cotizacion`));
    const b0 = P.reta.brackets[0]!;
    const es = (v: number) => new Intl.NumberFormat(`es-ES`, { useGrouping: `always`, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v);
    expect(base).toContain(`${es(b0.baseMin)} €`);
    expect(base).toContain(`${es(retaMonthlyFee(2026, b0.baseMin))} €`);
    expect(base).toContain(`${String(P.reta.totalRate).replace(`.`, `,`)} %`);
    const soc = text(getGuide(`autonomos/autonomo-societario`));
    expect(soc).toContain(`${es(retaMonthlyFee(2026, P.reta.corporateMinBase))} €`);
  });

  it(`los plazos de la declaración trimestral salen del calendario del motor (4T: 111 y 115 el 20, 303 y 130 después)`, () => {
    const g = getGuide(`autonomos/declaracion-trimestral`)!;
    const rows = g.sections.flatMap((s) => (s.table?.caption.startsWith(`Fin de plazo`) ? s.table.rows : []));
    const cal = buildCalendar({ year: 2027, vat: true, employees: true, rentsPremises: true }).deadlines.filter((d) => [`303`, `130`, `111`, `115`].includes(d.model));
    expect(rows.length).toBe(new Set(cal.map((d) => `${d.period}|${d.date}`)).size);
    const q4 = rows.filter((r) => r[0] === `4T 2026`);
    expect(q4).toHaveLength(2);
    expect(q4[0]![2]).toBe(`111, 115`);
    expect(q4[1]![2]).toBe(`130, 303`);
  });

  it(`factura electrónica: plazos con su norma y sin fechas inventadas`, () => {
    const t = text(getGuide(`factura-electronica-obligatoria`));
    for (const s of [`Real Decreto 238/2026`, `Real Decreto-ley 43/2026`, `6 de octubre de 2028`, `8 millones`, `orden ministerial`]) expect(t, s).toContain(s);
    expect(t).not.toMatch(/1 de (enero|julio) de 2027/);
  });

  it(`ninguna guía nueva trata temas de European Commerce Compliance`, () => {
    const t = text(SEO_GUIDES).toLowerCase();
    for (const banned of [`amazon`, `marketplace`, `oss`, `ioss`, `gpsr`, `epr `, `beckham`, `vat number`]) expect(t, banned).not.toContain(banned);
  });
});

/** Ronda P2 del mapa (issue #36): alta IAE, pluriactividad y factura proforma. */
describe(`Mapa de keywords: ronda P2`, () => {
  const OFFICIAL = /^https:\/\/(www\.boe\.es|sede\.agenciatributaria\.gob\.es|portal\.seg-social\.gob\.es|www\.seg-social\.es)\//;
  const iae = getGuide(`autonomos/alta-iae`)!;
  const pluri = getGuide(`autonomos/pluriactividad`)!;
  const proforma = GLOSSARY.find((e) => e.slug === `factura-proforma`)!;
  const es = (v: number) => new Intl.NumberFormat(`es-ES`, { maximumFractionDigits: 2 }).format(v);

  it(`fuentes oficiales con fecha de revisión`, () => {
    for (const g of [iae, pluri]) {
      expect(g.consultedAt, g.slug).toBe(`2026-12-02`);
      expect(g.sources.length, g.slug).toBeGreaterThanOrEqual(6);
      for (const s of g.sources) expect(s.url, g.slug).toMatch(OFFICIAL);
    }
    expect(proforma.consultedAt).toBe(`2026-12-02`);
    for (const s of proforma.sources) expect(s.url).toMatch(OFFICIAL);
  });

  it(`sin enlaces a /precios/ ni derivación a European Commerce Compliance`, () => {
    for (const v of [iae, pluri, proforma]) {
      expect(text(v)).not.toContain(`/precios/`);
      expect(text(v)).not.toContain(`sisterLine`);
    }
  });

  it(`pluriactividad: tipos, cuantía y ejemplo salen del motor; tarifa plana con la advertencia de la Seguridad Social`, () => {
    const t = text(pluri);
    expect(t).toContain(`${es(P.reta.rateBreakdown[`Contingencias comunes`]!)} %`);
    expect(t).toContain(`${es(P.generalRegime.employer.commonContingencies)} %`);
    expect(t).toContain(`${es(P.generalRegime.employee.commonContingencies)} %`);
    expect(t).toContain(`${es(P.reta.totalRate)} %`);
    expect(t).toContain(`art. 313`);
    // Cuantía 2026 (Orden PJC/297/2026, art. 18.8) desde los parámetros del motor, con su fecha de consulta.
    const eur2 = (v: number) => `${new Intl.NumberFormat(`es-ES`, { useGrouping: `always`, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v)} €`;
    expect(P.reta.pluriactividadRefundThreshold).toBe(17323.68);
    expect(t).toContain(eur2(P.reta.pluriactividadRefundThreshold!));
    expect(t).toContain(`art. 18.8 de la Orden PJC/297/2026, consultada en el BOE el 2 de diciembre de 2026`);
    const ex = calculatePluriactividadRefund({ fiscalYear: 2026, retaCommonContributions: 4000, generalRegimeCommonContributions: 16000 }).result;
    expect(ex.refund).toBe(1338.16);
    expect(t).toContain(eur2(ex.refund));
    expect(t).not.toContain(`Todavía no está en nuestro motor`);
    expect(t).not.toContain(`no el desempleo`);
    expect(t).toContain(`tendrás que elegir entre los beneficios de la tarifa plana o aquellos que se otorgan en caso de pluriactividad`);
    expect(t).toContain(`Depende: hay que elegir entre ambos beneficios`);
  });

  it(`alta IAE: exención, 036 en lugar del 840, plazos y RETA aparte, sin duplicar las casillas del 036`, () => {
    const t = text(iae);
    for (const s of [`art. 82.1.c`, `modelo 840`, `Orden HAC/1526/2024`, `antes de iniciar la actividad`, `60 días naturales`, `regla 3.ª`]) expect(t, s).toContain(s);
    expect(t).not.toMatch(/casilla/i);
    expect(t).toContain(`${es(P.irpf.professionalWithholdingRate)} %`);
  });

  it(`factura proforma: no es factura a efectos fiscales y enlaza a la factura real`, () => {
    const t = text(proforma);
    for (const s of [`No es una factura a efectos fiscales`, `art. 97.Uno de la Ley del IVA`, `art. 75.Dos`, `art. 106.4`, `/calculadora-factura/`]) expect(t, s).toContain(s);
  });

  it(`reciben enlaces de páginas que ya existían`, () => {
    const others = GUIDES.filter((g) => ![`autonomos/alta-iae`, `autonomos/pluriactividad`].includes(g.slug)).map(text).join(` `);
    expect(others).toContain(`/autonomos/alta-iae/`);
    expect(others).toContain(`/autonomos/pluriactividad/`);
    const glossaryOthers = GLOSSARY.filter((e) => e.slug !== `factura-proforma`).map(text).join(` `) + others;
    expect(glossaryOthers).toContain(`/glosario/factura-proforma/`);
  });
});
