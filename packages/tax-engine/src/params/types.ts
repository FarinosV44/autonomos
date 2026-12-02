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
    /** Art. 52.1.b.1.º LIRPF: incremento del límite por contribuciones empresariales. */
    pensionPlanEmployerExtra: number;
    /** Art. 52.1.b.2.º LIRPF: incremento por aportaciones propias a planes de empleo de autónomos y sectoriales. */
    pensionPlanSelfEmployedExtra: number;
    /** Art. 52.1.b LIRPF: máximo conjunto de los dos incrementos. */
    pensionPlanExtraMax: number;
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

  /**
   * La Palma (DA 57.ª LIRPF, RDL 13/2025 para 2025 y RDL 23/2026 para 2026): el art. 68.4.1.º de la Ley, el art. 101 y su desarrollo
   * reglamentario se aplican a la isla como a Ceuta y Melilla, pero solo desde la entrada en vigor del real decreto-ley del año.
   */
  laPalma: {
    /** Primer trimestre cuyo pago fraccionado (modelos 130 y 131) tenía el plazo sin empezar al entrar en vigor el real decreto-ley. */
    fromQuarter: number;
    /** Entrada en vigor del real decreto-ley del año (AAAA-MM-DD): primer día de pagos con retención o ingreso a cuenta reducidos (modelos 111 y 115). */
    entryInForce: string;
  };

  modelo130: {
    rate: number;
    /** Reducción (%) del porcentaje con deducción del art. 68.4 LIRPF (art. 110.2 RIRPF). */
    ceutaMelillaReduction: number;
    /** Minoración art. 110.3.c RIRPF: [hasta rendimiento año anterior, minoración por trimestre]. */
    minoracion: Array<[number, number]>;
  };

  /** Modelo 131 (pago fraccionado en estimación objetiva): arts. 110.1.b), 110.1.c) y 110.2 del RIRPF. */
  modelo131: {
    /** Porcentaje del rendimiento neto de módulos sin personal asalariado (0 unidades del módulo). */
    rateNoEmployees: number;
    /** Porcentaje con una sola persona asalariada (de 0,01 a 1 unidad). */
    rateOneEmployee: number;
    /** Porcentaje general: más de una unidad de personal asalariado. */
    rateMoreThanOne: number;
    /** Porcentaje del volumen de ventas o ingresos del trimestre si no puede determinarse ningún dato-base. */
    rateNoDataBase: number;
    /** Porcentaje del volumen de ingresos del trimestre en actividades agrícolas, ganaderas, forestales o pesqueras. */
    rateAgricultural: number;
    /** Reducción (%) de la cuota de las actividades agrícolas de jóvenes agricultores y asalariados agrarios (instrucciones del modelo 131). */
    youngFarmerReduction: number;
    /** Reducción (%) de los porcentajes en actividades con deducción del art. 68.4 LIRPF (art. 110.2 RIRPF). */
    ceutaMelillaReduction: number;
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
    /**
     * Pluriactividad (art. 313 LGSS): cuantía anual de cotizaciones por contingencias comunes (RETA + Régimen
     * General, empresa y trabajador) por encima de la cual se reintegra el 50 % del exceso. null = no cargada.
     */
    pluriactividadRefundThreshold: number | null;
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
