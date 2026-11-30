import type { FiscalYear, Region, VerificationStatus } from "../types";

/** Tramo de una escala progresiva: desde `from` (incluido) se aplica `rate` %. */
export interface Bracket {
  from: number;
  rate: number;
}

export interface RetaBracket {
  /** Rendimiento neto mensual computable: desde (excluido) / hasta (incluido). */
  from: number;
  to: number | null;
  baseMin: number;
  baseMax: number;
}

export interface TaxParameters {
  year: FiscalYear;
  /** Versión del conjunto de parámetros; sube con cada cambio. */
  version: string;
  status: VerificationStatus;
  /** Fecha de la última revisión normativa de este conjunto. */
  updatedAt: string;
  notes: string[];

  irpf: {
    stateScale: Bracket[];
    regionalScales: Record<Exclude<Region, "otra">, Bracket[]>;
    /** Escala del ahorro total (estatal + autonómica). */
    savingsScale: Bracket[];
    personalMinimum: number;
    personalMinimumOver65: number;
    personalMinimumOver75: number;
    descendants: [number, number, number, number];
    descendantUnder3: number;
    workOtherExpenses: number;
    /** Reducción art. 20 LIRPF. */
    workReduction: {
      lowerThreshold: number;
      upperThreshold: number;
      zeroThreshold: number;
      maxReduction: number;
      factor1: number;
      midReduction: number;
      factor2: number;
    };
    /** Gastos de difícil justificación en estimación directa simplificada. */
    edsHardToJustifyRate: number;
    edsHardToJustifyCap: number;
    /** Reducción art. 32.2.3º LIRPF (rendimientos de actividades reducidos). */
    /** Total de rentas no exentas: reducción íntegra hasta `fullUpTo`, decreciente hasta `zeroAt`. */
    activityReduction: {
      fullUpTo: number;
      zeroAt: number;
      maxReduction: number;
      factor: number;
    };
    pensionPlanLimit: number;
    pensionPlanIncomeRate: number;
    professionalWithholdingRate: number;
    professionalWithholdingNewRate: number;
  };

  /** Retenciones que practica el autónomo como pagador (modelos 111 y 115). */
  retenciones: {
    /** Art. 101.8 LIRPF y art. 100 RIRPF: retención sobre alquileres de inmuebles urbanos (sin IVA). */
    rentalRate: number;
    /** Art. 75.3.g.2.º RIRPF: no se retiene si lo pagado a un mismo arrendador no supera esta cifra al año. */
    rentalMinAnnual: number;
    /** Arts. 95.1 y 100 RIRPF: reducción (%) de los tipos para rentas con deducción del art. 68.4 LIRPF (Ceuta y Melilla). */
    ceutaMelillaReduction: number;
  };

  modelo130: {
    rate: number;
    /** Minoración art. 110.3.c RIRPF: [hasta rendimiento año anterior, minoración por trimestre]. */
    minoracion: Array<[number, number]>;
  };

  iva: {
    general: number;
    reduced: number;
    superReduced: number;
  };

  /** Modelo 347 (RD 1065/2007, arts. 31-35): umbral anual por tercero y umbral de cobros en efectivo. */
  modelo347: {
    threshold: number;
    cashThreshold: number;
  };

  reta: {
    brackets: RetaBracket[];
    /** Tipo total de cotización (%), incluido MEI. */
    totalRate: number;
    rateBreakdown: Record<string, number>;
    genericExpensesRate: number;
    genericExpensesRateCorporate: number;
    flatRateMonthly: number;
    flatRateMonths: number;
    /** Art. 38 ter Ley 20/2007 (RDL 13/2022): segundo periodo si los rendimientos netos son inferiores al SMI anual. */
    flatRateExtensionMonths: number;
    /** Art. 38 ter.10: discapacidad >= 33 %, violencia de género o terrorismo (24 y 36 meses). */
    flatRateSpecialMonths: number;
    flatRateSpecialExtensionMonths: number;
    /** DT 5.ª RDL 13/2022: cuota a partir del mes 25 en los casos del art. 38 ter.10. */
    flatRateSpecialExtensionMonthly: number;
    /** Años sin alta exigidos para volver a acogerse (art. 38 ter, encabezamiento) y si ya se disfrutó (apartado 4). */
    flatRateYearsWithoutAlta: number;
    flatRateYearsWithoutAltaRepeat: number;
    /** Base mínima para autónomos societarios (y familiares colaboradores). */
    corporateMinBase: number;
  };

  generalRegime: {
    employee: { commonContingencies: number; unemployment: number; training: number; mei: number };
    employer: {
      commonContingencies: number;
      unemployment: number;
      fogasa: number;
      training: number;
      mei: number;
      defaultAtEp: number;
    };
    maxBaseMonthly: number;
    minBaseMonthly: number;
    smiMonthly14: number;
  };

  corporate: {
    general: number;
    newEntity: number;
    /** Microempresa (INCN < 1M €): tipo hasta 50.000 € y tipo sobre el exceso. */
    micro: { firstTranche: number; firstRate: number; restRate: number };
    smallCompany: number;
    smallCompanyThreshold: number;
    microThreshold: number;
  };
}
