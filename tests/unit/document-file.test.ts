/**
 * Subida de documentos: tipo real por los primeros bytes, límites de tamaño, HEIC sin soporte con mensaje claro, PDF
 * cifrado o con contenido activo rechazado, páginas contadas también dentro de flujos comprimidos y tope de 10.
 */
import { deflateSync } from "node:zlib";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { detectFileKind, inspectPdf } from "@/lib/documents/file-type";
import { heicSupported, HEIC_UNSUPPORTED, prepareForModel, PreprocessError } from "@/server/documents/preprocess";
import { checkFile, safeFileName } from "@/server/documents/upload";

const EOF_MARK = "%" + "%EOF";
const bytes = (s: string) => new Uint8Array(Buffer.from(s, "latin1"));
const pdf = (body: string) => bytes("%PDF-1.4\n" + body + "\n" + EOF_MARK + "\n");
const pagesTree = (n: number) =>
  "1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Count " + n + " >> endobj\n" + Array.from({ length: n }, (_, i) => i + 3 + " 0 obj << /Type /Page /Parent 2 0 R >> endobj").join("\n") + "\ntrailer << /Root 1 0 R >>";

function compressedPdf(pages: number, withCount = true): Uint8Array {
  const objs = (withCount ? "<< /Type /Pages /Count " + pages + " >> " : "") + Array.from({ length: pages }, () => "<< /Type /Page >>").join(" ");
  const z = deflateSync(Buffer.from(objs, "latin1"));
  return new Uint8Array(
    Buffer.concat([
      Buffer.from("%PDF-1.7\n5 0 obj << /Type /ObjStm /Filter /FlateDecode /Length " + z.length + " >>\nstream\n", "latin1"),
      z,
      Buffer.from("\nendstream\nendobj\ntrailer << /Root 1 0 R >>\n" + EOF_MARK + "\n", "latin1"),
    ]),
  );
}
const heic = () => {
  const b = new Uint8Array(64);
  b.set([0, 0, 0, 0x18]);
  b.set(Buffer.from("ftypheic", "latin1"), 4);
  return b;
};
const yes = async () => true;
const no = async () => false;

describe("tipo real del archivo", () => {
  it("JPEG, PNG, WebP, HEIC y PDF por sus primeros bytes; el resto no se admite", async () => {
    const png = new Uint8Array(await sharp({ create: { width: 4, height: 4, channels: 3, background: "#fff" } }).png().toBuffer());
    const jpg = new Uint8Array(await sharp({ create: { width: 4, height: 4, channels: 3, background: "#fff" } }).jpeg().toBuffer());
    const webp = new Uint8Array(await sharp({ create: { width: 4, height: 4, channels: 3, background: "#fff" } }).webp().toBuffer());
    expect([detectFileKind(png), detectFileKind(jpg), detectFileKind(webp), detectFileKind(heic()), detectFileKind(pdf(pagesTree(1)))]).toEqual(["png", "jpeg", "webp", "heic", "pdf"]);
    expect(detectFileKind(bytes("<html><script>alert(1)</script></html>"))).toBeNull();
    expect(detectFileKind(bytes("GIF89a................"))).toBeNull();
    // Un HTML con nombre .pdf sigue siendo HTML.
    expect(detectFileKind(bytes("  <!doctype html> %PDF-1.4 ..."))).toBeNull();
  });

  it("límites de tamaño", async () => {
    expect(await checkFile(new Uint8Array(0), yes)).toEqual({ ok: false, error: "El archivo está vacío." });
    const big = new Uint8Array(15 * 1024 * 1024 + 1);
    big.set([0xff, 0xd8, 0xff]);
    expect((await checkFile(big, yes)).ok).toBe(false);
  });

  it("HEIC: si esta instalación no lo abre, se rechaza con un mensaje que explica qué hacer", async () => {
    expect(await checkFile(heic(), no)).toEqual({ ok: false, error: HEIC_UNSUPPORTED });
    expect(HEIC_UNSUPPORTED).toMatch(/Más compatible/);
    expect((await checkFile(heic(), yes)).ok).toBe(true);
    // El sharp precompilado (libheif sin HEVC) solo lee AVIF: comprobación real de la instalación.
    const supported = await heicSupported();
    if (!supported) await expect(prepareForModel(Buffer.from(heic()), "image/heic")).rejects.toEqual(new PreprocessError("heic_unsupported"));
    expect(typeof supported).toBe("boolean");
  });

  it("nombre para mostrar sin ruta ni caracteres de control", () => {
    const bs = String.fromCharCode(92);
    expect(safeFileName("C:" + bs + "fakepath" + bs + "ticket\u0007 <b>.jpg")).toBe("ticket b.jpg");
    expect(safeFileName("../../etc/passwd")).toBe("passwd");
    expect(safeFileName("")).toBe("documento");
  });
});

describe("PDF", () => {
  it("cuenta páginas en texto plano y en flujos comprimidos", () => {
    expect(inspectPdf(pdf(pagesTree(2)))).toEqual({ pages: 2, encrypted: false, active: false });
    expect(inspectPdf(compressedPdf(12)).pages).toBe(12);
    expect(inspectPdf(compressedPdf(3, false)).pages).toBe(3);
  });

  it("varias páginas se admiten; más de 10 no (multipágina con tope)", async () => {
    expect(await checkFile(pdf(pagesTree(3)), yes)).toEqual({ ok: true, kind: "pdf", pages: 3 });
    expect(await checkFile(compressedPdf(10), yes)).toEqual({ ok: true, kind: "pdf", pages: 10 });
    const r = await checkFile(compressedPdf(12), yes);
    expect(r).toEqual({ ok: false, error: expect.stringContaining("12 páginas") });
  });

  it("cifrado, con JavaScript o ilegible: rechazado", async () => {
    expect(await checkFile(pdf(pagesTree(1) + "\ntrailer << /Root 1 0 R /Encrypt 9 0 R >>"), yes)).toEqual({ ok: false, error: expect.stringContaining("contraseña") });
    expect(await checkFile(pdf(pagesTree(1) + "\n9 0 obj << /S /JavaScript /JS (app.alert(1)) >> endobj"), yes)).toEqual({ ok: false, error: expect.stringContaining("elementos activos") });
    expect(await checkFile(pdf("basura sin objetos"), yes)).toEqual({ ok: false, error: expect.stringContaining("páginas del PDF") });
  });
});
