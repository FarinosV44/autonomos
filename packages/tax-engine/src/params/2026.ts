import { PARAMS_2025 } from "./2025";
import type { TaxParameters } from "./types";

/**
 * Parámetros 2026. Se parte de 2025 y solo se sobrescribe lo que cambia por norma
 * conocida (ver docs/research/TAX-PARAMETERS-SOURCES.md).
 */
export const PARAMS_2026: TaxParameters = {
  ...PARAMS_2025,
  year: 2026,
  version: "2026.1.7",
  status: "pending_verification",
  updatedAt: "2026-12-02",
  notes: [
    ...PARAMS_2025.notes.filter((n) => !n.startsWith("Valores contrastados")),
    "RETA 2026 (Orden PJC/297/2026): tramos y bases mínimas congelados; base máxima general 5.101,20 €.",
    "Pluriactividad 2026 (art. 18.8 de la Orden PJC/297/2026, BOE-A-2026-7296, que aplica el art. 3.5 del RDL 3/2026): reintegro del 50 % del exceso sobre 17.323,68 € de cotizaciones por contingencias comunes, con el tope del 50 % de las cuotas por contingencias comunes ingresadas en el RETA.",
    "MEI 2026: 0,9 % (0,75 % empresa, 0,15 % trabajador) según la escala del RDL 2/2023.",
    "SMI 2026: 1.221 €/mes en 14 pagas (RD 126/2026).",
    "Tarifa plana 2026: la DT 5.ª del RDL 13/2022 fija 80 €/mes para altas 2023-2025 y remite a la Ley de Presupuestos desde 2026; sin presupuestos nuevos se mantiene 80 €, PENDIENTE DE CONFIRMAR en norma publicada.",
    "Gastos de difícil justificación 2026: 10 % con límite de 3.000 € (DA 67ª LIRPF, RDL 43/2026), PENDIENTE DE CONVALIDACIÓN.",
    "La Palma 2026 (DA 57.ª LIRPF, RDL 23/2026): porcentajes de los modelos 130 y 131 reducidos un 60 % en el 3T y 4T (pagos cuyo plazo no había empezado al entrar en vigor el RDL, el 10 de septiembre de 2026) y tipos de retención e ingreso a cuenta de los modelos 111 y 115 reducidos un 60 % en los rendimientos satisfechos desde esa fecha.",
    "Escalas autonómicas 2026 no contrastadas: se mantienen las de 2025 (la Comunitat Valenciana podría haberla modificado).",
  ],
  irpf: {
    ...PARAMS_2025.irpf,
    edsHardToJustifyRate: 10,
    edsHardToJustifyCap: 3000,
  },
  // DA 57.ª LIRPF (RDL 23/2026, de 8 de septiembre, en vigor el 10 de septiembre de 2026): La Palma en los pagos
  // fraccionados del 3T y 4T de 2026 y en las retenciones e ingresos a cuenta satisfechos desde esa fecha.
  laPalma: { fromQuarter: 3, entryInForce: "2026-09-10" },
  reta: {
    ...PARAMS_2025.reta,
    brackets: PARAMS_2025.reta.brackets.map((b) => (b.baseMax === 4909.5 ? { ...b, baseMax: 5101.2 } : b)),
    totalRate: 31.5,
    rateBreakdown: {
      ...PARAMS_2025.reta.rateBreakdown,
      "Mecanismo de Equidad Intergeneracional": 0.9,
    },
    // Orden PJC/297/2026, art. 18.8 (consultada en el BOE el 02/12/2026).
    pluriactividadRefundThreshold: 17323.68,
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
