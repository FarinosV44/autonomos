import "server-only";
import { catalog, type CatalogEntry } from "@/content/catalog";
import { pageMarkdown } from "@/server/agent-markdown";
import { SITE } from "@/content/site";

/**
 * Búsqueda léxica sobre NUESTRO contenido (calculadoras, modelos, guías y glosario del catálogo público), para que
 * el asistente cite nuestras páginas. Se indexa el mismo Markdown que /llms-full.txt; sin servicios externos.
 */

export interface ContentHit {
  titulo: string;
  /** Ruta del sitio («/modelos/modelo-303/»). */
  url: string;
  extracto: string;
}

interface Doc {
  entry: CatalogEntry;
  titleTokens: Set<string>;
  descTokens: Set<string>;
  paragraphs: Array<{ text: string; tokens: Set<string> }>;
}

const KINDS = new Set(["herramienta", "modelo", "guia", "glosario"]);

const STOP = new Set(
  "a al algo como con cual cuales cuando de del el ella ellas ellos en era es esta este esto estos hay la las le les lo los me mi mis muy no nos o os para pero por que qué se si sin sobre su sus te tu tus un una uno unos y ya yo tengo tiene puedo debo hacer hago quiero saber cuanto cuánto cuando cómo como".split(" "),
);

/** Minúsculas, sin tildes ni signos; raíz simple (5 letras) para que «facturas» y «facturar» coincidan. */
export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9ñ]+/g, " ")
    .split(" ")
    .filter((w) => w.length > 1 && !STOP.has(w))
    .map((w) => (/^\d+$/.test(w) ? w : w.slice(0, 5)));
}

/** Markdown a texto plano para el extracto: sin enlaces, énfasis ni encabezados. */
function plain(md: string): string {
  return md
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*_`>#|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

let index: Doc[] | null = null;

function buildIndex(): Doc[] {
  const docs: Doc[] = [];
  for (const entry of catalog()) {
    if (!KINDS.has(entry.kind)) continue;
    const md = pageMarkdown(entry.path) ?? "";
    const paragraphs = md
      .split(/\n{2,}/)
      .map(plain)
      .filter((p) => p.length >= 40 && !p.startsWith("Fuente: ") && !p.startsWith("Calculadoras también"))
      .map((text) => ({ text, tokens: new Set(tokenize(text)) }));
    docs.push({ entry, titleTokens: new Set(tokenize(entry.title)), descTokens: new Set(tokenize(entry.description)), paragraphs });
  }
  return docs;
}

function excerpt(text: string, max = 420): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), max - 40))}…`;
}

/** Las `limit` páginas más pertinentes con su mejor párrafo. Sin coincidencias, lista vacía. */
export function searchContent(query: string, limit = 5): ContentHit[] {
  index ??= buildIndex();
  const q = [...new Set(tokenize(query))];
  if (q.length === 0) return [];
  const scored = index
    .map((doc) => {
      let best = { score: 0, text: doc.entry.description };
      for (const p of doc.paragraphs) {
        const s = q.reduce((a, t) => a + (p.tokens.has(t) ? 1 : 0), 0);
        if (s > best.score) best = { score: s, text: p.text };
      }
      const score = q.reduce((a, t) => a + (doc.titleTokens.has(t) ? 3 : 0) + (doc.descTokens.has(t) ? 2 : 0), 0) + best.score;
      return { doc, score, text: best.text };
    })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score || a.doc.entry.path.localeCompare(b.doc.entry.path))
    .slice(0, limit);
  return scored.map((r) => ({ titulo: r.doc.entry.title, url: r.doc.entry.path, extracto: excerpt(r.text) }));
}

/** URL absoluta de una ruta del sitio (para que el modelo la cite tal cual). */
export const absoluteSiteUrl = (path: string) => `${SITE.url}${path}`;
