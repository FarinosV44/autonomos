/**
 * Escritor mínimo de PDF 1.4 de una página, sin dependencias: texto con las fuentes estándar Helvetica y Helvetica-Bold
 * (WinAnsiEncoding, que cubre el castellano y el «€») y rectángulos rellenos (para el QR y las líneas). Determinista: con la
 * misma entrada da los mismos bytes. Se eligió frente a pdf-lib (19 MB sin publicar desde 2021) y sus bifurcaciones porque la
 * factura solo necesita texto y rectángulos (justificación en docs/VERIFACTU.md).
 *
 * Límites conocidos: una sola página; anchos de Helvetica aproximados para letras (exactos para cifras, signos y «€», que son los
 * que se alinean a la derecha); un carácter fuera de Windows-1252 se escribe como «?».
 */

/** Tamaño A4 en puntos. */
export const A4 = { width: 595.28, height: 841.89 } as const;
export const MM = 72 / 25.4;

export type FontName = "regular" | "bold";

/** Anchos (1/1000 em) de Helvetica, ASCII 32-126 (Adobe Core14 AFM). */
const HELVETICA_ASCII = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
  1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
  333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];

/** Windows-1252 para los puntos de código fuera de Latin-1 que importan aquí. */
const CP1252_EXTRA: Record<string, number> = { "€": 0x80, "‚": 0x82, "…": 0x85, "‘": 0x91, "’": 0x92, "“": 0x93, "”": 0x94, "•": 0x95, "–": 0x96, "—": 0x97, "™": 0x99 };

/** Texto → bytes Windows-1252. Espacios finos y de no separación pasan a espacio; lo que no existe en la tabla, «?». */
export function toWinAnsi(s: string): number[] {
  const out: number[] = [];
  for (const ch of s.normalize("NFC")) {
    const cp = ch.codePointAt(0)!;
    if (ch === " " || ch === " " || ch === " ") out.push(0x20);
    else if (cp >= 0x20 && cp <= 0x7e) out.push(cp);
    else if (cp >= 0xa1 && cp <= 0xff) out.push(cp);
    else if (CP1252_EXTRA[ch] !== undefined) out.push(CP1252_EXTRA[ch]);
    else if (ch === "−") out.push(0x2d);
    else out.push(0x3f);
  }
  return out;
}

/** Ancho de una letra acentuada o de un signo de Latin-1: el de su letra base o una aproximación prudente. */
function byteWidth(b: number): number {
  if (b >= 0x20 && b <= 0x7e) return HELVETICA_ASCII[b - 0x20];
  if (b === 0x80) return 556; // €
  const base = String.fromCharCode(b).normalize("NFD")[0];
  const c = base.charCodeAt(0);
  if (c >= 0x20 && c <= 0x7e && c !== b) return HELVETICA_ASCII[c - 0x20];
  return 600;
}

/** Ancho en puntos del texto con la fuente y el cuerpo dados. La negrita se aproxima (+6 %) salvo en cifras y signos. */
export function textWidth(s: string, size: number, font: FontName = "regular"): number {
  let units = 0;
  for (const b of toWinAnsi(s)) {
    const w = byteWidth(b);
    const digitLike = (b >= 0x30 && b <= 0x39) || b === 0x2c || b === 0x2e || b === 0x20 || b === 0x80;
    units += font === "bold" && !digitLike ? w * 1.06 : w;
  }
  return (units * size) / 1000;
}

/** Parte un texto en líneas que caben en `maxWidth` (por palabras; una palabra más larga que la línea se corta). */
export function wrapText(s: string, size: number, maxWidth: number, font: FontName = "regular"): string[] {
  const lines: string[] = [];
  for (const para of s.replace(/\r\n?/g, "\n").split("\n")) {
    let line = "";
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const candidate = line ? `${line} ${word}` : word;
      if (textWidth(candidate, size, font) <= maxWidth) {
        line = candidate;
        continue;
      }
      if (line) lines.push(line);
      let rest = word;
      while (textWidth(rest, size, font) > maxWidth) {
        let n = rest.length;
        while (n > 1 && textWidth(rest.slice(0, n), size, font) > maxWidth) n--;
        lines.push(rest.slice(0, n));
        rest = rest.slice(n);
      }
      line = rest;
    }
    lines.push(line);
  }
  return lines;
}

const num = (n: number) => {
  const r = Math.round(n * 100) / 100;
  return Object.is(r, -0) ? "0" : String(r);
};
const hex = (bytes: number[]) => bytes.map((b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();

/** Página en construcción: coordenadas en puntos con el origen ARRIBA a la izquierda (y crece hacia abajo). */
export class PdfPage {
  private ops: string[] = [];
  private low = 0;

  /** Lo más bajo que se ha dibujado (puntos desde arriba): permite comprobar que nada se sale del margen inferior. */
  get lowest(): number {
    return this.low;
  }

  private mark(y: number): void {
    if (y > this.low) this.low = y;
  }

  /** Texto con la línea base en (x, y). `align` coloca x a la izquierda, al centro o a la derecha del texto. */
  text(s: string, x: number, y: number, size: number, opts: { font?: FontName; align?: "left" | "center" | "right"; gray?: number } = {}): void {
    const font = opts.font ?? "regular";
    const w = textWidth(s, size, font);
    const x0 = opts.align === "center" ? x - w / 2 : opts.align === "right" ? x - w : x;
    const g = opts.gray ?? 0;
    this.mark(y + size * 0.25); // trazos que bajan de la línea base
    this.ops.push(`BT ${num(g)} g /${font === "bold" ? "F2" : "F1"} ${num(size)} Tf ${num(x0)} ${num(A4.height - y)} Td <${hex(toWinAnsi(s))}> Tj ET`);
  }

  /** Rectángulo relleno de (x, y) arriba a la izquierda, con su ancho y alto. gray: 0 negro, 1 blanco. */
  rect(x: number, y: number, w: number, h: number, gray = 0): void {
    this.mark(y + h);
    this.ops.push(`${num(gray)} g ${num(x)} ${num(A4.height - y - h)} ${num(w)} ${num(h)} re f`);
  }

  /** Línea horizontal fina. */
  hline(x1: number, x2: number, y: number, gray = 0.75, width = 0.6): void {
    this.mark(y);
    this.ops.push(`${num(gray)} G ${num(width)} w ${num(x1)} ${num(A4.height - y)} m ${num(x2)} ${num(A4.height - y)} l S`);
  }

  /** Varios rectángulos de una sola vez (los módulos del QR), en negro. */
  rects(list: ReadonlyArray<readonly [number, number, number, number]>): void {
    if (list.length === 0) return;
    for (const [, y, , h] of list) this.mark(y + h);
    this.ops.push("0 g " + list.map(([x, y, w, h]) => `${num(x)} ${num(A4.height - y - h)} ${num(w)} ${num(h)} re`).join(" ") + " f");
  }

  content(): string {
    return this.ops.join("\n");
  }
}

const latin1 = (s: string) => Buffer.from(s, "latin1");

/** Cadena literal de PDF para el diccionario Info (solo ASCII; el resto se cambia por «?»). */
function infoString(s: string): string {
  const ascii = toWinAnsi(s)
    .map((b) => (b < 0x80 ? String.fromCharCode(b) : "?"))
    .join("");
  return `(${ascii.replace(/[\\()]/g, (c) => `\\${c}`)})`;
}

/** Documento de una o varias páginas A4 con las dos fuentes estándar. */
export function renderPdf(pages: PdfPage | readonly PdfPage[], info: { title: string; creationDate: Date }): Uint8Array {
  const list: readonly PdfPage[] = pages instanceof PdfPage ? [pages] : pages;
  if (list.length === 0) throw new Error("renderPdf: sin páginas");
  const d = info.creationDate;
  const pad = (n: number) => String(n).padStart(2, "0");
  const date = `D:${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
  // 1 catálogo, 2 árbol de páginas, 3 y 4 fuentes; por cada página, su objeto Page y su contenido; al final, Info.
  const pageObj = (i: number) => 5 + i * 2;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${list.map((_, i) => `${pageObj(i)} 0 R`).join(" ")}] /Count ${list.length} >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
  ];
  list.forEach((page, i) => {
    const content = page.content();
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4.width} ${A4.height}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${pageObj(i) + 1} 0 R >>`,
      `<< /Length ${latin1(content).length} >>\nstream\n${content}\nendstream`,
    );
  });
  objects.push(`<< /Title ${infoString(info.title)} /Producer (asesoriafiscaldigital.es) /CreationDate (${date}) >>`);
  let body = "%PDF-1.4\n%\xE2\xE3\xCF\xD3\n";
  const offsets: number[] = [];
  objects.forEach((o, i) => {
    offsets.push(latin1(body).length);
    body += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = latin1(body).length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) body += `${String(off).padStart(10, "0")} 00000 n \n`;
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info ${objects.length} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new Uint8Array(latin1(body));
}
