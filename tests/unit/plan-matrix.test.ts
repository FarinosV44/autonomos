import { describe, expect, it } from "vitest";
import { buildMatrix, defaultLimits, formatStorage, MATRIX_ROWS, type Limits } from "@/content/plan-matrix";
import { IVA_PERCENT, LIMIT_KEYS, PLANS, priceBreakdown } from "@/content/pricing";

const IDS = ["free", "digital", "pro", "profesional"] as const;
const OWNER_ROWS = [
  "Calculadoras",
  "Calendario fiscal",
  "Simulaciones guardadas",
  "Operaciones manuales",
  "Escaneos mediante IA",
  "Autocompletado documental",
  "Consultas",
  "Almacenamiento",
  "Importación CSV",
  "Libros fiscales completos",
  "Preparación 303 y 130",
  "Reserva fiscal completa",
  "Estimación anual personalizada",
  "Amortizaciones",
  "Importación documental masiva",
  "Buzón de facturas",
  "Conciliación bancaria",
  "Optimización fiscal",
  "Predicción de tesorería",
  "MCP público",
  "MCP privado",
  "Revisión profesional",
  "Presentación tributaria",
];

describe("matriz de planes", () => {
  it("tiene las 23 filas pedidas por el titular y una celda para cada plan", () => {
    const rows = buildMatrix(defaultLimits(), { assistantEnabled: true });
    expect(rows).toHaveLength(23);
    for (const label of OWNER_ROWS) expect(rows.some((r) => r.label.startsWith(label)), label).toBe(true);
    for (const r of rows) for (const id of IDS) expect(r.cells[id], `${r.id} ${id}`).toBeDefined();
  });

  it("REGLA: una función no construida NUNCA lleva tic ni límite: sale «Próximamente» (o «Bajo encargo») en los planes que la llevarán", () => {
    for (const assistantEnabled of [true, false]) {
      for (const r of buildMatrix(defaultLimits(), { assistantEnabled })) {
        if (r.built) continue;
        for (const id of IDS) expect(["no", "soon", "service"], `${r.id} ${id}`).toContain(r.cells[id].state);
      }
    }
  });

  it("lo que NO está construido en esta rama sigue marcado como próximamente", () => {
    const rows = Object.fromEntries(buildMatrix(defaultLimits(), { assistantEnabled: false }).map((r) => [r.id, r]));
    for (const id of ["escaneos-ia", "autocompletado", "buzon", "mcp-privado"]) {
      expect(rows[id].built, id).toBe(false);
      expect(rows[id].cells.pro.state, id).toBe("soon");
    }
    expect(rows["escaneos-ia"].cells.free.state).toBe("soon");
    // El servicio profesional se distingue del software (nunca tic). Cambio de requisito (2026-12-03): ya está abierto,
    // bajo encargo con Praetoria Abogados, así que deja de ser «próximamente».
    expect(rows.revision.built).toBe(true);
    expect(rows.revision.cells.profesional).toMatchObject({ state: "service", text: "Bajo encargo" });
    expect(rows.presentacion.cells.profesional).toMatchObject({ state: "service", text: "Bajo encargo" });
    expect(rows.revision.cells.pro.state).toBe("no");
  });

  it("lo construido sí se presenta con sus tics y límites reales (los de pricing.ts)", () => {
    const rows = Object.fromEntries(buildMatrix(defaultLimits(), { assistantEnabled: true }).map((r) => [r.id, r]));
    expect(rows.calculadoras.cells.free.state).toBe("yes");
    expect(rows.libros.cells.free.state).toBe("no");
    expect(rows.libros.cells.digital.state).toBe("yes");
    // Conciliación bancaria (#26): construida y probada, del plan Pro.
    expect(rows.conciliacion.built).toBe(true);
    expect(IDS.map((id) => rows.conciliacion.cells[id].state)).toEqual(["no", "no", "yes", "yes"]);
    // Importación documental masiva: construida, solo Pro y Profesional.
    expect(rows.masiva.built).toBe(true);
    expect(IDS.map((id) => rows.masiva.cells[id].state)).toEqual(["no", "no", "yes", "yes"]);
    // Predicción de tesorería (motor 0.16.0, /app/tesoreria/): construida, del plan Pro.
    expect(rows.tesoreria.built).toBe(true);
    expect(IDS.map((id) => rows.tesoreria.cells[id].state)).toEqual(["no", "no", "yes", "yes"]);
    expect(rows.optimizacion.cells.free.state).toBe("no");
    expect(rows.optimizacion.cells.pro.state).toBe("yes");
    expect(rows["mcp-publico"].cells.free.state).toBe("yes");
    expect(rows.simulaciones.cells.free).toMatchObject({ state: "limit", text: "5" });
    expect(rows.operaciones.cells.free.text).toBe("20/mes");
    expect(rows.operaciones.cells.digital.text).toBe("Sin límite");
    expect(IDS.map((id) => rows["consultas-ia"].cells[id].text)).toEqual(["10/mes", "100/mes", "500/mes", "500/mes"]);
    expect(IDS.map((id) => rows.almacenamiento.cells[id].text)).toEqual(["100 MB", "2 GB", "10 GB", "10 GB"]);
  });

  it("el asistente solo figura como disponible si está activado en el entorno", () => {
    const on = buildMatrix(defaultLimits(), { assistantEnabled: true }).find((r) => r.id === "consultas-ia")!;
    const off = buildMatrix(defaultLimits(), { assistantEnabled: false }).find((r) => r.id === "consultas-ia")!;
    expect(on.cells.digital.state).toBe("limit");
    expect(off.cells.digital.state).toBe("soon");
    expect(off.cells.digital.text).toBe("Próximamente");
  });

  it("los límites se leen de lo configurado (admin), no de números escritos a mano en la matriz", () => {
    const limits: Limits = defaultLimits();
    limits.free = { ...limits.free, savedSimulations: 7, manualOperationsPerMonth: 30, storageMb: 512 };
    const rows = Object.fromEntries(buildMatrix(limits, { assistantEnabled: true }).map((r) => [r.id, r]));
    expect(rows.simulaciones.cells.free.text).toBe("7");
    expect(rows.operaciones.cells.free.text).toBe("30/mes");
    expect(rows.almacenamiento.cells.free.text).toBe("512 MB");
  });

  it("cada fila declara dónde está la función (o por qué no existe)", () => {
    for (const r of MATRIX_ROWS) expect(r.evidence.length, r.id).toBeGreaterThan(10);
    expect(formatStorage(2048)).toBe("2 GB");
  });
});

describe("planes y precios (valores del código)", () => {
  it("precios y límites de la arquitectura comercial", () => {
    const by = Object.fromEntries(PLANS.map((p) => [p.id, p]));
    expect([by.free.monthly, by.digital.monthly, by.digital.yearly, by.pro.monthly, by.pro.yearly]).toEqual([0, 9.9, 99, 19.9, 199]);
    expect([by.profesional.monthly, by.profesional.yearly, by.profesional.fromPrice]).toEqual([39.9, 439, true]);
    expect(by.profesional.tiers?.map((t) => [t.name, t.monthly])).toEqual([["Esencial", 39.9], ["Completo", 59.9], ["Avanzado", 89.9]]);
    expect(PLANS.map((p) => p.tagline)).toEqual(["Entiende tus impuestos", "Controla y gestiona tus impuestos", "Automatiza y optimiza tu fiscalidad", "Delega tus obligaciones fiscales"]);
    expect(PLANS.map((p) => p.limits.aiDocumentsPerMonth)).toEqual([3, 50, 250, 250]);
    expect(PLANS.map((p) => p.limits.assistantMessagesPerMonth)).toEqual([10, 100, 500, 500]);
    expect(PLANS.map((p) => p.limits.storageMb)).toEqual([100, 2048, 10240, 10240]);
    expect(PLANS.map((p) => p.limits.mcpPrivate)).toEqual([false, false, true, true]);
    expect(by.free.limits).toMatchObject({ savedSimulations: 5, manualOperationsPerMonth: 20 });
    for (const p of PLANS) for (const k of LIMIT_KEYS) expect(k in p.limits, `${p.id} ${k}`).toBe(true);
  });

  it("no queda texto de «Apoyas el desarrollo» en ningún plan", () => {
    const all = JSON.stringify(PLANS);
    expect(all).not.toMatch(/Apoyas el desarrollo/i);
  });

  it("IVA transparente: base, IVA 21 % y total con redondeo a céntimos", () => {
    expect(IVA_PERCENT).toBe(21);
    expect(priceBreakdown(9.9)).toEqual({ net: 9.9, vat: 2.08, total: 11.98 });
    expect(priceBreakdown(19.9)).toEqual({ net: 19.9, vat: 4.18, total: 24.08 });
    expect(priceBreakdown(99)).toEqual({ net: 99, vat: 20.79, total: 119.79 });
    expect(priceBreakdown(0)).toEqual({ net: 0, vat: 0, total: 0 });
  });
});

describe("autocompletado documental en Gratis", () => {
  it("con la lectura activada, Gratis lo tiene en sus escaneos de prueba (no un «no» que contradiga la prueba)", () => {
    const l = defaultLimits();
    const rows = Object.fromEntries(buildMatrix(l, { assistantEnabled: false, documentAiEnabled: true }).map((r) => [r.id, r]));
    expect(rows.autocompletado.cells.free).toMatchObject({ state: "limit", text: `En los ${l.free.aiDocumentsPerMonth} de prueba` });
    expect(rows.autocompletado.cells.digital.state).toBe("yes");
  });
});
