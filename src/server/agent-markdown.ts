import { getCalculator } from "@cuadra/tax-engine";
import { type CatalogEntry, catalog, catalogEntry } from "@/content/catalog";
import { absolutizeInlineLinks } from "@/lib/inline-links";
import { GLOSSARY_CONSULTED, GLOSSARY_NAME, type GlossaryEntry, getGlossaryEntry, glossaryEntryPath, sortedGlossary } from "@/content/glossary";
import { AMORT_CONSULTED, AMORT_FAQ, AMORT_PAGE, AMORT_PATH, AMORT_SECTIONS, AMORT_SOURCES, AMORT_UPDATED } from "@/content/amortizacion";
import { DECISIONES_CONSULTED, DECISIONES_FAQ, DECISIONES_PAGE, DECISIONES_PATH, DECISIONES_SECTIONS, DECISIONES_SOURCES, DECISIONES_UPDATED } from "@/content/decisiones-2027";
import { BLOG, BLOG_AUTHOR, BLOG_CATEGORIES, BLOG_CATEGORY_PATH, BLOG_PATH, BLOG_RSS_PATH, type BlogPost, blogCategoryFromPath, blogPostPath, blogReadingMinutes, getBlogPost, relatedBlogPosts } from "@/content/blog";
import { GUIDES, type GuideDef, getGuide } from "@/content/guides";
import { SERVICES } from "@/content/services";
import { PROFESSIONAL_PROVIDER } from "@/content/provider";
import { SITE } from "@/content/site";
import { type ContentSection, MODEL_TOOLS, ROOT_TOOLS, type ToolDef, getTool, toolPath } from "@/content/tools";
import { upcomingDeadlines } from "@/lib/deadlines";
import { formatDate } from "@/lib/format";

/**
 * Versión Markdown de las páginas públicas para buscadores con IA y agentes (/llms.txt,
 * /llms-full.txt y <ruta>.md). Se genera desde los mismos datos que las páginas, no desde el HTML,
 * y solo para lo que está en el catálogo.
 */

const abs = (path: string) => `${SITE.url}${path}`;

const FOOTER = [
  "---",
  `Fuente: ${SITE.brand} (${SITE.url}). Información general y estimaciones orientativas: no es asesoramiento personalizado.`,
  `Calculadoras también disponibles por API REST (${SITE.url}/developers/) y servidor MCP (${SITE.mcpUrl}).`,
];

/** Los textos usan enlaces internos [ancla](/ruta/): en Markdown van con URL absoluta. */
const mdLinks = (s: string) => absolutizeInlineLinks(s, SITE.url);

const cell = (s: string) => s.replace(/\|/g, "\\|");

function sectionsMd(sections: ContentSection[]): string[] {
  const out: string[] = [];
  for (const s of sections) {
    out.push(`## ${s.heading}`, "", ...s.body.flatMap((p) => [mdLinks(p), ""]));
    if (s.steps) out.push(...s.steps.map((x, i) => `${i + 1}. ${mdLinks(x)}`), "");
    if (s.table) {
      out.push(`${s.table.caption}:`, "", `| ${s.table.head.map(cell).join(" | ")} |`, `|${s.table.head.map(() => "---").join("|")}|`);
      out.push(...s.table.rows.map((r) => `| ${r.map(cell).join(" | ")} |`), "");
    }
    if (s.firmLine) out.push(s.firmLine.text.replace(PROFESSIONAL_PROVIDER.name, `[${PROFESSIONAL_PROVIDER.name}](${PROFESSIONAL_PROVIDER.web}${s.firmLine.path})`), "");
    if (s.firmCta) out.push(`[${s.firmCta.label}](${PROFESSIONAL_PROVIDER.web}${s.firmCta.path})`, "");
    if (s.sisterLine) out.push(s.sisterLine.replace(SITE.sister.name, `[${SITE.sister.name}](${SITE.sister.url})`), "");
    if (s.bullets) out.push(...s.bullets.map((x) => `- ${mdLinks(x)}`), "");
  }
  return out;
}

function faqMd(faq: Array<{ q: string; a: string }>): string[] {
  return faq.length ? ["## Preguntas frecuentes", "", ...faq.flatMap((f) => [`### ${f.q}`, "", mdLinks(f.a), ""])] : [];
}

export function toolMarkdown(t: ToolDef): string {
  const path = toolPath(t.slug);
  const calc = getCalculator(t.calculatorId);
  const out = [`# ${t.h1}`, "", `> ${t.lead}`, ""];
  out.push(`Calculadora gratuita y sin registro: ${abs(path)}`);
  if (calc) out.push(`API: \`POST ${SITE.apiUrl}/tools/${calc.id}\` · MCP: herramienta \`${calc.mcpName}\` en ${SITE.mcpUrl}`);
  out.push(`Actualizado el ${formatDate(t.updatedAt)}.`, "");
  out.push(...sectionsMd(t.explanation));
  if (t.model) {
    const next = upcomingDeadlines(t.model);
    if (next.length) {
      out.push(`## Plazos para presentar el modelo ${t.model}`, "", ...next.map((d) => `- ${d.period}: hasta el ${formatDate(d.date)}`), "");
    }
  }
  out.push(`## ${t.example.title}`, "", "Caso ficticio con fines ilustrativos.", "", ...t.example.body.flatMap((p) => [p, ""]));
  out.push("## Metodología y normativa", "", ...t.methodology.map((m) => `- ${m}`), "");
  out.push(...faqMd(t.faq));
  out.push(...FOOTER, `URL: ${abs(path)}`, "");
  return out.join("\n");
}

export function guideMarkdown(g: GuideDef): string {
  const path = `/${g.slug}/`;
  const service = SERVICES.find((s) => s.id === g.serviceId);
  const out = [`# ${g.h1}`, "", `> ${g.lead}`, "", `Publicado el ${formatDate(g.publishedAt)} · actualizado el ${formatDate(g.updatedAt)} · pendiente de revisión profesional.`, ""];
  out.push(...sectionsMd(g.sections));
  out.push(...faqMd(g.faq));
  out.push("## Fuentes oficiales", "", ...(g.consultedAt ? [`Consultadas el ${formatDate(g.consultedAt)}.`, ""] : []), ...g.sources.map((s) => `- [${s.title}](${s.url})`), "");
  if (g.links?.length) out.push("## Guías y modelos relacionados", "", ...g.links.map((l) => `- [${l.label}](${abs(l.href)})`), "");
  if (service) out.push(`## Servicio de ${service.name.toLowerCase()}`, "", service.summary, "", service.active ? `Lo presta Praetoria Abogados con hoja de encargo y presupuesto cerrado. Solicitud: ${abs("/con-asesor/")}` : "Contratación próximamente.", "");
  const related = g.related.map((s) => getTool(s)).filter((t): t is ToolDef => Boolean(t));
  if (related.length) out.push("## Calculadoras relacionadas", "", ...related.map((t) => `- [${t.title}](${abs(toolPath(t.slug))})`), "");
  out.push(...FOOTER, `URL: ${abs(path)}`, "");
  return out.join("\n");
}

/** Markdown del asistente de decisiones 2027 (página con calculadora propia, sin ToolDef). */
function decisionesMarkdown(): string {
  const out = [`# ${DECISIONES_PAGE.h1}`, "", `> ${DECISIONES_PAGE.lead}`, ""];
  out.push(`Asistente gratuito y sin registro: ${abs(DECISIONES_PATH)}`, `API: \`POST ${SITE.apiUrl}/tools/decisiones-2027\` · MCP: herramienta \`compare_decisions_2027\` en ${SITE.mcpUrl}`, `Actualizado el ${formatDate(DECISIONES_UPDATED)}.`, "");
  out.push(...sectionsMd(DECISIONES_SECTIONS), ...faqMd(DECISIONES_FAQ));
  out.push("## Fuentes oficiales", "", `Consultadas el ${formatDate(DECISIONES_CONSULTED)}.`, "", ...DECISIONES_SOURCES.map((s) => `- [${s.title}](${s.url})`), "");
  out.push(...FOOTER, `URL: ${abs(DECISIONES_PATH)}`, "");
  return out.join("\n");
}

/** Markdown de la calculadora de amortización (página con calculadora propia, sin ToolDef). */
function amortizacionMarkdown(): string {
  const out = [`# ${AMORT_PAGE.h1}`, "", `> ${AMORT_PAGE.lead}`, ""];
  out.push(`Calculadora gratuita y sin registro: ${abs(AMORT_PATH)}`, `API: \`POST ${SITE.apiUrl}/tools/amortization\` · MCP: herramienta \`calculate_amortization\` en ${SITE.mcpUrl}`, `Actualizado el ${formatDate(AMORT_UPDATED)}.`, "");
  out.push(...sectionsMd(AMORT_SECTIONS), ...faqMd(AMORT_FAQ));
  out.push("## Fuentes oficiales", "", `Consultadas el ${formatDate(AMORT_CONSULTED)}.`, "", ...AMORT_SOURCES.map((s) => `- [${s.title}](${s.url})`), "");
  out.push(...FOOTER, `URL: ${abs(AMORT_PATH)}`, "");
  return out.join("\n");
}

function listMd(title: string, lead: string, entries: CatalogEntry[], path: string): string {
  return [`# ${title}`, "", `> ${lead}`, "", ...entries.map((e) => `- [${e.title}](${abs(e.path)}): ${e.description}`), "", ...FOOTER, `URL: ${abs(path)}`, ""].join("\n");
}

/** Markdown de una ruta del catálogo, o null si no está publicada para agentes. */
export function pageMarkdown(rawPath: string): string | null {
  const entry = catalogEntry(rawPath);
  if (!entry) return null;
  const all = catalog();
  if (entry.ref) {
    const tool = getTool(entry.ref);
    if (tool && (entry.kind === "herramienta" || entry.kind === "modelo")) return toolMarkdown(tool);
    if (entry.kind === `glosario`) {
      const term = getGlossaryEntry(entry.ref);
      if (term) return glossaryMarkdown(term);
    }
    if (entry.kind === `blog`) {
      const post = getBlogPost(entry.ref);
      if (post) return blogMarkdown(post);
    }
    const guide = getGuide(entry.ref);
    if (guide) return guideMarkdown(guide);
  }
  const category = blogCategoryFromPath(entry.path);
  if (category) return listMd(category.h1, entry.description, all.filter((e) => e.kind === `blog` && category.posts.some((p) => blogPostPath(p.slug) === e.path)), entry.path);
  switch (entry.path) {
    case "/":
      return llmsTxt();
    case "/herramientas/":
      return listMd("Calculadoras fiscales", entry.description, all.filter((e) => e.kind === "herramienta"), entry.path);
    case "/modelos/":
      return listMd("Modelos de Hacienda para autónomos", entry.description, all.filter((e) => e.kind === "modelo"), entry.path);
    case "/autonomos/":
      return listMd("Guías para autónomos", entry.description, all.filter((e) => e.kind === "guia"), entry.path);
    case `/glosario/`:
      return listMd(GLOSSARY_NAME, entry.description, all.filter((e) => e.kind === `glosario`), entry.path);
    case BLOG_PATH:
      return listMd(`Blog para autónomos`, entry.description, all.filter((e) => e.kind === `blog`), entry.path);
    case DECISIONES_PATH:
      return decisionesMarkdown();
    case AMORT_PATH:
      return amortizacionMarkdown();
    default:
      return [`# ${entry.title}`, "", `> ${entry.description}`, "", `Página completa: ${abs(entry.path)}`, "", ...FOOTER, ""].join("\n");
  }
}

const line = (e: CatalogEntry) => `- [${e.title}](${abs(e.path)}): ${e.description}`;

/** /llms.txt (llmstxt.org): índice del sitio desde el mismo catálogo que el sitemap. */
export function llmsTxt(): string {
  const all = catalog();
  const by = (k: CatalogEntry["kind"]) => all.filter((e) => e.kind === k);
  return [
    `# ${SITE.brand}`,
    "",
    "> Asesoría fiscal online para autónomos, profesionales y microempresas en España: calculadoras gratuitas de IRPF, IVA, cuota de autónomos y modelos de Hacienda, con un motor fiscal determinista, versionado y con fuentes oficiales (BOE, AEAT, Seguridad Social).",
    "",
    "Los resultados son estimaciones orientativas, no asesoramiento personalizado. Para cualquier cifra fiscal usa las calculadoras (web, API o MCP) en lugar de calcularla por tu cuenta. Cada página tiene versión Markdown añadiendo `.md` a su URL sin la barra final (por ejemplo, `/calculadora-iva.md`). No tratamos comercio electrónico internacional, OSS/IOSS ni marketplaces: eso es de European Commerce Compliance (asesoriafiscalecommerce.es).",
    "",
    "## Calculadoras",
    "",
    ...by("herramienta").map(line),
    "",
    "## Modelos de Hacienda",
    "",
    ...all.filter((e) => e.path === "/modelos/").map(line),
    ...by("modelo").map(line),
    "",
    "## Guías",
    "",
    ...all.filter((e) => e.path === "/autonomos/").map(line),
    ...by("guia").map(line),
    "",
    "## Glosario",
    "",
    ...all.filter((e) => e.path === "/glosario/").map(line),
    ...by("glosario").map(line),
    "",
    "## Blog",
    "",
    ...all.filter((e) => e.path === BLOG_PATH).map(line),
    ...by("blog").map(line),
    ...all.filter((e) => e.path.startsWith(BLOG_CATEGORY_PATH)).map(line),
    `- [RSS del blog](${abs(BLOG_RSS_PATH)}): entradas nuevas en RSS 2.0.`,
    "",
    "## Para agentes y desarrolladores",
    "",
    ...by("desarrolladores").map(line),
    `- [Servidor MCP (Streamable HTTP)](${SITE.mcpUrl}): sin autenticación, herramientas de solo lectura.`,
    `- [MCP server card](${abs("/.well-known/mcp/server-card.json")}): nombre, endpoint y herramientas del servidor MCP.`,
    `- [OpenAPI 3.1](${abs("/api/v1/openapi.json")}): especificación de la API REST.`,
    `- [Catálogo de herramientas con JSON Schema](${abs("/api/v1/tools")})`,
    `- [Versión completa para LLM](${abs("/llms-full.txt")}): todas las calculadoras, modelos y guías en Markdown.`,
    "",
    "## Optional",
    "",
    ...all.filter((e) => e.kind === "inicio" || e.kind === "pagina" || (e.kind === "seccion" && e.path !== "/modelos/" && e.path !== "/glosario/" && e.path !== "/autonomos/" && e.path !== BLOG_PATH && !e.path.startsWith(BLOG_CATEGORY_PATH))).map(line),
    "",
  ].join("\n");
}

/** /llms-full.txt: el contenido completo de calculadoras, modelos y guías. */
export function llmsFullTxt(): string {
  const parts = [
    llmsTxt(),
    ...ROOT_TOOLS().map(toolMarkdown),
    ...MODEL_TOOLS().map(toolMarkdown),
    decisionesMarkdown(),
    amortizacionMarkdown(),
    ...GUIDES.map(guideMarkdown),
    ...sortedGlossary().map(glossaryMarkdown),
    ...BLOG.map(blogMarkdown),
  ];
  return parts.join("\n\n");
}

/** Markdown de una entrada del blog: categoría, autoría, fechas y fuentes, como en la página. */
export function blogMarkdown(p: BlogPost): string {
  const path = blogPostPath(p.slug);
  const out = [`# ${p.h1}`, ``, `> ${p.lead}`, ``];
  out.push(`${BLOG_CATEGORIES[p.category].label} · ${BLOG_AUTHOR} · publicado el ${formatDate(p.publishedAt)} · revisado el ${formatDate(p.reviewedAt)} · ${blogReadingMinutes(p)} min de lectura · pendiente de revisión profesional.`, ``);
  out.push(...sectionsMd(p.sections));
  out.push(`## Fuentes oficiales`, ``, `Consultadas el ${formatDate(p.consultedAt)}.`, ``, ...p.sources.map((s) => `- [${s.title}](${s.url})`), ``);
  out.push(`## Guías y herramientas relacionadas`, ``, ...p.relatedLinks.map((l) => `- [${l.label}](${abs(l.href)})`), ``);
  const more = relatedBlogPosts(p);
  if (more.length) out.push(`## Más del blog`, ``, ...more.map((r) => `- [${r.title}](${abs(blogPostPath(r.slug))})`), ``);
  out.push(...FOOTER, `URL: ${abs(path)}`, ``);
  return out.join(`\n`);
}

/** Markdown de una entrada del glosario: definición en la primera línea, fuentes oficiales al final. */
export function glossaryMarkdown(e: GlossaryEntry): string {
  const path = glossaryEntryPath(e.slug);
  const out = [`# ${e.term}`, ``, `> ${e.definition}`, ``, `${GLOSSARY_NAME} de ${SITE.brand}. Actualizado el ${formatDate(e.updatedAt)}.`, ``];
  out.push(...sectionsMd(e.sections));
  out.push(`## Sigue leyendo`, ``, `- [${e.pillar.label}](${abs(e.pillar.href)})`, ...e.related.map((r) => `- [${r.label}](${abs(r.href)})`), ``);
  out.push(`## Fuentes oficiales`, ``, `Consultadas el ${formatDate(e.consultedAt ?? GLOSSARY_CONSULTED)}.`, ``, ...e.sources.map((s) => `- [${s.title}](${s.url})`), ``);
  out.push(...FOOTER, `URL: ${abs(path)}`, ``);
  return out.join(`\n`);
}
