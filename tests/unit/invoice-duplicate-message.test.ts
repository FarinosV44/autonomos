import { describe, expect, it } from "vitest";
import { duplicateInvoiceMessage } from "@/lib/invoice-row";

describe("duplicateInvoiceMessage", () => {
  it("distingue el número ocupado por una factura registrada en VERI*FACTU del duplicado de siempre", () => {
    expect(duplicateInvoiceMessage({ code: "23505", message: 'duplicate key value violates unique constraint "invoices_dedupe_idx"' })).toBe(
      "Ya tienes registrada una factura con ese número, fecha y contraparte.",
    );
    expect(duplicateInvoiceMessage({ code: "23505", message: "number_taken_by_registered" })).toMatch(/VERI\*FACTU/);
    expect(duplicateInvoiceMessage({ code: "23514", message: "x" })).toBeNull();
  });
});
