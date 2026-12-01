/**
 * Preprocesado con sharp: orientación según EXIF, lado largo de 1568 px como mucho, salida JPEG y aviso de foto borrosa
 * (varianza del laplaciano): una imagen nítida «tipo texto» no se marca; la misma desenfocada, sí.
 */
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { BLUR_THRESHOLD, IMAGE_LONG_EDGE } from "@/server/documents/config";
import { prepareForModel, PreprocessError } from "@/server/documents/preprocess";

/** Imagen sintética parecida a un ticket: fondo blanco con renglones de «letras» negras finas. */
async function textLike(width: number, height: number): Promise<Buffer> {
  const rects: string[] = [];
  for (let y = 40; y < height - 40; y += 36) {
    for (let x = 40; x < width - 60; x += 22) {
      if ((x * 7 + y * 3) % 5 === 0) continue;
      rects.push("<rect x='" + x + "' y='" + y + "' width='" + (6 + ((x + y) % 9)) + "' height='18' fill='#111'/>");
    }
  }
  const svg = "<svg xmlns='http://www.w3.org/2000/svg' width='" + width + "' height='" + height + "'><rect width='100%' height='100%' fill='#fafafa'/>" + rects.join("") + "</svg>";
  return sharp(Buffer.from(svg)).jpeg({ quality: 92 }).toBuffer();
}

describe("prepareForModel", () => {
  it("reduce a como mucho 1568 px de lado largo y devuelve JPEG en base64", async () => {
    const p = await prepareForModel(await textLike(3000, 2000), "image/jpeg");
    expect(p.media.kind).toBe("image");
    expect(Math.max(p.quality.width ?? 0, p.quality.height ?? 0)).toBe(IMAGE_LONG_EDGE);
    const out = Buffer.from(p.media.base64, "base64");
    expect(out.subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff]));
  });

  it("una foto nítida no se marca como borrosa; desenfocada, sí", async () => {
    const sharpImg = await textLike(1600, 1200);
    const blurred = await sharp(sharpImg).blur(8).jpeg().toBuffer();
    const a = await prepareForModel(sharpImg, "image/jpeg");
    const b = await prepareForModel(blurred, "image/jpeg");
    expect(a.quality.blurry).toBe(false);
    expect(a.quality.blurScore!).toBeGreaterThan(BLUR_THRESHOLD);
    expect(b.quality.blurry).toBe(true);
    expect(b.quality.blurScore!).toBeLessThan(BLUR_THRESHOLD);
  });

  it("gira según la orientación EXIF (foto de móvil en vertical)", async () => {
    const rotated = await sharp(await textLike(400, 200)).withMetadata({ orientation: 6 }).jpeg().toBuffer();
    const p = await prepareForModel(rotated, "image/jpeg");
    expect([p.quality.width, p.quality.height]).toEqual([200, 400]);
  });

  it("no amplía imágenes pequeñas", async () => {
    const p = await prepareForModel(await textLike(600, 300), "image/jpeg");
    expect([p.quality.width, p.quality.height]).toEqual([600, 300]);
  });

  it("un PDF se envía tal cual; una imagen corrupta da error de preprocesado", async () => {
    const pdf = Buffer.from("%PDF-1.4 ...", "latin1");
    expect((await prepareForModel(pdf, "application/pdf")).media).toEqual({ kind: "pdf", base64: pdf.toString("base64") });
    await expect(prepareForModel(Buffer.from([0xff, 0xd8, 0xff, 0, 1, 2, 3]), "image/jpeg")).rejects.toBeInstanceOf(PreprocessError);
  });
});
