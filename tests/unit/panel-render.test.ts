import { calculateModelo130, calculateModelo303, explainResult } from "@cuadra/tax-engine";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MoneyVsTaxPanel } from "@/components/app/MoneyVsTaxPanel";
import { ResultDetails } from "@/components/tools/ResultDetails";
import { summarize, type InvoiceRow, type ProfileRow } from "@/server/account";

const profile: ProfileRow = {
  id: "u1", full_name: "Ana", region: "madrid", entity_type: "autonomo", irpf_regime: "directa",
  has_employees: false, rents_premises: false, intra_eu: false, birth_year: 1985, descendants_ages: [], onboarding_step: "done", reta_base_monthly: 960.78,
};
const inv = (id: string, date: string): InvoiceRow => ({
  id, direction: "issued", number: null, issue_date: date, counterparty_name: "<script>alert(1)</script>", concept: null,
  base_cents: 1_000_000, vat_rate: 21, vat_cents: 210_000, withholding_cents: 0, total_cents: 1_210_000,
  category: null, deductibility: "not_applicable", deductible_share: null, status: "confirmed",
});
const invoices = ["2026-02-10", "2026-05-10", "2026-08-10", "2026-11-10"].map((d, i) => inv(`i${i}`, d));
const s = summarize(profile, invoices, 2026, new Date("2026-11-30T10:00:00Z"));

const panel = (over: Partial<Parameters<typeof MoneyVsTaxPanel>[0]> = {}) =>
  renderToStaticMarkup(createElement(MoneyVsTaxPanel, { split: s.moneySplit, upcoming: s.upcoming, regularization: s.retaRegularization, retaBaseMissing: false, socialSecurityMonthlyFee: s.socialSecurityMonthlyFee, empty: false, ...over }));

describe("«¿Por qué esta cifra?» en pantalla (ResultDetails)", () => {
  const m130 = calculateModelo130({ fiscalYear: 2026, quarter: 4, cumulativeIncome: 40_000, cumulativeExpenses: 4_000, previousPayments: 6_000 });
  const html = renderToStaticMarkup(createElement(ResultDetails, { result: m130, explanations: explainResult(m130) }));

  it("cada cifra lleva un desplegable nativo con resumen accesible, fórmula, datos y norma", () => {
    expect(html.match(/<summary[^>]*>¿Por qué esta cifra\?/g)!.length).toBe(m130.breakdown.length);
    expect(html).toContain("Cómo se obtiene");
    expect(html).toContain("Casilla 03 × 20 %");
    expect(html).toContain("Cifras de las que depende");
    expect(html).toContain("Fuente legal");
    expect(html).toContain("Art. 110.1.a)");
    expect(html).toContain('href="https://www.boe.es/');
    // El nombre accesible del resumen incluye la cifra a la que se refiere.
    expect(html).toContain('<span class="sr-only">: Casilla 04');
  });

  it("sin scripts ni manejadores en línea", () => {
    expect(html).not.toMatch(/<script|onclick=|onclick"|javascript:/i);
  });

  it("sin explicaciones se muestra igual que antes (calculadoras públicas)", () => {
    const plain = renderToStaticMarkup(createElement(ResultDetails, { result: calculateModelo303({ fiscalYear: 2026, quarter: 1, sales: [{ base: 1_000, rate: 21 }] }) }));
    expect(plain).not.toContain("¿Por qué esta cifra?");
    expect(plain).toContain("De dónde sale cada cifra");
  });
});

describe("panel «Tu dinero frente a Hacienda»", () => {
  it("muestra el reparto con texto (no solo color), el gráfico con alternativa y los plazos con importe", () => {
    const html = panel();
    expect(html).toContain("Tu dinero frente a Hacienda");
    expect(html).toContain('role="img"');
    expect(html).toContain("IVA que es de Hacienda");
    expect(html).toContain("IRPF del trimestre (modelo 130)");
    expect(html).toContain("Tuyo");
    expect(html).toContain("Modelo 303");
    expect(html).toContain("a ingresar");
    expect(html).toContain("Estimado: faltan facturas del trimestre");
    // Cada cifra del reparto se puede explicar.
    expect((html.match(/¿Por qué esta cifra\?/g) ?? []).length).toBeGreaterThanOrEqual(4);
  });

  it("avisa de la regularización de la cuota con la diferencia estimada", () => {
    const html = panel();
    expect(html).toContain('data-testid="reta-notice"');
    expect(html).toContain("tramo 12");
    expect(html).toContain("seis veces al año");
    // El estado de los parámetros del ejercicio no se repite como alarma en el panel.
    expect(html).not.toContain("Parámetros del ejercicio");
  });

  it("sin la base elegida invita a indicarla en Ajustes; sin facturas, estado vacío", () => {
    expect(panel({ regularization: null, retaBaseMissing: true })).toContain('href="/app/ajustes"');
    const empty = panel({ empty: true });
    expect(empty).toContain("Cuando registres tus primeras facturas");
    expect(empty).not.toContain('role="img"');
  });

  it("enlaza a los avisos con next/link dentro de /app y no incluye scripts", () => {
    const html = panel();
    expect(html).toContain('href="/app/alertas"');
    expect(html).not.toMatch(/<script|onclick=/i);
  });
});
