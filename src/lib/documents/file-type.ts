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
  /** Contenido activo (JavaScript o acciones de lanzamiento): se rechaza aunque nunca lo mostremos en nuestro dominio. */
  active: boolean;
}

const MAX_STREAMS = 400;
const MAX_INFLATED_TOTAL = 40 * 1024 * 1024;
const MAX_INFLATED_ONE = 8 * 1024 * 1024;

/**
 * Lectura mínima de un PDF sin dependencias: cuenta páginas en el texto y en los flujos comprimidos (FlateDecode, donde
 * los PDF modernos guardan los objetos), con topes de descompresión para no abrir la puerta a una «bomba zip».
 */
export function inspectPdf(buf: Uint8Array): PdfInfo {
  const raw = Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength);
  const texts = [raw.toString("latin1")];
  let total = 0;
  let streams = 0;
  let from = 0;
  while (streams < MAX_STREAMS && total < MAX_INFLATED_TOTAL) {
    const s = raw.indexOf("stream", from, "latin1");
    if (s < 0) break;
    let start = s + 6;
    if (raw[start] === 0x0d) start += 1;
    if (raw[start] === 0x0a) start += 1;
    const end = raw.indexOf("endstream", start, "latin1");
    if (end < 0) break;
    from = end + 9;
    // «endstream» también contiene «stream»: se salta.
    if (s >= 3 && raw.toString("latin1", s - 3, s) === "end") continue;
    streams += 1;
    try {
      const out = inflateSync(raw.subarray(start, end), { maxOutputLength: MAX_INFLATED_ONE });
      total += out.length;
      texts.push(out.toString("latin1"));
    } catch {
      // No es FlateDecode (imagen JPEG, etc.) o está truncado: se ignora.
    }
  }
  const all = texts.join("\n");
  const encrypted = /\/Encrypt\b/.test(texts[0]);
  const active = /\/(JavaScript|JS|Launch)\b/.test(all);
  let maxCount = 0;
  for (const m of all.matchAll(/\/Type\s*\/Pages\b/g)) {
    const window = all.slice(Math.max(0, (m.index ?? 0) - 400), (m.index ?? 0) + 400);
    for (const c of window.matchAll(/\/Count\s+(\d+)/g)) maxCount = Math.max(maxCount, Number(c[1]));
  }
  const pageObjects = (all.match(/\/Type\s*\/Page(?![A-Za-z])/g) ?? []).length;
  const pages = maxCount > 0 ? maxCount : pageObjects > 0 ? pageObjects : null;
  return { pages, encrypted, active };
}
