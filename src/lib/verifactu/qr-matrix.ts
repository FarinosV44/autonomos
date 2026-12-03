/**
 * Matriz del código QR tributario (módulos oscuros y claros) para dibujarlo en el PDF de la factura.
 *
 * Orden HAC/1177/2024, art. 21.1, y AEAT, «Detalle de las especificaciones técnicas del código QR de la factura y de la URL del
 * servicio de cotejo», v0.5.0 (10/12/2025), apartado 3: norma ISO/IEC 18004:2015 y nivel M (medio) de corrección de errores.
 * La codificación la hace `qrcode-generator` (MIT, sin dependencias; ver docs/VERIFACTU.md): no se reimplementa aquí. La URL solo
 * lleva ASCII 32-126 (qrUrlFromParams lo exige), así que el modo byte la codifica tal cual.
 */
import qrcode from "qrcode-generator";
import { QR_PRESENTATION } from "./qr";

export interface QrMatrix {
  /** Módulos por lado (sin zona de silencio). */
  size: number;
  /** dark[fila][columna] */
  dark: boolean[][];
}

export function qrMatrix(text: string): QrMatrix {
  if (!/^[\x20-\x7E]+$/.test(text)) throw new Error("qr: solo ASCII imprimible");
  const qr = qrcode(0, QR_PRESENTATION.errorCorrection);
  qr.addData(text, "Byte");
  qr.make();
  const size = qr.getModuleCount();
  const dark: boolean[][] = [];
  for (let r = 0; r < size; r++) {
    const row: boolean[] = [];
    for (let c = 0; c < size; c++) row.push(qr.isDark(r, c));
    dark.push(row);
  }
  return { size, dark };
}
