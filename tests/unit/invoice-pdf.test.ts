import jsQR from "jsqr";
import { describe, expect, it } from "vitest";
import { QR_LAYOUT, buildInvoicePdf, formatEuros, vatMentionFromXml, type InvoicePdfData } from "@/lib/invoice-pdf";
import { A4, MM, textWidth, toWinAnsi, wrapText } from "@/lib/pdf/mini-pdf";
import { qrUrlFromParams } from "@/lib/verifactu/qr";
import { qrMatrix } from "@/lib/verifactu/qr-matrix";

/**
 * PDF de la factura registrada: datos obligatorios del RD 1619/2012 (art. 6.1) y QR tributario (Orden HAC/1177/2024, arts. 20 y 21;
 * especificación del QR de la AEAT v0.5.0, apartado 3). El QR se DECODIFICA desde los rectángulos dibujados en el PDF con jsQR, un
 * lector independiente del generador, y debe dar exactamente la URL de cotejo.
 */

const URL = qrUrlFromParams({ nif: "89890001K", numserie: "A-2026-0007", fecha: "03-12-2026", importe: "1210.00" }, "preproduction");

const base: InvoicePdfData = {
  numSerie: "A-2026-0007",
  issueDate: "2026-12-03",
  operationDate: "2026-11-20",
  issuer: { name: "Ana Pérez Núñez", nif: "89890001K", address: "Calle de la Paz 3, 46003 Valencia" },
  recipient: { name: "Cliente Ejemplo, S.L.", nif: "B12345674", address: "Calle Mayor 1, 46001 València" },
  description: "Diseño de la web corporativa (noviembre): maquetación, pruebas de accesibilidad y puesta en marcha.",
  quantity: 2,
  unitPriceCents: 50_000,
  baseCents: 100_000,
  vatRate: 21,
  vatCents: 21_000,
  withholdingRate: 15,
  withholdingCents: 15_000,
  importeTotalCents: 121_000,
  totalDueCents: 106_000,
  qrUrl: URL,
  environment: "preproduction",
  voided: false,
  createdAt: new Date("2026-12-03T10:00:00Z"),
};

const latin1 = (b: Uint8Array) => Buffer.from(b).toString("latin1");
const CP1252_BACK: Record<number, string> = { 0x80: "€" };

/** Textos del flujo de contenido, con su posición (coordenadas PDF: y crece hacia arriba). */
function texts(pdf: Uint8Array): { s: string; x: number; y: number; size: number }[] {
  const out: { s: string; x: number; y: number; size: number }[] = [];
  for (const m of latin1(pdf).matchAll(/\/F[12] ([\d.]+) Tf ([\d.-]+) ([\d.-]+) Td <([0-9A-F]*)> Tj/g)) {
    const bytes = m[4].match(/../g)?.map((h) => parseInt(h, 16)) ?? [];
    out.push({ s: bytes.map((b) => CP1252_BACK[b] ?? String.fromCharCode(b)).join(""), size: Number(m[1]), x: Number(m[2]), y: Number(m[3]) });
  }
  return out;
}

/** Rectángulos negros del QR (la operación «0 g … re … f» con muchos rectángulos). */
function qrRects(pdf: Uint8Array): number[][] {
  const line = latin1(pdf)
    .split("\n")
    .filter((l) => l.startsWith("0 g ") && l.endsWith(" f"))
    .sort((a, b) => b.length - a.length)[0];
  return [...line.matchAll(/([\d.-]+) ([\d.-]+) ([\d.-]+) ([\d.-]+) re/g)].map((m) => m.slice(1, 5).map(Number));
}

function decodeDrawnQr(rects: number[][]): { text: string | null; widthPt: number } {
  const minX = Math.min(...rects.map((r) => r[0]));
  const maxX = Math.max(...rects.map((r) => r[0] + r[2]));
  const minY = Math.min(...rects.map((r) => r[1]));
  const maxY = Math.max(...rects.map((r) => r[1] + r[3]));
  const scale = 4;
  const pad = 40;
  const W = Math.ceil((maxX - minX) * scale) + 2 * pad;
  const H = Math.ceil((maxY - minY) * scale) + 2 * pad;
  const data = new Uint8ClampedArray(W * H * 4).fill(255);
  for (const [x, y, w, h] of rects) {
    const x0 = Math.round((x - minX) * scale) + pad;
    const x1 = Math.round((x + w - minX) * scale) + pad;
    // PDF: y hacia arriba → fila de imagen hacia abajo.
    const y0 = Math.round((maxY - (y + h)) * scale) + pad;
    const y1 = Math.round((maxY - y) * scale) + pad;
    for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) data.fill(0, (yy * W + xx) * 4, (yy * W + xx) * 4 + 3);
  }
  return { text: jsQR(data, W, H)?.data ?? null, widthPt: maxX - minX };
}

describe("PDF de la factura registrada", () => {
  const pdf = buildInvoicePdf(base);
  const t = texts(pdf);
  const all = t.map((x) => x.s).join("\n");

  it("es un PDF de una página bien formado (cabecera, xref con desplazamientos correctos y fin)", () => {
    const s = latin1(pdf);
    expect(s.startsWith("%PDF-1.4\n")).toBe(true);
    expect(s.trimEnd().endsWith("%%EOF")).toBe(true);
    expect(s).toContain("/Count 1");
    const xref = Number(/startxref\n(\d+)/.exec(s)![1]);
    expect(s.slice(xref, xref + 4)).toBe("xref");
    for (const m of s.slice(xref).matchAll(/^(\d{10}) 00000 n $/gm)) expect(s.slice(Number(m[1])).match(/^\d+ 0 obj/)).not.toBeNull();
    expect(s).toContain("/BaseFont /Helvetica /Encoding /WinAnsiEncoding");
  });

  it("es determinista", () => {
    expect(Buffer.from(buildInvoicePdf(base)).equals(Buffer.from(pdf))).toBe(true);
  });

  it("lleva los datos obligatorios de una factura completa (RD 1619/2012, art. 6.1)", () => {
    expect(all).toContain("A-2026-0007"); // número y serie
    expect(all).toContain("03/12/2026"); // fecha de expedición
    expect(all).toContain("Fecha de la operación: 20/11/2026"); // si difiere (letra j)
    expect(all).toContain("Domicilio: Calle de la Paz 3, 46003 Valencia"); // domicilio del emisor (letra e)
    expect(all).toContain("Cantidad");
    expect(all).toContain("Precio unitario");
    expect(all).toContain("500,00 €");
    expect(all).toContain("Ana Pérez Núñez"); // emisor
    expect(all).toContain("NIF: 89890001K");
    expect(all).toContain("Cliente Ejemplo, S.L."); // destinatario
    expect(all).toContain("NIF: B12345674");
    expect(all).toContain("Domicilio: Calle Mayor 1, 46001 València");
    expect(all).toContain("Diseño de la web corporativa"); // descripción
    expect(all).toContain("1.000,00 €"); // base
    expect(all).toContain("21 %"); // tipo
    expect(all).toContain("210,00 €"); // cuota
    expect(all).toContain("1.210,00 €"); // base + cuota
    expect(all).toContain("Retención de IRPF (15 %)");
    expect(all).toContain("-150,00 €");
    expect(all).toContain("Total a pagar");
    expect(all).toContain("1.060,00 €");
  });

  it("QR tributario: decodificable con un lector independiente y con la URL de cotejo exacta", () => {
    const { text, widthPt } = decodeDrawnQr(qrRects(pdf));
    expect(text).toBe(URL);
    expect(text).toBe("https://prewww2.aeat.es/wlpl/TIKE-CONT/ValidarQR?nif=89890001K&numserie=A-2026-0007&fecha=03-12-2026&importe=1210.00");
    // Entre 30 y 40 mm (art. 21.1): 35 mm.
    expect(widthPt / MM).toBeGreaterThanOrEqual(30);
    expect(widthPt / MM).toBeLessThanOrEqual(40);
    expect(Math.abs(widthPt / MM - QR_LAYOUT.sizeMm)).toBeLessThan(0.1);
  });

  it("«QR tributario:» encima y la frase de VERI*FACTU justo debajo, centrados, con letra no menor que la de los datos", () => {
    const rects = qrRects(pdf);
    const top = Math.max(...rects.map((r) => r[1] + r[3]));
    const bottom = Math.min(...rects.map((r) => r[1]));
    const label = t.find((x) => x.s === "QR tributario:")!;
    const legend = t.find((x) => x.s.startsWith("Factura verificable en la sede"))!;
    expect(label.y).toBeGreaterThan(top);
    expect(legend.y).toBeLessThan(bottom);
    expect(legend.s).toBe("Factura verificable en la sede electrónica de la AEAT");
    // Zona en blanco de al menos 2 mm (se usan 6 mm) entre el texto y el código.
    expect((label.y - top) / MM).toBeGreaterThanOrEqual(2);
    expect((bottom - (legend.y + legend.size)) / MM).toBeGreaterThanOrEqual(2);
    // Arriba de la página y centrado.
    expect(A4.height - top).toBeLessThan(100);
    const center = (Math.min(...rects.map((r) => r[0])) + Math.max(...rects.map((r) => r[0] + r[2]))) / 2;
    expect(Math.abs(center - A4.width / 2)).toBeLessThan(0.5);
    const maxData = Math.max(...t.filter((x) => x !== label && x !== legend && !x.s.startsWith("QR del entorno")).map((x) => x.size));
    expect(label.size).toBeGreaterThanOrEqual(maxData);
    expect(legend.size).toBeGreaterThanOrEqual(maxData);
  });

  it("en preproducción lo avisa; en producción no", () => {
    expect(all).toContain("entorno de pruebas de la AEAT");
    const prodUrl = qrUrlFromParams({ nif: "89890001K", numserie: "A-2026-0007", fecha: "03-12-2026", importe: "1210.00" }, "production");
    const prod = texts(buildInvoicePdf({ ...base, environment: "production", qrUrl: prodUrl }))
      .map((x) => x.s)
      .join("\n");
    expect(prod).not.toContain("entorno de pruebas");
    expect(decodeDrawnQr(qrRects(buildInvoicePdf({ ...base, environment: "production", qrUrl: prodUrl }))).text).toBe(prodUrl);
  });

  it("sin retención no hay «Total a pagar»; anulada lo dice; exenta lleva la mención legal", () => {
    const sin = texts(buildInvoicePdf({ ...base, withholdingRate: 0, withholdingCents: 0, totalDueCents: 121_000 })).map((x) => x.s);
    expect(sin).not.toContain("Total a pagar");
    const anulada = texts(buildInvoicePdf({ ...base, voided: true })).map((x) => x.s);
    expect(anulada).toContain("FACTURA ANULADA");
    const exenta = texts(buildInvoicePdf({ ...base, vatRate: 0, vatCents: 0, importeTotalCents: 100_000, vatMention: vatMentionFromXml("<sum1:OperacionExenta>E1</sum1:OperacionExenta>") }))
      .map((x) => x.s)
      .join(" ");
    expect(exenta).toContain("artículo 20 de la Ley 37/1992");
  });

  it("sin fecha de operación distinta no la imprime", () => {
    const s = texts(buildInvoicePdf({ ...base, operationDate: base.issueDate })).map((x) => x.s).join(" ");
    expect(s).not.toContain("Fecha de la operación");
  });

  it("nada se sale del margen: una descripción con muchos saltos de línea o muy larga pasa a otra página", () => {
    const largo = buildInvoicePdf({ ...base, description: Array.from({ length: 120 }, (_, i) => `Línea ${i + 1}`).join(String.fromCharCode(10)), recipient: { ...base.recipient, name: "X ".repeat(300) } });
    const s = latin1(largo);
    expect(Number(/\/Count (\d+)/.exec(s)![1])).toBeGreaterThan(1);
    const tt = texts(largo);
    expect(Math.min(...tt.map((x) => x.y))).toBeGreaterThanOrEqual(36);
    expect(Math.max(...tt.map((x) => x.y))).toBeLessThanOrEqual(A4.height - 30);
    expect(tt.map((x) => x.s)).toContain("Línea 120");
    expect(tt.filter((x) => x.s === "QR tributario:")).toHaveLength(1); // el QR, una sola vez y en la primera página
    expect(tt.some((x) => /^Página 2 de \d+$/.test(x.s))).toBe(true);
    // Lo normal (lo que admite el formulario) cabe en una página.
    expect(latin1(pdf)).toContain("/Count 1");
  });

  it("mención de IVA desde el XML del registro", () => {
    expect(vatMentionFromXml("<sum1:CalificacionOperacion>S1</sum1:CalificacionOperacion>")).toBeNull();
    expect(vatMentionFromXml("<sum1:CalificacionOperacion>N1</sum1:CalificacionOperacion>")).toContain("no sujeta");
    expect(vatMentionFromXml(null)).toBeNull();
  });
});

describe("escritor de PDF y QR", () => {
  it("Windows-1252: castellano y euro; lo demás, «?»", () => {
    expect(toWinAnsi("ñÑáéíóúü€¿¡ºª")).toEqual([0xf1, 0xd1, 0xe1, 0xe9, 0xed, 0xf3, 0xfa, 0xfc, 0x80, 0xbf, 0xa1, 0xba, 0xaa]);
    expect(toWinAnsi("a b")).toEqual([0x61, 0x20, 0x62]);
    expect(toWinAnsi("漢")).toEqual([0x3f]);
  });
  it("anchos exactos de cifras y parte el texto sin pasarse", () => {
    expect(textWidth("1.234,56 €", 10)).toBeCloseTo((556 * 6 + 278 * 3 + 556) / 100, 5);
    const lines = wrapText("palabra ".repeat(60) + "x".repeat(200), 10, 200);
    for (const l of lines) expect(textWidth(l, 10)).toBeLessThanOrEqual(200);
    expect(lines.join("").replace(/\s/g, "")).toBe("palabra".repeat(60) + "x".repeat(200));
  });
  it("importes en formato español", () => {
    expect(formatEuros(123_456_789)).toBe("1.234.567,89 €");
    expect(formatEuros(-500)).toBe("-5,00 €");
    expect(formatEuros(0)).toBe("0,00 €");
  });
  it("matriz QR con nivel M; rechaza texto fuera de ASCII imprimible", () => {
    const m = qrMatrix(URL);
    expect(m.size).toBeGreaterThanOrEqual(21);
    expect((m.size - 17) % 4).toBe(0);
    // Información de formato (ISO/IEC 18004, 7.9): 15 bits en la columna 8, enmascarados con 101010000010010; los dos bits altos
    // son el nivel de corrección (L=01, M=00, Q=11, H=10).
    const n = m.size;
    let bits = 0;
    for (let i = 0; i < 15; i++) {
      const row = i < 6 ? i : i < 8 ? i + 1 : n - 15 + i;
      if (m.dark[row][8]) bits |= 1 << i;
    }
    expect(((bits ^ 0b101010000010010) >> 13) & 0b11).toBe(0b00);
    expect(() => qrMatrix("https://x/ñ")).toThrow();
  });
});
