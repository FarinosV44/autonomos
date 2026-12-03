import type { InvoicePdfData } from "@/lib/invoice-pdf";
import { qrUrlFromParams } from "@/lib/verifactu/qr";
import type { RemissionView, VerifactuInvoiceView } from "@/server/verifactu/invoice-view";

/** Datos de ejemplo de la vista previa de una factura registrada (NIF de prueba con control válido; ninguna persona real). */
export const SAMPLE_ID = "00000000-0000-4000-8000-000000000042";

const REMISSION: Record<string, RemissionView> = {
  pendiente: { status: "pending", error: null, csv: null, updatedAt: null },
  aceptada: { status: "accepted", error: null, csv: "A-7XK2QH9M3PZ4WD", updatedAt: "2026-12-03T10:05:00Z" },
  errores: { status: "accepted_with_errors", error: "1100: Valor o tipo incorrecto del campo DescripcionOperacion (texto de ejemplo de la AEAT bastante largo para comprobar el ajuste de línea en móvil).", csv: "A-7XK2QH9M3PZ4WD", updatedAt: "2026-12-03T10:05:00Z" },
  rechazada: { status: "rejected", error: "4102: El XML no cumple el esquema. Falta informar campo obligatorio.", csv: null, updatedAt: "2026-12-03T10:05:00Z" },
};

export function sampleView(estado: string | undefined): VerifactuInvoiceView {
  const base: VerifactuInvoiceView = {
    numSerie: "A-2026-0007",
    fechaExpedicion: "2026-12-03",
    hash: "3C464DAF61ACB827C65FDA19F352A4E3BDC2C640E9E9FC4CC058073F38F12F60",
    chainSeq: 7,
    alta: REMISSION[estado ?? ""] ?? REMISSION.pendiente,
    anulacion: null,
  };
  if (estado === "anulada") return { ...base, alta: REMISSION.aceptada, anulacion: REMISSION.pendiente };
  return base;
}

export function samplePdfData(now: Date): InvoicePdfData {
  return {
    numSerie: "A-2026-0007",
    issueDate: "2026-12-03",
    operationDate: "2026-11-30",
    issuer: { name: "Autónoma de Ejemplo", nif: "89890001K", address: "Calle de Ejemplo 1, 46001 Valencia" },
    recipient: { name: "Cliente de Ejemplo, S.L.", nif: "B12345674", address: "Avenida de Prueba 2, 46021 Valencia" },
    description: "Servicios de diseño y maquetación de la web (noviembre de 2026).",
    quantity: 2,
    unitPriceCents: 50_000,
    baseCents: 100_000,
    vatRate: 21,
    vatCents: 21_000,
    withholdingRate: 15,
    withholdingCents: 15_000,
    importeTotalCents: 121_000,
    totalDueCents: 106_000,
    qrUrl: qrUrlFromParams({ nif: "89890001K", numserie: "A-2026-0007", fecha: "03-12-2026", importe: "1210.00" }, "preproduction"),
    environment: "preproduction",
    voided: false,
    createdAt: now,
  };
}
