import { describe, expect, it } from "vitest";
import { ENGINE_VERSION, calculatePluriactividadRefund, getParams, pluriactividadRefundThreshold } from "./engine-under-test";

/**
 * Reintegro en pluriactividad (art. 313 LGSS; cuantía 2026: art. 18.8 de la Orden PJC/297/2026, 17.323,68 €).
 * Los importes están calculados a mano.
 */
describe(`Pluriactividad: reintegro de cuotas`, () => {
  it(`la cuantía de 2026 es la de la Orden PJC/297/2026 y la de 2025 no está cargada`, () => {
    expect(getParams(2026).reta.pluriactividadRefundThreshold).toBe(17323.68);
    expect(pluriactividadRefundThreshold(2026)).toBe(17323.68);
    expect(pluriactividadRefundThreshold(2025)).toBeNull();
    expect(() => calculatePluriactividadRefund({ fiscalYear: 2025, retaCommonContributions: 3000, generalRegimeCommonContributions: 20000 })).toThrow(/no está cargada/);
  });

  it(`sin exceso no hay reintegro: 3.000 + 12.000 = 15.000 < 17.323,68`, () => {
    const r = calculatePluriactividadRefund({ fiscalYear: 2026, retaCommonContributions: 3000, generalRegimeCommonContributions: 12000 });
    expect(r.result).toMatchObject({ totalCommonContributions: 15000, excess: 0, refund: 0, capApplied: false });
    expect(r.engineVersion).toBe(ENGINE_VERSION);
  });

  it(`50 % del exceso: 4.000 + 16.000 = 20.000; exceso 2.676,32; reintegro 1.338,16 (tope 2.000)`, () => {
    const r = calculatePluriactividadRefund({ fiscalYear: 2026, retaCommonContributions: 4000, generalRegimeCommonContributions: 16000 });
    expect(r.result).toMatchObject({ totalCommonContributions: 20000, excess: 2676.32, halfExcess: 1338.16, cap: 2000, refund: 1338.16, capApplied: false });
  });

  it(`tope del 50 % de las cuotas del RETA: 2.000 + 25.000; mitad del exceso 4.838,16, reintegro 1.000`, () => {
    const r = calculatePluriactividadRefund({ fiscalYear: 2026, retaCommonContributions: 2000, generalRegimeCommonContributions: 25000 });
    expect(r.result).toMatchObject({ excess: 9676.32, halfExcess: 4838.16, cap: 1000, refund: 1000, capApplied: true });
    expect(r.sources.map((s) => s.id)).toContain(`ORDEN_PJC_297_2026`);
  });

  it(`justo en la cuantía no hay exceso`, () => {
    const r = calculatePluriactividadRefund({ fiscalYear: 2026, retaCommonContributions: 5000, generalRegimeCommonContributions: 12323.68 });
    expect(r.result.refund).toBe(0);
  });
});
