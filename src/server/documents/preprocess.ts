import "server-only";
import type SharpType from "sharp";
import { blankPdfInfo } from "@/lib/documents/file-type";
import { BLUR_THRESHOLD, IMAGE_LONG_EDGE } from "./config";
import type { PreparedMedia } from "./prompt";

/**
 * Preprocesado de imágenes en servidor con sharp (ya presente como dependencia de Next): orientación según EXIF,
 * reducción a como mucho 1568 px de lado largo (menos tokens de imagen), normalización de contraste y detección de
 * foto borrosa (varianza del laplaciano). Corrección de perspectiva y recorte de bordes: no se hacen (ver
 * docs/DOCUMENT-AI.md, «Siguientes pasos»). Los PDF se envían tal cual (el API los lee de forma nativa).
 *
 * sharp se carga en tiempo de ejecución: si faltara, el documento queda en error «preprocess_failed» y el resto de la
 * aplicación funciona.
 */
type Sharp = typeof SharpType;
let sharpPromise: Promise<Sharp | null> | null = null;

export function loadSharp(): Promise<Sharp | null> {
  sharpPromise ??= import(/* webpackIgnore: true */ /* turbopackIgnore: true */ "sharp").then(
    (m: { default?: Sharp }) => m.default ?? (m as unknown as Sharp),
    () => null,
  );
  return sharpPromise;
}

/** ¿Puede esta instalación de sharp abrir HEIC (fotos del iPhone)? Los binarios precompilados solo leen AVIF. */
export async function heicSupported(): Promise<boolean> {
  const sharp = await loadSharp();
  const suffixes = sharp?.format.heif?.input?.fileSuffix ?? [];
  return suffixes.map((s) => s.toLowerCase()).includes(".heic");
}

export const HEIC_UNSUPPORTED =
  "Tu foto está en formato HEIC (el habitual del iPhone) y no podemos abrirlo. Hazla de nuevo con «Escanear con la cámara» (se envía en JPEG) o, en el iPhone, ve a Ajustes > Cámara > Formatos y elige «Más compatible».";

export interface Quality {
  width: number | null;
  height: number | null;
  /** Varianza del laplaciano (más alta = más nítida); null en PDF. */
  blurScore: number | null;
  blurry: boolean;
}

export interface Prepared {
  media: PreparedMedia;
  quality: Quality;
}

/** Varianza del laplaciano de una imagen en escala de grises (kernel 3x3 de 4 vecinos). */
export async function laplacianVariance(sharp: Sharp, image: Buffer): Promise<number> {
  const { data, info } = await sharp(image)
    .greyscale()
    .resize({ width: 1000, height: 1000, fit: "inside", withoutEnlargement: true })
    .raw()
    .toBuffer({ resolveWithObject: true });
  const w = info.width;
  const h = info.height;
  const ch = info.channels;
  if (w < 3 || h < 3) return 0;
  let sum = 0;
  let sumSq = 0;
  let count = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const at = (xx: number, yy: number) => data[(yy * w + xx) * ch];
      const v = at(x - 1, y) + at(x + 1, y) + at(x, y - 1) + at(x, y + 1) - 4 * at(x, y);
      sum += v;
      sumSq += v * v;
      count += 1;
    }
  }
  const mean = sum / count;
  return sumSq / count - mean * mean;
}

export class PreprocessError extends Error {
  constructor(readonly code: "preprocess_failed" | "heic_unsupported") {
    super(code);
    this.name = "PreprocessError";
  }
}

/** Prepara el original para el modelo. Lanza PreprocessError si no se puede abrir. */
export async function prepareForModel(original: Buffer, mime: string): Promise<Prepared> {
  // PDF tal cual, sin los metadatos de autor y programa (datos mínimos). Las imágenes salen de sharp sin EXIF.
  if (mime === "application/pdf") return { media: { kind: "pdf", base64: blankPdfInfo(original).toString("base64") }, quality: { width: null, height: null, blurScore: null, blurry: false } };
  const sharp = await loadSharp();
  if (!sharp) throw new PreprocessError("preprocess_failed");
  if (mime === "image/heic" && !(await heicSupported())) throw new PreprocessError("heic_unsupported");
  try {
    const { data, info } = await sharp(original, { limitInputPixels: 60_000_000, failOn: "error" })
      .rotate()
      .resize({ width: IMAGE_LONG_EDGE, height: IMAGE_LONG_EDGE, fit: "inside", withoutEnlargement: true })
      .normalise()
      .jpeg({ quality: 85 })
      .toBuffer({ resolveWithObject: true });
    const score = await laplacianVariance(sharp, data);
    return {
      media: { kind: "image", base64: data.toString("base64") },
      quality: { width: info.width, height: info.height, blurScore: Math.round(score * 10) / 10, blurry: score < BLUR_THRESHOLD },
    };
  } catch {
    throw new PreprocessError("preprocess_failed");
  }
}
