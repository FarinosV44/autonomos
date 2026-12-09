import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FreePlanStrip, UsageMeters } from "@/components/app/plan/PlanParts";
import { PlanMatrix } from "@/components/pricing/PlanMatrix";
import { PlanPrice } from "@/components/pricing/PlanPrice";
import { buildMatrix, defaultLimits } from "@/content/plan-matrix";
import { PLANS } from "@/content/pricing";
import type { UsageMeter } from "@/server/billing/subscription";

const html = (assistantEnabled: boolean) => renderToStaticMarkup(createElement(PlanMatrix, { rows: buildMatrix(defaultLimits(), { assistantEnabled }), plans: PLANS }));

describe("PlanMatrix (HTML real)", () => {
  it("23 filas en escritorio y 23 fichas en móvil, con cabeceras de columna y de fila", () => {
    const h = html(true);
    expect(h.match(/<tr data-row=/g)).toHaveLength(23);
    expect(h.match(/data-row-mobile=/g)).toHaveLength(23);
    expect(h.match(/scope="col"/g)?.length).toBeGreaterThanOrEqual(5);
    expect(h.match(/scope="row"/g)).toHaveLength(23);
    expect(h).toContain("Funciones incluidas en cada plan");
  });

  it("en las filas sin construir no hay ni un tic (data-state=yes) y sí «Próximamente»", () => {
    const h = html(true);
    for (const id of ["escaneos-ia", "autocompletado", "masiva", "buzon", "mcp-privado", "revision", "presentacion"]) {
      const row = h.match(new RegExp(`<tr data-row="${id}".*?</tr>`, "s"))![0];
      expect(row, id).not.toContain('data-state="yes"');
    }
    expect(h.match(/<tr data-row="escaneos-ia".*?<\/tr>/s)![0]).toContain("Próximamente");
    // La predicción de tesorería ya está construida (motor 0.16.0): tic en Pro y Con asesor.
    expect(h.match(/<tr data-row="tesoreria".*?<\/tr>/s)![0]).toContain('data-state="yes"');
  });

  it("los tics llevan texto para lectores de pantalla y los guiones también", () => {
    const row = html(true).match(/<tr data-row="libros".*?<\/tr>/s)![0];
    expect(row).toContain("No incluido");
    expect(row).toContain("Incluido");
  });

  it("sin asistente activado, su fila entera es «Próximamente»", () => {
    const row = html(false).match(/<tr data-row="consultas-ia".*?<\/tr>/s)![0];
    expect(row).not.toContain('data-state="limit"');
    expect(row).toContain("Próximamente");
  });
});

describe("PlanPrice (IVA transparente)", () => {
  it("Digital: base, IVA y total; Gratis: 0 €; Con asesor: «desde»", () => {
    expect(renderToStaticMarkup(createElement(PlanPrice, { plan: PLANS[1] }))).toMatch(/9,90.*sin IVA.*IVA 21 %.*2,08.*11,98/s);
    expect(renderToStaticMarkup(createElement(PlanPrice, { plan: PLANS[0] }))).toContain("0 €");
    expect(renderToStaticMarkup(createElement(PlanPrice, { plan: PLANS[3] }))).toContain("desde");
  });
});

describe("medidores de uso", () => {
  const meters: UsageMeter[] = [
    { id: "operations", label: "Operaciones este mes", used: 20, limit: 20, unit: "operaciones", detail: "20 de 20" },
    { id: "storage", label: "Almacenamiento", used: 10, limit: 100, unit: "MB", detail: "10 MB de 100 MB" },
    { id: "simulations", label: "Simulaciones guardadas", used: 3, limit: null, unit: "simulaciones", detail: "3 (sin límite)" },
  ];
  it("barra con valores accesibles, límite alcanzado en texto y sin barra si no hay límite", () => {
    const h = renderToStaticMarkup(createElement(UsageMeters, { meters, enforced: true }));
    expect(h).toContain('role="progressbar"');
    expect(h).toContain('aria-valuenow="20"');
    expect(h).toContain("límite alcanzado");
    expect(h.match(/role="progressbar"/g)).toHaveLength(2);
  });
  it("con el cobro cerrado no dice «límite alcanzado»", () => {
    expect(renderToStaticMarkup(createElement(UsageMeters, { meters, enforced: false }))).not.toContain("límite alcanzado");
  });
  it("franja del plan gratuito", () => {
    expect(renderToStaticMarkup(createElement(FreePlanStrip, { opsUsed: 5, opsLimit: 20 }))).toContain("5 de 20 operaciones");
    expect(renderToStaticMarkup(createElement(FreePlanStrip, { opsUsed: 20, opsLimit: 20 }))).toContain("Elegir plan");
  });
});
