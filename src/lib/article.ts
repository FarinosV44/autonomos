import type { ContentSection } from "@/content/tools";
import { stripInlineLinks } from "@/lib/inline-links";

/** Anclas que la plantilla ya usa y que ninguna sección puede ocupar. */
export const RESERVED_ANCHORS = ["preguntas-frecuentes", "fuentes-oficiales", "sigue-leyendo", "cta-final", "contenido"] as const;

/** Palabras por minuto para el tiempo de lectura (el mismo valor que usa el blog). */
const WPM = 200;

/** Identificador de ancla ASCII a partir de un encabezado («Qué dice la norma» → «que-dice-la-norma»). */
export function slugifyHeading(text: string): string {
  return (
    stripInlineLinks(text)
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60)
      .replace(/-+$/g, "") || "seccion"
  );
}

/** Anclas únicas, una por sección y en el mismo orden (si dos encabezados coinciden, el segundo lleva «-2»). */
export function sectionAnchors(sections: ContentSection[], taken: string[] = []): string[] {
  const used = new Set(taken);
  return sections.map((s) => {
    const base = slugifyHeading(s.heading);
    let id = base;
    for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
    used.add(id);
    return id;
  });
}

/** Texto visible de unas secciones (sin la sintaxis de enlaces internos), para contar palabras. */
export function sectionsPlainText(sections: ContentSection[], extra: string[] = []): string {
  const parts = [...extra];
  for (const s of sections) {
    parts.push(s.heading, ...s.body, ...(s.steps ?? []), ...(s.bullets ?? []));
    if (s.table) parts.push(s.table.caption, ...s.table.head, ...s.table.rows.flat());
  }
  return stripInlineLinks(parts.join(" "));
}

export function countWords(text: string): number {
  return text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

export function readingMinutesFor(words: number): number {
  return Math.max(1, Math.ceil(words / WPM));
}
