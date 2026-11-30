import { PARAMS_2025 } from "./2025";
import type { TaxParameters } from "./types";

/**
 * Parámetros 2026. Se parte de 2025 y solo se sobrescribe lo que cambia por norma
 * conocida (ver docs/research/TAX-PARAMETERS-SOURCES.md).
 */
export const PARAMS_2026: TaxParameters = {
  ...PARAMS_2025,
  year: 2026,
  version: "2026.1.2",
  status: "pending_verification",
  updatedAt: "2026-11-30",
  notes: [
    ...PARAMS_2025.notes.filter((n) => !n.startsWith("Valores contrastados")),
    "RETA 2026 (Orden PJC/297/2026): tramos y bases mínimas congelados; base máxima general 5.101,20 €.",
    "MEI 2026: 0,9 % (0,75 % empresa, 0,15 % trabajador) según la escala del RDL 2/2023.",
    "SMI 2026: 1.221 €/mes en 14 pagas (RD 126/2026).",
    "Tarifa plana 2026: la DT 5.ª del RDL 13/2022 fija 80 €/mes para altas 2023-2025 y remite a la Ley de Presupuestos desde 2026; sin presupuestos nuevos se mantiene 80 €, PENDIENTE DE CONFIRMAR en norma publicada.",
    "Gastos de difícil justificación 2026: 10 % con límite de 3.000 € (DA 67ª LIRPF, RDL 43/2026), PENDIENTE DE CONVALIDACIÓN.",
    "Escalas autonómicas 2026 no contrastadas: se mantienen las de 2025 (la Comunitat Valenciana podría haberla modificado).",
  ],
  irpf: {
    ...PARAMS_2025.irpf,
    edsHardToJustifyRate: 10,
    edsHardToJustifyCap: 3000,
  },
  reta: {
    ...PARAMS_2025.reta,
    brackets: PARAMS_2025.reta.brackets.map((b) => (b.baseMax === 4909.5 ? { ...b, baseMax: 5101.2 } : b)),
    totalRate: 31.5,
    rateBreakdown: {
      ...PARAMS_2025.reta.rateBreakdown,
      "Mecanismo de Equidad Intergeneracional": 0.9,
    },
  },
  generalRegime: {
    ...PARAMS_2025.generalRegime,
    employee: { ...PARAMS_2025.generalRegime.employee, mei: 0.15 },
    employer: { ...PARAMS_2025.generalRegime.employer, mei: 0.75 },
    maxBaseMonthly: 5101.2,
    minBaseMonthly: 1424.5,
    smiMonthly14: 1221,
  },
  corporate: {
    ...PARAMS_2025.corporate,
    // Ley 7/2024, disposición transitoria: calendario de reducción progresiva.
    micro: { firstTranche: 50000, firstRate: 19, restRate: 21 },
    smallCompany: 23,
  },
};
