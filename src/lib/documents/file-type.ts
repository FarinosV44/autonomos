import { inflateSync } from "node:zlib";

/**
 * Tipo real de un archivo subido por sus primeros bytes («magic bytes»), nunca por la extensión ni por el tipo que
 * declara el navegador. Solo se admiten formatos de imagen y PDF: no hay antivirus, así que se restringe a formatos que
 * no ejecutamos ni mostramos como HTML.
 */
export type DocFileKind = "pdf" | "jpeg" | "png" | "webp" | "heic";

export const KIND_MIME: Record<DocFileKind, string> = {
  pdf: "application/pdf",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  heic: "image/heic",
};
export const KIND_EXT: Record<DocFileKind, string> = { pdf: "pdf", jpeg: "jpg", png: "png", webp: "webp", heic: "heic" };

/** Marcas «ftyp» de HEIC/HEIF (fotos del iPhone). AVIF no se admite. */
const HEIF_BRANDS = new Set(["heic", "heix", "hevc", "hevx", "heim", "heis", "hevm", "hevs", "mif1", "msf1"]);

const ascii = (b: Uint8Array, start: number, len: number) => String.fromCharCode(...b.subarray(start, start + len));

export function detectFileKind(b: Uint8Array): DocFileKind | null {
  if (b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpeg";
  if (b[0] === 0x89 && ascii(b, 1, 3) === "PNG" && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return "png";
  if (ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 4) === "WEBP") return "webp";
  if (ascii(b, 4, 4) === "ftyp" && HEIF_BRANDS.has(ascii(b, 8, 4).toLowerCase())) return "heic";
  if (ascii(b, 0, 5) === "%PDF-") return "pdf";
  return null;
}

export interface PdfInfo {
  /** Páginas según el árbol de páginas (o, si no aparece, según los objetos de página); null si no se pudo leer. */
  pages: number | null;
  /** PDF cifrado o con contraseña: el modelo no puede leerlo. */
  encrypted: boolean;
  /** Contenido activo o externo (JavaScript, acciones automáticas, enlaces, formularios, adjuntos, XFA). */
  active: boolean;
  /** Algún flujo no se ha podido inspeccionar (filtro desconocido, compresión rota o demasiado grande): falla cerrado. */
  uninspectable: boolean;
}

const MAX_STREAMS = 300;
const MAX_INFLATED_TOTAL = 24 * 1024 * 1024;
const MAX_INFLATED_ONE = 6 * 1024 * 1024;

/** Claves que delatan contenido activo o externo. Se buscan con los nombres ya decodificados (#xx). */
// /URI (enlaces) se permite: muchas facturas legítimas los llevan y aquí nunca se abre ni se renderiza el PDF con contenido activo.
const ACTIVE_KEYS = /\/(JavaScript|JS|AA|OpenAction|Launch|SubmitForm|ImportData|EmbeddedFile|EmbeddedFiles|XFA|RichMedia|GoToR|GoToE)(?![A-Za-z0-9])/;
/** Filtros de imagen: su contenido no puede esconder objetos PDF y no hace falta descomprimirlos. */
const IMAGE_FILTERS = new Set(["DCTDecode", "JPXDecode", "CCITTFaxDecode", "JBIG2Decode"]);
const NAME_TOKEN = /\/[^\s/[\]<>(){}%]*/g;

/** Decodifica las secuencias #xx de los nombres PDF (/Java#53cript es /JavaScript). */
export function decodePdfNames(s: string): string {
  return s.replace(NAME_TOKEN, (name) => (name.includes("#") ? name.replace(/#([0-9A-Fa-f]{2})/g, (_m, h: string) => String.fromCharCode(parseInt(h, 16))) : name));
}

/** Filtros declarados en el diccionario de un flujo (el texto entre «<<» y «stream»). */
function streamFilters(dict: string): string[] {
  const m = /\/Filter\s*(\[[^\]]*\]|\/[A-Za-z0-9]+)/.exec(dict);
  if (!m) return [];
  return [...m[1].matchAll(/\/([A-Za-z0-9]+)/g)].map((x) => x[1]);
}

/**
 * Lectura mínima de un PDF sin dependencias y con límites estrictos: cuenta páginas en el texto y en los flujos
 * comprimidos (FlateDecode, donde los PDF modernos guardan los objetos) y busca contenido activo. Falla CERRADO: un
 * flujo con un filtro que no sabemos leer (salvo imágenes) o que no se descomprime dentro de los topes deja el PDF
 * como «no inspeccionable».
 */
export function inspectPdf(buf: Uint8Array): PdfInfo {
  const raw = Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength);
  const head = raw.toString("latin1");
  const texts = [decodePdfNames(head)];
  let total = 0;
  let streams = 0;
  let uninspectable = false;
  let from = 0;
  while (!uninspectable) {
    const s = raw.indexOf("stream", from, "latin1");
    if (s < 0) break;
    let start = s + 6;
    if (raw[start] === 0x0d) start += 1;
    if (raw[start] === 0x0a) start += 1;
    const end = raw.indexOf("endstream", start, "latin1");
    if (end < 0) {
      uninspectable = true;
      break;
    }
    from = end + 9;
    // «endstream» también contiene «stream»: se salta.
    if (s >= 3 && raw.toString("latin1", s - 3, s) === "end") continue;
    streams += 1;
    if (streams > MAX_STREAMS) {
      uninspectable = true;
      break;
    }
    const dictStart = head.lastIndexOf("<<", s);
    const filters = streamFilters(decodePdfNames(head.slice(Math.max(0, dictStart), s)));
    // Sin compresión su texto ya está en `head`; las imágenes no pueden esconder objetos.
    if (filters.length === 0 || filters.every((f) => IMAGE_FILTERS.has(f))) continue;
    if (filters.length !== 1 || filters[0] !== "FlateDecode") {
      uninspectable = true;
      break;
    }
    try {
      const out = inflateSync(raw.subarray(start, end), { maxOutputLength: MAX_INFLATED_ONE });
      total += out.length;
      if (total > MAX_INFLATED_TOTAL) {
        uninspectable = true;
        break;
      }
      texts.push(decodePdfNames(out.toString("latin1")));
    } catch {
      uninspectable = true;
      break;
    }
  }
  const all = texts.join("\n");
  const encrypted = /\/Encrypt(?![A-Za-z0-9])/.test(texts[0]);
  const active = ACTIVE_KEYS.test(all);
  let maxCount = 0;
  for (const m of all.matchAll(/\/Type\s*\/Pages(?![A-Za-z0-9])/g)) {
    const window = all.slice(Math.max(0, (m.index ?? 0) - 400), (m.index ?? 0) + 400);
    for (const c of window.matchAll(/\/Count\s+(\d+)/g)) maxCount = Math.max(maxCount, Number(c[1]));
  }
  const pageObjects = (all.match(/\/Type\s*\/Page(?![A-Za-z0-9])/g) ?? []).length;
  const pages = maxCount > 0 ? maxCount : pageObjects > 0 ? pageObjects : null;
  return { pages, encrypted, active, uninspectable };
}

const INFO_LITERAL = /(\/(?:Author|Creator|Producer|Title|Subject|Keywords)\s*\()((?:[^()]|\([^()]*\))*)(\))/g;
const INFO_HEX = /(\/(?:Author|Creator|Producer|Title|Subject|Keywords)\s*<)([0-9A-Fa-f\s]*)(>)/g;

/**
 * Datos mínimos: borra (con espacios, sin cambiar la longitud ni los desplazamientos de la tabla xref) los valores de
 * autor, creador, productor, título, asunto y palabras clave del diccionario de información cuando está sin comprimir.
 * Es un mejor esfuerzo: los metadatos dentro de flujos comprimidos (XMP) no se tocan.
 */
export function blankPdfInfo(buf: Buffer): Buffer {
  const s = buf.toString("latin1");
  const out = s
    .replace(INFO_LITERAL, (_m, a: string, v: string, b: string) => a + " ".repeat(v.length) + b)
    .replace(INFO_HEX, (_m, a: string, v: string, b: string) => a + v.replace(/[0-9A-Fa-f]/g, "0") + b);
  return out === s ? buf : Buffer.from(out, "latin1");
}
