import type { TaxParameters } from "./types";

/**
 * Parámetros fiscales del ejercicio 2025.
 * Cada bloque cita su fuente en docs/TAX-ENGINE.md y en src/sources.ts.
 * Cualquier cambio de valor debe subir `version` y añadir entrada en el historial
 * (docs/TAX-ENGINE.md § Historial). Nunca se edita un valor sin dejar rastro.
 */
export const PARAMS_2025: TaxParameters = {
  year: 2025,
  version: "2025.1.7",
  status: "verified",
  updatedAt: "2026-11-30",
  notes: [
    "Escalas autonómicas incluidas: Madrid, Cataluña, Comunitat Valenciana y Andalucía. Resto: escala supletoria.",
    "Mínimos personales y familiares autonómicos no modelados: se usan los estatales también en el tramo autonómico.",
    "Valores contrastados con BOE y Manual Renta 2025 de la AEAT el 2026-11-30 (docs/research/TAX-PARAMETERS-SOURCES.md).",
  ],

  irpf: {
    // Art. 63.1 LIRPF
    stateScale: [
      { from: 0, rate: 9.5 },
      { from: 12450, rate: 12 },
      { from: 20200, rate: 15 },
      { from: 35200, rate: 18.5 },
      { from: 60000, rate: 22.5 },
      { from: 300000, rate: 24.5 },
    ],
    regionalScales: {
      madrid: [
        { from: 0, rate: 8.5 },
        { from: 13362.22, rate: 10.7 },
        { from: 19004.63, rate: 12.8 },
        { from: 35425.68, rate: 17.4 },
        { from: 57320.4, rate: 20.5 },
      ],
      // DLeg 1/2024 de Cataluña, art. 611-1 (Manual Renta 2025 AEAT)
      cataluna: [
        { from: 0, rate: 9.5 },
        { from: 12500, rate: 12.5 },
        { from: 22000, rate: 16 },
        { from: 33000, rate: 19 },
        { from: 53000, rate: 21.5 },
        { from: 90000, rate: 23.5 },
        { from: 120000, rate: 24.5 },
        { from: 175000, rate: 25.5 },
      ],
      valencia: [
        { from: 0, rate: 9 },
        { from: 12000, rate: 12 },
        { from: 22000, rate: 15 },
        { from: 32000, rate: 17.5 },
        { from: 42000, rate: 20 },
        { from: 52000, rate: 22.5 },
        { from: 62000, rate: 25 },
        { from: 72000, rate: 26.5 },
        { from: 100000, rate: 27.5 },
        { from: 150000, rate: 28.5 },
        { from: 200000, rate: 29.5 },
      ],
      andalucia: [
        { from: 0, rate: 9.5 },
        { from: 13000, rate: 12 },
        { from: 21100, rate: 15 },
        { from: 35200, rate: 18.5 },
        { from: 60000, rate: 22.5 },
      ],
    },
    // Arts. 66 y 76 LIRPF (parte estatal + autonómica supletoria)
    savingsScale: [
      { from: 0, rate: 19 },
      { from: 6000, rate: 21 },
      { from: 50000, rate: 23 },
      { from: 200000, rate: 27 },
      { from: 300000, rate: 30 },
    ],
    // Arts. 57-58 LIRPF
    personalMinimum: 5550,
    personalMinimumOver65: 1150,
    personalMinimumOver75: 1400,
    descendants: [2400, 2700, 4000, 4500],
    descendantUnder3: 2800,
    // Art. 19.2.f LIRPF
    workOtherExpenses: 2000,
    // Art. 20 LIRPF (redacción RDL 4/2024)
    workReduction: {
      lowerThreshold: 14852,
      upperThreshold: 17673.52,
      zeroThreshold: 19747.5,
      maxReduction: 7302,
      factor1: 1.75,
      midReduction: 2364.34,
      factor2: 1.14,
    },
    // Art. 30.2.4ª LIRPF y art. 30 RIRPF
    edsHardToJustifyRate: 5,
    edsHardToJustifyCap: 2000,
    // Art. 32.2.3º LIRPF
    activityReduction: {
      fullUpTo: 8000,
      zeroAt: 12000,
      maxReduction: 1620,
      factor: 0.405,
    },
    // Art. 52 LIRPF
    pensionPlanLimit: 1500,
    pensionPlanIncomeRate: 30,
    pensionPlanEmployerExtra: 8500,
    pensionPlanSelfEmployedExtra: 4250,
    pensionPlanExtraMax: 8500,
    // Art. 101.5 LIRPF y art. 95 RIRPF
    professionalWithholdingRate: 15,
    professionalWithholdingNewRate: 7,
  },

  // Art. 101.8 LIRPF; arts. 75.3.g.2.º, 95.1 y 100 RIRPF
  retenciones: { rentalRate: 19, rentalMinAnnual: 900, ceutaMelillaReduction: 60 },

  // DA 57.ª LIRPF (RDL 13/2025, de 25 de noviembre, en vigor el 27 de noviembre de 2025): La Palma en el 4T de 2025
  // (su pago fraccionado se presenta en enero de 2026) y en retenciones e ingresos a cuenta satisfechos desde esa fecha.
  laPalma: { fromQuarter: 4, entryInForce: "2025-11-27" },

  modelo130: {
    rate: 20,
    ceutaMelillaReduction: 60,
    minoracion: [
      [9000, 100],
      [10000, 75],
      [11000, 50],
      [12000, 25],
    ],
  },

  // Art. 110.1.b) y c) y 110.2 RIRPF; instrucciones del modelo 131 (AEAT)
  modelo131: {
    rateNoEmployees: 2,
    rateOneEmployee: 3,
    rateMoreThanOne: 4,
    rateNoDataBase: 2,
    rateAgricultural: 2,
    youngFarmerReduction: 25,
    ceutaMelillaReduction: 60,
  },

  iva: { general: 21, reduced: 10, superReduced: 4 },

  // RD 1065/2007 (Reglamento de gestión e inspección tributaria), arts. 33 y 34: operaciones con
  // un mismo tercero que superen 3.005,06 € al año y cobros en metálico de más de 6.000 €.
  modelo347: { threshold: 3005.06, cashThreshold: 6000 },

  reta: {
    // RDL 13/2022, disposición transitoria primera (tabla 2025)
    brackets: [
      { from: 0, to: 670, baseMin: 653.59, baseMax: 718.94 },
      { from: 670, to: 900, baseMin: 718.95, baseMax: 900 },
      { from: 900, to: 1166.7, baseMin: 849.67, baseMax: 1166.7 },
      { from: 1166.7, to: 1300, baseMin: 950.98, baseMax: 1300 },
      { from: 1300, to: 1500, baseMin: 960.78, baseMax: 1500 },
      { from: 1500, to: 1700, baseMin: 960.78, baseMax: 1700 },
      { from: 1700, to: 1850, baseMin: 1143.79, baseMax: 1850 },
      { from: 1850, to: 2030, baseMin: 1209.15, baseMax: 2030 },
      { from: 2030, to: 2330, baseMin: 1274.51, baseMax: 2330 },
      { from: 2330, to: 2760, baseMin: 1356.21, baseMax: 2760 },
      { from: 2760, to: 3190, baseMin: 1437.91, baseMax: 3190 },
      { from: 3190, to: 3620, baseMin: 1519.61, baseMax: 3620 },
      { from: 3620, to: 4050, baseMin: 1601.31, baseMax: 4050 },
      { from: 4050, to: 6000, baseMin: 1732.03, baseMax: 4909.5 },
      { from: 6000, to: null, baseMin: 1928.1, baseMax: 4909.5 },
    ],
    totalRate: 31.4,
    rateBreakdown: {
      "Contingencias comunes": 28.3,
      "Contingencias profesionales": 1.3,
      "Cese de actividad": 0.9,
      "Formación profesional": 0.1,
      "Mecanismo de Equidad Intergeneracional": 0.8,
    },
    genericExpensesRate: 7,
    genericExpensesRateCorporate: 3,
    flatRateMonthly: 80,
    flatRateMonths: 12,
    flatRateExtensionMonths: 12,
    flatRateSpecialMonths: 24,
    flatRateSpecialExtensionMonths: 36,
    flatRateSpecialExtensionMonthly: 160,
    flatRateYearsWithoutAlta: 2,
    flatRateYearsWithoutAltaRepeat: 3,
    corporateMinBase: 1000,
    // Cuantía de 2025 no contrastada con su Orden de cotización: no se carga.
    pluriactividadRefundThreshold: null,
  },

  generalRegime: {
    employee: { commonContingencies: 4.7, unemployment: 1.55, training: 0.1, mei: 0.13 },
    employer: {
      commonContingencies: 23.6,
      unemployment: 5.5,
      fogasa: 0.2,
      training: 0.6,
      mei: 0.67,
      defaultAtEp: 1.5,
    },
    maxBaseMonthly: 4909.5,
    minBaseMonthly: 1381.2,
    smiMonthly14: 1184,
  },

  corporate: {
    general: 25,
    newEntity: 15,
    micro: { firstTranche: 50000, firstRate: 21, restRate: 22 },
    smallCompany: 24,
    smallCompanyThreshold: 10_000_000,
    microThreshold: 1_000_000,
  },
};
