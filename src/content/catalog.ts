/**
 * Catálogo único de páginas públicas indexables. Alimenta el sitemap, /llms.txt, /llms-full.txt
 * y la versión Markdown de cada página (patrón de European Commerce Compliance, ver
 * docs/BUSINESS-SCOPE.md). Una página que no está aquí no se anuncia a buscadores ni a agentes.
 */
import { AMORT_PAGE, AMORT_PATH } from "./amortizacion";
import { BLOG, BLOG_DESCRIPTION, BLOG_PATH, BLOG_TITLE, BLOG_UPDATED, blogCategoriesWithPosts, blogPostPath } from "./blog";
import { GLOSSARY, GLOSSARY_PATH, glossaryEntryPath } from "./glossary";
import { GUIDES, guidePath } from "./guides";
import { MODEL_TOOLS, ROOT_TOOLS, toolPath } from "./tools";

export type CatalogKind = "inicio" | "herramienta" | "modelo" | "guia" | "glosario" | "blog" | "seccion" | "desarrolladores" | "pagina";

export interface CatalogEntry {
  path: string;
  title: string;
  description: string;
  kind: CatalogKind;
  updatedAt: string;
  /** Slug de la herramienta o guía de origen, para generar su Markdown. */
  ref?: string;
}

const SITE_UPDATED = "2026-11-30";

/** Páginas fijas. El título y la descripción son los de su metadata (o un resumen fiel). */
export const STATIC_PAGES = {
  inicio: { path: "/", title: "Asesoría fiscal online para autónomos y pymes", description: "Calculadoras gratis, plazos fiscales y gestión de impuestos para autónomos y pymes en España. Fuentes oficiales y planes desde 0 €, sin permanencia.", kind: "inicio" },
  herramientas: { path: "/herramientas/", title: "Calculadoras fiscales gratis para autónomos y particulares", description: "Calculadoras gratuitas y sin registro: neto de autónomo, cuota, IVA, factura, modelos 111, 115, 130, 131, 303, tarifa plana, IRPF, sueldo neto y más.", kind: "seccion" },
  modelos: { path: "/modelos/", title: "Modelos de Hacienda para autónomos: 303, 130, 111 y más", description: "Qué modelos de Hacienda presenta un autónomo y cuándo vence cada uno: guía del 036, calculadoras del 111, 115, 130, 131, 303 y 390, y comprobador del 347.", kind: "seccion" },
  calendario: { path: "/calendario-fiscal/", title: "Calendario fiscal 2027 para autónomos con todos los plazos", description: "Calendario fiscal del contribuyente personalizado: fechas del 303, 130, 111, 115, 390, 190, 347 y la renta, descargable para tu agenda.", kind: "herramienta" },
  autonomos: { path: "/autonomos/", title: "Guías para autónomos: impuestos, cuota, alta y trámites", description: "Guías para autónomos en España: alta, cuota y base de cotización, IRPF, IVA y declaración trimestral, gastos deducibles, factura electrónica y paso a SL.", kind: "seccion" },
  glosario: { path: GLOSSARY_PATH, title: "Glosario fiscal para autónomos: términos clave", description: "Definiciones cortas de los términos fiscales que más usa un autónomo: base imponible, devengo, retención, prorrata, módulos y más, con su artículo.", kind: "seccion" },
  blog: { path: BLOG_PATH, title: BLOG_TITLE, description: BLOG_DESCRIPTION, kind: "seccion" },
  decisiones: { path: "/decisiones-autonomo-2027/", title: "Autónomos 2027: IVA anual y pago fraccionado al 19 %", description: "Compara con tus cifras el IVA anual (hasta 85.000 €), el pago fraccionado del IRPF, módulos o directa y SL según el RDL 43/2026. Con plazos y fuentes.", kind: "herramienta" },
  amortizacion: { path: AMORT_PATH, title: AMORT_PAGE.metaTitle, description: AMORT_PAGE.metaDescription, kind: "herramienta" },
  servicios: { path: "/servicios/", title: "Servicios fiscales y jurídicos para autónomos", description: "Alta y baja de autónomo, trimestrales, renta, requerimientos de Hacienda, recursos, planificación fiscal y constitución de sociedades.", kind: "pagina" },
  precios: { path: "/precios/", title: "Precios", description: "Planes de Asesoría Fiscal Digital para autónomos.", kind: "pagina" },
  mcp: { path: "/mcp/", title: "Servidor MCP de fiscalidad española para Claude y ChatGPT", description: "Conecta tu asistente de IA a las calculadoras fiscales de Asesoría Fiscal Digital: cálculos deterministas con desglose y fuentes oficiales.", kind: "desarrolladores" },
  developers: { path: "/developers/", title: "API fiscal para desarrolladores: IRPF, IVA y autónomos", description: "API REST con cálculos fiscales españoles deterministas y versionados. OpenAPI 3.1, resultados con desglose y fuentes oficiales.", kind: "desarrolladores" },
  metodologia: { path: "/metodologia/", title: "Cómo calculamos", description: "Metodología del motor fiscal: determinista, versionado, con aritmética decimal y fuentes oficiales para cada regla.", kind: "pagina" },
  seguridad: { path: "/seguridad/", title: "Seguridad y privacidad", description: "Cómo protegemos tus datos y documentos fiscales.", kind: "pagina" },
  contacto: { path: "/contacto/", title: "Contacto", description: "Correo, teléfono y WhatsApp de Asesoría Fiscal Digital.", kind: "pagina" },
} as const satisfies Record<string, { path: string; title: string; description: string; kind: CatalogKind }>;

/**
 * Índice /autonomos/: todas las guías (y las herramientas clave) agrupadas. Una guía nueva debe
 * entrar en algún grupo; lo comprueba tests/unit/seo-keyword-map.test.ts (sin páginas huérfanas).
 */
export const AUTONOMOS_HUB_GROUPS: Array<{ id: string; title: string; paths: string[] }> = [
  { id: "empezar", title: "Empezar o dejarlo", paths: ["/alta-autonomo/", "/autonomos/alta-iae/", "/modelos/modelo-036/", "/tarifa-plana-autonomos/", "/alta-baja-cambios-autonomo/", "/baja-autonomo/"] },
  { id: "impuestos", title: "Impuestos", paths: ["/autonomos/impuestos/", "/autonomos/irpf/", "/autonomos/declaracion-trimestral/", "/renta-autonomo/", "/gastos-deducibles-autonomos/", "/cierre-de-ano-autonomos/", "/factura-electronica-obligatoria/"] },
  { id: "cotizacion", title: "Seguridad Social", paths: ["/cuota-autonomos/", "/autonomos/base-de-cotizacion/", "/calculadora-baja-autonomo/", "/autonomos/autonomo-societario/", "/autonomos/pluriactividad/"] },
  { id: "crecer", title: "Crecer y delegar", paths: ["/autonomos/pasar-a-sociedad-limitada/", "/autonomo-o-sociedad-limitada/", "/gestoria-autonomos/"] },
];

export function catalog(): CatalogEntry[] {
  const fixed = Object.values(STATIC_PAGES).map((p) => ({ ...p, updatedAt: p.path === BLOG_PATH ? BLOG_UPDATED : SITE_UPDATED }) as CatalogEntry);
  const tools = ROOT_TOOLS().map<CatalogEntry>((t) => ({ path: toolPath(t.slug), title: t.metaTitle, description: t.metaDescription, kind: "herramienta", updatedAt: t.updatedAt, ref: t.slug }));
  const models = MODEL_TOOLS().map<CatalogEntry>((t) => ({ path: toolPath(t.slug), title: t.metaTitle, description: t.metaDescription, kind: "modelo", updatedAt: t.updatedAt, ref: t.slug }));
  const guides = GUIDES.map<CatalogEntry>((g) => ({ path: guidePath(g.slug), title: g.metaTitle, description: g.metaDescription, kind: "guia", updatedAt: g.updatedAt, ref: g.slug }));
  const glossary = GLOSSARY.map<CatalogEntry>((g) => ({ path: glossaryEntryPath(g.slug), title: g.metaTitle, description: g.metaDescription, kind: "glosario", updatedAt: g.updatedAt, ref: g.slug }));
  const posts = BLOG.map<CatalogEntry>((p) => ({ path: blogPostPath(p.slug), title: p.metaTitle, description: p.metaDescription, kind: "blog", updatedAt: p.reviewedAt, ref: p.slug }));
  // Páginas de categoría del blog: una por categoría con entradas (sin `ref`, para no confundirlas con una guía o herramienta).
  const categories = blogCategoriesWithPosts().map<CatalogEntry>((c) => ({ path: c.path, title: c.metaTitle, description: c.metaDescription, kind: "seccion", updatedAt: c.updatedAt }));
  return [...fixed, ...tools, ...models, ...guides, ...glossary, ...posts, ...categories];
}

export function catalogEntry(path: string): CatalogEntry | undefined {
  const p = path.endsWith("/") ? path : `${path}/`;
  return catalog().find((e) => e.path === p);
}
