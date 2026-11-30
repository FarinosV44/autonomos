import { buildLedger } from "@cuadra/tax-engine";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LedgerRows, QuarterTotals } from "@/components/app/LedgerTables";
import type { LedgerInvoice } from "@/lib/ledger-csv";

const invoice: LedgerInvoice = {
  id: "a1", direction: "received", series: null, number: "F-1", issue_date: "2026-05-04", counterparty_name: "<img src=x onerror=alert(1)>",
  counterparty_tax_id: "A58818501", concept: null, base_cents: 10_000, vat_rate: 21, vat_cents: 2_100, withholding_rate: 0, withholding_cents: 0,
  total_cents: 12_100, category: null, deductibility: "partial", deductible_share: 50, is_rectifying: false,
};
const ledger = buildLedger({
  year: 2026,
  entries: [{ id: "a1", direction: "received", date: "2026-05-04", baseCents: 10_000, vatCents: 2_100, withholdingCents: 0, totalCents: 12_100, deductiblePercent: 50 }],
});

describe("tablas de los libros (accesibilidad y escape)", () => {
  const html = renderToStaticMarkup(
    createElement("div", null, createElement(QuarterTotals, { kind: "gastos", book: ledger.received, year: 2026, selected: null }), createElement(LedgerRows, { kind: "gastos", book: ledger.received, invoices: [invoice], caption: "Asientos" })),
  );
  it("región desplazable enfocable, caption y cabeceras con scope", () => {
    expect(html).toContain('role="region"');
    expect(html).toContain('tabindex="0"');
    expect(html).toContain("<caption");
    expect(html).toContain('scope="col"');
    expect(html).toContain('scope="row"');
  });
  it("el número de factura es la cabecera de su fila", () => {
    expect(html).toMatch(/<th scope="row"[^>]*>F-1<\/th>/);
  });
  it("importes en formato español y gasto deducible al 50 %", () => {
    expect(html).toContain("100,00");
    expect(html).toContain("121,00");
    expect(html).toContain("10,50"); // cuota deducible
  });
  it("escapa el texto del cliente", () => {
    expect(html).not.toContain("<img src=x");
    expect(html).toContain("&lt;img");
  });
});
