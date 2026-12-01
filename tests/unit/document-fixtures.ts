import { normalizeExtraction, type Extraction, type WireExtraction } from "@/lib/documents/extraction";

/** Documento leído (formato del cable) con valores por defecto de una factura ordinaria correcta. */
type F = { value: string; confidence: "high" | "medium" | "low" };
const f = (value: string, confidence: F["confidence"] = "high"): F => ({ value, confidence });

export interface WireOverrides extends Partial<Omit<WireExtraction, "lines" | "vat_breakdown">> {
  lines?: WireExtraction["lines"];
  vat_breakdown?: WireExtraction["vat_breakdown"];
}

export function wire(o: WireOverrides = {}): WireExtraction {
  return {
    document_type: "factura",
    document_type_confidence: "high",
    number: f("F-2026/0001"),
    issue_date: f("2026-11-15"),
    operation_date: f(""),
    due_date: f(""),
    issuer_name: f("Papelería Ejemplo SL"),
    issuer_tax_id: f("B12345674"),
    issuer_address: f("Calle Mayor 1, Valencia"),
    recipient_name: f("Ana Autónoma"),
    recipient_tax_id: f("12345678Z"),
    recipient_address: f(""),
    currency: f("EUR"),
    withholding_rate: f(""),
    withholding_amount: f(""),
    total: f("121.00"),
    payment_method: f("tarjeta"),
    exemption_note: f(""),
    lines: [{ description: "Folios", quantity: "1", unit_price: "100.00", discount: "", base: "100.00", vat_rate: "21" }],
    vat_breakdown: [{ rate: "21", base: "100.00", vat: "21.00", surcharge_rate: "", surcharge: "" }],
    vat_breakdown_confidence: "high",
    reverse_charge: "no",
    category: "material_oficina",
    category_confidence: "high",
    legibility: "buena",
    ...o,
  };
}

export const field = f;
export const extraction = (o: WireOverrides = {}): Extraction => normalizeExtraction(wire(o));
export const ctx = { today: "2026-12-01", userTaxId: "12345678Z" };
