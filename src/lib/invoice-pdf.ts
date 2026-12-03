/**
 * PDF de una factura emitida y registrada en VERI*FACTU. Función pura: recibe los datos ya leídos y la URL del QR, y devuelve los
 * bytes del PDF (src/lib/pdf/mini-pdf.ts). No calcula impuestos: base, cuota, retención y totales vienen de la fila de `invoices`
 * (src/lib/invoice-row.ts) y del registro de alta.
 *
 * Contenido mínimo de una factura completa (Real Decreto 1619/2012, art. 6.1): número y serie (a), fecha de expedición (c), nombre
 * o razón social de emisor y destinatario (d), sus NIF (d), domicilio de ambos si se conoce (e; hoy la aplicación no lo guarda:
 * ver docs/VERIFACTU.md), descripción de las operaciones (f), tipo impositivo (g), cuota (h), base imponible (f) y la mención de
 * exención o no sujeción cuando la operación no lleva IVA (j). La retención y el total a pagar se añaden porque el cliente los
 * necesita, aunque el art. 6 no los exige.
 *
 * Código QR (Orden HAC/1177/2024, arts. 20 y 21; AEAT, «Detalle de las especificaciones técnicas del código QR de la factura»,
 * v0.5.0, 10/12/2025, apartado 3): al principio de la factura, arriba y centrado en formato vertical, una sola vez en la primera
 * página; entre 30x30 y 40x40 mm (aquí 35 mm); al menos 2 mm en blanco alrededor (aquí 6 mm, la recomendación); precedido
 * ENCIMA por «QR tributario:» y, en un sistema VERI*FACTU, con la frase «Factura verificable en la sede electrónica de la AEAT»
 * justo DEBAJO, ambos centrados y con letra igual o mayor que la del resto de datos de la factura.
 */
import { A4, MM, PdfPage, renderPdf, textWidth, wrapText } from "@/lib/pdf/mini-pdf";
import { QR_PRESENTATION, type AeatEnvironment } from "@/lib/verifactu/qr";
import { qrMatrix } from "@/lib/verifactu/qr-matrix";

export interface InvoicePdfParty {
  name: string;
  nif: string;
  /** Domicilio, si se conoce (RD 1619/2012, art. 6.1.e). */
  address?: string | null;
}

export interface InvoicePdfData {
  /** Serie y número tal como se registraron (NumSerieFactura). */
  numSerie: string;
  /** aaaa-mm-dd */
  issueDate: string;
  issuer: InvoicePdfParty;
  recipient: InvoicePdfParty;
  description: string;
  baseCents: number;
  vatRate: number;
  vatCents: number;
  withholdingRate: number;
  withholdingCents: number;
  /** Base + cuota (ImporteTotal del registro y del QR; la retención no resta). */
  importeTotalCents: number;
  /** Lo que paga el cliente: base + cuota − retención (invoices.total_cents). */
  totalDueCents: number;
  /** Mención legal si la operación no lleva IVA (exención o no sujeción). */
  vatMention?: string | null;
  /** URL del QR (qrUrlFromParams). */
  qrUrl: string;
  environment: AeatEnvironment;
  voided: boolean;
  /** Instante que se graba como fecha de creación del PDF (determinista en pruebas). */
  createdAt: Date;
}

/** Medidas del QR en el PDF (exportadas para las pruebas). */
export const QR_LAYOUT = { sizeMm: 35, quietZoneMm: 6, labelSize: 11, legendSize: 11, dataSize: 10 } as const;

const MARGIN = 56;
const RIGHT = A4.width - MARGIN;
const CONTENT_W = RIGHT - MARGIN;

/** «1.234,56 €» sin depender de Intl (espacios y signos previsibles en el PDF). */
export function formatEuros(cents: number): string {
  const neg = cents < 0;
  const abs = Math.abs(Math.round(cents));
  const euros = Math.floor(abs / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${neg ? "-" : ""}${euros},${String(abs % 100).padStart(2, "0")} €`;
}

export const formatRate = (rate: number) => `${String(Number(rate)).replace(".", ",")} %`;
const esDate = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

/** Mención de la operación a partir del desglose del registro de alta (XML guardado). null si lleva IVA. */
export function vatMentionFromXml(xml: string | null | undefined): string | null {
  if (!xml) return null;
  const exenta = /OperacionExenta>(E[1-6])</.exec(xml)?.[1];
  if (exenta === "E1") return "Operación exenta de IVA (artículo 20 de la Ley 37/1992, del IVA).";
  if (exenta) return `Operación exenta de IVA (causa ${exenta} de la AEAT; Ley 37/1992, del IVA).`;
  const calif = /CalificacionOperacion>(N1|N2)</.exec(xml)?.[1];
  if (calif === "N1") return "Operación no sujeta al IVA (artículos 7 y 14 de la Ley 37/1992, del IVA).";
  if (calif === "N2") return "Operación no sujeta al IVA por las reglas de localización (Ley 37/1992, del IVA).";
  return null;
}

export function buildInvoicePdf(d: InvoicePdfData): Uint8Array {
  const p = new PdfPage();
  const cx = A4.width / 2;
  const size = QR_LAYOUT.sizeMm * MM;
  const quiet = QR_LAYOUT.quietZoneMm * MM;
  const ds = QR_LAYOUT.dataSize;

  // 1. QR tributario arriba y centrado.
  const labelBaseline = 44;
  p.text(QR_PRESENTATION.label, cx, labelBaseline, QR_LAYOUT.labelSize, { font: "bold", align: "center" });
  const qrTop = labelBaseline + 3 + quiet;
  const m = qrMatrix(d.qrUrl);
  const mod = size / m.size;
  const qrLeft = cx - size / 2;
  // Módulos oscuros por tramos horizontales (menos operaciones que un rectángulo por módulo).
  const runs: [number, number, number, number][] = [];
  for (let r = 0; r < m.size; r++) {
    let c = 0;
    while (c < m.size) {
      if (!m.dark[r][c]) {
        c++;
        continue;
      }
      const start = c;
      while (c < m.size && m.dark[r][c]) c++;
      // Un pelo de solape vertical evita líneas blancas entre filas en algunos visores.
      runs.push([qrLeft + start * mod, qrTop + r * mod, (c - start) * mod, mod + 0.02]);
    }
  }
  p.rects(runs);
  let y = qrTop + size + quiet + 8;
  for (const line of wrapText(QR_PRESENTATION.verifactuLegendLong, QR_LAYOUT.legendSize, CONTENT_W, "bold")) {
    p.text(line, cx, y, QR_LAYOUT.legendSize, { font: "bold", align: "center" });
    y += QR_LAYOUT.legendSize + 3;
  }
  if (d.environment === "preproduction") {
    p.text("QR del entorno de pruebas de la AEAT (preproducción): no sirve para cotejar una factura real.", cx, y + 2, 8, { align: "center", gray: 0.35 });
    y += 12;
  }

  // 2. Cabecera: número, fecha y estado.
  y += 12;
  p.hline(MARGIN, RIGHT, y);
  y += 22;
  p.text(d.voided ? "FACTURA ANULADA" : "FACTURA", MARGIN, y, 11, { font: "bold" });
  if (d.voided) p.text("Esta factura tiene un registro de anulación: no es válida.", RIGHT, y, 9, { align: "right", gray: 0.3 });
  y += 18;
  p.text("Número:", MARGIN, y, ds, { font: "bold" });
  p.text(d.numSerie, MARGIN + textWidth("Número: ", ds, "bold"), y, ds);
  const fecha = esDate(d.issueDate);
  p.text(fecha, RIGHT, y, ds, { align: "right" });
  p.text("Fecha de expedición: ", RIGHT - textWidth(fecha, ds), y, ds, { font: "bold", align: "right" });

  // 3. Emisor y destinatario en dos columnas.
  y += 28;
  const colW = (CONTENT_W - 24) / 2;
  const col = (title: string, party: InvoicePdfParty, x: number): number => {
    let yy = y;
    p.text(title, x, yy, ds, { font: "bold" });
    yy += ds + 5;
    for (const line of wrapText(party.name, ds, colW)) {
      p.text(line, x, yy, ds);
      yy += ds + 3;
    }
    p.text(`NIF: ${party.nif}`, x, yy, ds);
    yy += ds + 3;
    if (party.address?.trim()) {
      for (const line of wrapText(`Domicilio: ${party.address.trim()}`, ds, colW)) {
        p.text(line, x, yy, ds);
        yy += ds + 3;
      }
    }
    return yy;
  };
  y = Math.max(col("Emisor", d.issuer, MARGIN), col("Destinatario", d.recipient, MARGIN + colW + 24));

  // 4. Descripción de la operación.
  y += 14;
  p.text("Descripción de la operación", MARGIN, y, ds, { font: "bold" });
  y += ds + 5;
  for (const line of wrapText(d.description, ds, CONTENT_W)) {
    p.text(line, MARGIN, y, ds);
    y += ds + 3;
  }

  // 5. Desglose (base, tipo, cuota).
  y += 16;
  const c1 = MARGIN + CONTENT_W * 0.45;
  const c2 = MARGIN + CONTENT_W * 0.7;
  p.rect(MARGIN, y - 13, CONTENT_W, 19, 0.94);
  p.text("Base imponible", MARGIN + 6, y, ds, { font: "bold" });
  p.text("Tipo de IVA", c1, y, ds, { font: "bold", align: "right" });
  p.text("Cuota de IVA", c2, y, ds, { font: "bold", align: "right" });
  p.text("Base + cuota", RIGHT - 6, y, ds, { font: "bold", align: "right" });
  y += 20;
  p.text(formatEuros(d.baseCents), MARGIN + 6, y, ds);
  p.text(formatRate(d.vatRate), c1, y, ds, { align: "right" });
  p.text(formatEuros(d.vatCents), c2, y, ds, { align: "right" });
  p.text(formatEuros(d.importeTotalCents), RIGHT - 6, y, ds, { align: "right" });
  y += 8;
  p.hline(MARGIN, RIGHT, y);
  if (d.vatMention) {
    y += 16;
    for (const line of wrapText(d.vatMention, ds, CONTENT_W)) {
      p.text(line, MARGIN, y, ds);
      y += ds + 3;
    }
  }

  // 6. Totales.
  y += 20;
  const labelX = MARGIN + CONTENT_W * 0.45;
  const row = (label: string, value: string, bold = false) => {
    p.text(label, labelX, y, ds, { font: bold ? "bold" : "regular" });
    p.text(value, RIGHT - 6, y, ds, { font: bold ? "bold" : "regular", align: "right" });
    y += ds + 7;
  };
  row("Base imponible", formatEuros(d.baseCents));
  row(`IVA (${formatRate(d.vatRate)})`, formatEuros(d.vatCents));
  row("Importe total de la factura", formatEuros(d.importeTotalCents), true);
  if (d.withholdingCents !== 0) {
    row(`Retención de IRPF (${formatRate(d.withholdingRate)})`, `-${formatEuros(d.withholdingCents)}`);
    p.hline(labelX, RIGHT, y - ds - 2);
    y += 2;
    row("Total a pagar", formatEuros(d.totalDueCents), true);
  }

  return renderPdf(p, { title: `Factura ${d.numSerie}`, creationDate: d.createdAt });
}
