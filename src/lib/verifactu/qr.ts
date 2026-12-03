/**
 * URL del código QR de cotejo. AEAT, «Detalle de las especificaciones técnicas del código QR de la factura y de la URL del servicio
 * de cotejo», v0.5.0 (10/12/2025), apartados 4 a 8:
 *  - solo cuatro parámetros y en este orden de los ejemplos: nif, numserie, fecha (dd-mm-aaaa) e importe (punto decimal);
 *  - valores con «URL encoding» en UTF-8 (un «&» de la serie va como %26); solo ASCII 32-126;
 *  - el parámetro `formato=json` NUNCA va en la URL del QR (apartado 7.2), así que aquí no existe;
 *  - QR según ISO/IEC 18004:2015, nivel de corrección M, entre 30x30 y 40x40 mm, precedido de «QR tributario:» y, en VERI*FACTU,
 *    seguido de «Factura verificable en la sede electrónica de la AEAT» o «VERI*FACTU» (Orden HAC/1177/2024, arts. 20 y 21).
 * La imagen del QR no se genera aquí (fase 2, en el PDF).
 */
import type { RegistroAlta } from "./record";
import { VerifactuError } from "./format";

export type AeatEnvironment = "production" | "preproduction";

export const QR_BASE_URL: Record<AeatEnvironment, string> = {
  production: "https://www2.agenciatributaria.gob.es/wlpl/TIKE-CONT/",
  preproduction: "https://prewww2.aeat.es/wlpl/TIKE-CONT/",
};

/** Requisitos de presentación del QR (para la fase del PDF). */
export const QR_PRESENTATION = {
  errorCorrection: "M",
  minSizeMm: 30,
  maxSizeMm: 40,
  minQuietZoneMm: 2,
  label: "QR tributario:",
  verifactuLegend: "VERI*FACTU",
  verifactuLegendLong: "Factura verificable en la sede electrónica de la AEAT",
} as const;

/**
 * Codificación de un valor de la consulta: `encodeURIComponent` (UTF-8, espacio como %20) más ! ' ( ) * también escapados, para
 * que ningún carácter reservado llegue literal. No verificado contra el ejemplo Java de la AEAT (está como imagen en el PDF).
 */
export function encodeQrParam(v: string): string {
  return encodeURIComponent(v).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

export interface QrParams {
  nif: string;
  numserie: string;
  /** dd-mm-aaaa */
  fecha: string;
  /** Importe total con punto decimal, p. ej. «241.40». */
  importe: string;
}

export function qrUrlFromParams(p: QrParams, env: AeatEnvironment, verifactu = true): string {
  if (!/^[0-9A-Z]{9}$/.test(p.nif)) throw new VerifactuError("invalid_nif", "nif");
  if (!p.numserie || p.numserie.length > 60 || !/^[\x20-\x7E]+$/.test(p.numserie)) throw new VerifactuError("invalid_num_serie", "numserie");
  if (!/^\d{2}-\d{2}-\d{4}$/.test(p.fecha)) throw new VerifactuError("invalid_date", "fecha");
  if (!/^-?\d{1,12}(\.\d{1,2})?$/.test(p.importe)) throw new VerifactuError("invalid_amount", "importe");
  const path = verifactu ? "ValidarQR" : "ValidarQRNoVerifactu";
  const q = [`nif=${encodeQrParam(p.nif)}`, `numserie=${encodeQrParam(p.numserie)}`, `fecha=${encodeQrParam(p.fecha)}`, `importe=${encodeQrParam(p.importe)}`];
  return `${QR_BASE_URL[env]}${path}?${q.join("&")}`;
}

/** URL del QR de la factura de un registro de alta de un sistema VERI*FACTU. */
export function qrUrl(r: RegistroAlta, env: AeatEnvironment): string {
  return qrUrlFromParams(
    { nif: r.IDFactura.IDEmisorFactura, numserie: r.IDFactura.NumSerieFactura, fecha: r.IDFactura.FechaExpedicionFactura, importe: r.ImporteTotal },
    env,
    true,
  );
}
