/**
 * Enlaces internos dentro de los textos de contenido: `[ancla descriptiva](/ruta/)`.
 * Una única definición para la página (RichText), el JSON-LD (plainText), el Markdown y las pruebas.
 * Solo rutas del propio sitio: `//host` y `/\host` los trata el navegador como otro origen y no se enlazan.
 */
const SOURCE = String.raw`\[([^\]]+)\]\((\/(?![\/\u005c])[^)\s]*)\)`;

/** Expresión nueva en cada llamada: las globales guardan estado (lastIndex) entre usos. */
export const inlineLinkRegex = () => new RegExp(SOURCE, "g");

/** Quita los enlaces internos de un texto y deja solo el ancla. */
export const stripInlineLinks = (text: string) => text.replace(inlineLinkRegex(), "$1");

/** Convierte los enlaces internos en enlaces con URL absoluta (para Markdown). */
export const absolutizeInlineLinks = (text: string, origin: string) => text.replace(inlineLinkRegex(), (_m, label: string, path: string) => `[${label}](${origin}${path})`);

/** Rutas internas enlazadas en un texto. */
export const inlineLinkPaths = (text: string) => [...text.matchAll(inlineLinkRegex())].map((m) => m[2]);
