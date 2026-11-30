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
