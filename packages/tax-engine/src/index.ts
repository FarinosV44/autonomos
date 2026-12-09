/**
 * Punto de entrada público del motor fiscal. Web, API REST y servidor MCP importan
 * SOLO desde aquí: así un mismo cálculo da el mismo resultado en cualquier canal.
 */
import type { z } from "zod";
import { AmortizationInputSchema, calculateAmortization } from "./modules/amortizacion";
import { AutonomoInputSchema, RequiredRevenueInputSchema, calculateAutonomoNetIncome, calculateRequiredRevenue } from "./modules/autonomo";
import { CalendarInputSchema, buildCalendar } from "./modules/calendar";
import {
  AutonomoVsSlInputSchema,
  CorporateTaxInputSchema,
  DividendInputSchema,
  calculateCorporateTax,
  calculateDividendTax,
  compareAutonomoVsSl,
} from "./modules/company";
import { Decisions2027InputSchema, calculateDecisions2027 } from "./modules/decisiones";
import { RentaAutonomoInputSchema, calculateRentaAutonomo } from "./modules/renta";
import { EmployeeCostInputSchema, SalaryInputSchema, calculateEmployeeCost, calculateSalaryNet } from "./modules/employment";
import { IrpfInputSchema, calculateIrpf } from "./modules/irpf";
import { InvoiceInputSchema, VatInputSchema, calculateInvoice, calculateVat } from "./modules/invoice";
import {
  Modelo130InputSchema,
  Modelo303InputSchema,
  Modelo347InputSchema,
  Modelo390InputSchema,
  calculateModelo130,
  calculateModelo303,
  calculateModelo390,
  checkModelo347,
} from "./modules/modelos";
import {
  CapitalGainsInputSchema,
  RentalInputSchema,
  TaxReserveInputSchema,
  calculateCapitalGainsTax,
  calculateRentalIncomeTax,
  calculateTaxReserve,
} from "./modules/personal";
import { Modelo131InputSchema, calculateModelo131 } from "./modules/modelo131";
import { Modelo111InputSchema, Modelo115InputSchema, calculateModelo111, calculateModelo115 } from "./modules/retenciones";
import { RetaInputSchema, calculateReta } from "./modules/reta";
import { FlatRateInputSchema, checkFlatRate } from "./modules/tarifaplana";
import { TemporaryDisabilityInputSchema, calculateTemporaryDisability } from "./modules/incapacidad";

export * from "./types";
export * from "./money";
export { ENGINE_VERSION, rulesetVersion, canonicalJson } from "./core";
export { getParams, listParamSets } from "./params";
export type { TaxParameters } from "./params";
export { SOURCES } from "./sources";
export * from "./modules/amortizacion";
export * from "./modules/autonomo";
export * from "./modules/calendar";
export * from "./modules/company";
export * from "./modules/decisiones";
export * from "./modules/employment";
export * from "./modules/incapacidad";
export * from "./modules/irpf";
export * from "./modules/lapalma";
export * from "./modules/modelo131";
export * from "./modules/modelos";
export * from "./modules/anuales";
export * from "./modules/obligations";
export * from "./modules/explain";
export * from "./modules/panel";
export * from "./modules/liquidez";
export * from "./modules/invoice";
export * from "./modules/ledger";
export * from "./modules/personal";
export * from "./modules/pluriactividad";
export * from "./modules/renta";
export * from "./modules/reta";
export * from "./modules/retenciones";
export * from "./modules/retenciones-facturas";
export * from "./modules/gastos";
export * from "./modules/cobros";
export * from "./modules/tarifaplana";
export * from "./modules/tesoreria";

export interface CalculatorDefinition {
  /** Identificador estable (ruta REST: /api/v1/calculations/{id}). */
  id: string;
  /** Nombre de la herramienta MCP. */
  mcpName: string;
  title: string;
  description: string;
  inputSchema: z.ZodObject;
  run: (input: unknown) => unknown;
}

const def = <S extends z.ZodObject>(d: {
  id: string;
  mcpName: string;
  title: string;
  description: string;
  inputSchema: S;
  run: (input: z.input<S>) => unknown;
}): CalculatorDefinition => d as unknown as CalculatorDefinition;

/** Catálogo de calculadoras públicas (deterministas, sin datos personales). */
export const CALCULATORS: CalculatorDefinition[] = [
  def({
    id: "autonomo-net-income",
    mcpName: "calculate_autonomo_net_income",
    title: "Ingresos netos de un autónomo",
    description:
      "Calcula el neto anual y mensual de un autónomo en España a partir de su facturación y gastos: cuota de autónomos (RETA por ingresos reales), IRPF estimado (estimación directa simplificada), retenciones y reserva mensual recomendada.",
    inputSchema: AutonomoInputSchema,
    run: calculateAutonomoNetIncome,
  }),
  def({
    id: "autonomo-social-security",
    mcpName: "calculate_autonomo_social_security",
    title: "Cuota de autónomos",
    description: "Calcula la cuota mensual de autónomos (RETA) según el sistema de cotización por ingresos reales: tramo, base de cotización, tipo y tarifa plana.",
    inputSchema: RetaInputSchema,
    run: calculateReta,
  }),
  def({
    id: "irpf",
    mcpName: "calculate_irpf",
    title: "Simulador de IRPF",
    description: "Estima la cuota anual de IRPF (renta) de un residente en España combinando rendimientos del trabajo, actividades económicas y ahorro, con escala estatal y autonómica.",
    inputSchema: IrpfInputSchema,
    run: calculateIrpf,
  }),
  def({
    id: "salary-net",
    mcpName: "calculate_salary_net",
    title: "Sueldo neto",
    description: "Calcula el sueldo neto anual y por paga de un trabajador por cuenta ajena: cotizaciones del trabajador e IRPF anual estimado.",
    inputSchema: SalaryInputSchema,
    run: calculateSalaryNet,
  }),
  def({
    id: "modelo-130",
    mcpName: "calculate_model_130",
    title: "Modelo 130",
    description: "Calcula el pago fraccionado trimestral del IRPF (modelo 130) en estimación directa, casilla a casilla, con minoración del art. 110.3.c RIRPF.",
    inputSchema: Modelo130InputSchema,
    run: calculateModelo130,
  }),
  def({
    id: "modelo-131",
    mcpName: "calculate_model_131",
    title: "Modelo 131 (pago fraccionado en módulos)",
    description:
      "Calcula el pago fraccionado trimestral del IRPF en estimación objetiva (modelo 131), casilla a casilla: 2 %, 3 % o 4 % del rendimiento neto de módulos según el personal asalariado (art. 110.1.b RIRPF), retenciones, minoración por rendimientos bajos, resultados negativos previos y plazo.",
    inputSchema: Modelo131InputSchema,
    run: calculateModelo131,
  }),
  def({
    id: "modelo-303",
    mcpName: "calculate_model_303",
    title: "Modelo 303 (IVA trimestral)",
    description: "Calcula la autoliquidación trimestral de IVA (modelo 303, régimen general): IVA repercutido por tipos, IVA soportado deducible, compensaciones y resultado.",
    inputSchema: Modelo303InputSchema,
    run: calculateModelo303,
  }),
  def({
    id: "modelo-390",
    mcpName: "calculate_model_390",
    title: "Modelo 390 (resumen anual del IVA)",
    description:
      "Calcula el resumen anual del IVA (modelo 390, régimen general) a partir de las bases del año por tipo: IVA devengado, IVA deducible, compensaciones, resultado y plazo. Opcionalmente comprueba que cuadra con los 303 presentados.",
    inputSchema: Modelo390InputSchema,
    run: calculateModelo390,
  }),
  def({
    id: "modelo-347",
    mcpName: "check_model_347",
    title: "Modelo 347 (operaciones con terceros)",
    description:
      "Comprueba si un cliente o proveedor debe incluirse en el modelo 347 (operaciones con terceras personas superiores a 3.005,06 € anuales, IVA incluido), con la clave, el desglose trimestral, los cobros en efectivo a declarar y el plazo.",
    inputSchema: Modelo347InputSchema,
    run: checkModelo347,
  }),
  def({
    id: "modelo-111",
    mcpName: "calculate_model_111",
    title: "Modelo 111 (retenciones de trabajadores y profesionales)",
    description:
      "Calcula el modelo 111 trimestral: retenciones de IRPF de nóminas y de facturas de profesionales (15 % general, 7 % de inicio de actividad), casilla a casilla, con el total a ingresar y los plazos del 111 y del resumen anual 190.",
    inputSchema: Modelo111InputSchema,
    run: calculateModelo111,
  }),
  def({
    id: "modelo-115",
    mcpName: "calculate_model_115",
    title: "Modelo 115 (retención por alquiler de local)",
    description:
      "Calcula el modelo 115 trimestral: retención del 19 % sobre la renta del alquiler de un local (sin IVA), con los supuestos sin retención (rentas hasta 900 € anuales, arrendador con actividad de alquiler, vivienda para empleados) y los plazos del 115 y del resumen anual 180.",
    inputSchema: Modelo115InputSchema,
    run: calculateModelo115,
  }),
  def({
    id: "flat-rate",
    mcpName: "check_flat_rate",
    title: "Tarifa plana de autónomos: comprobador de requisitos",
    description:
      "Comprueba si puedes acogerte a la cuota reducida por inicio de actividad (tarifa plana, art. 38 ter de la Ley 20/2007): años sin alta, familiares, discapacidad o violencia de género, segundo periodo según el SMI, y ahorro estimado frente a la cuota ordinaria.",
    inputSchema: FlatRateInputSchema,
    run: checkFlatRate,
  }),
  def({
    id: "temporary-disability",
    mcpName: "calculate_temporary_disability_benefit",
    title: "Baja de autónomo: base reguladora y prestación por incapacidad temporal",
    description:
      "Calcula la prestación por incapacidad temporal (baja médica) de un autónomo del RETA: base reguladora diaria (base de cotización del mes anterior al mes previo a la baja ÷ 30, art. 318.h LGSS), tramos (enfermedad común o accidente no laboral: nada los 3 primeros días, 60 % del día 4 al 20 y 75 % desde el 21; accidente de trabajo o enfermedad profesional: 75 % desde el día siguiente), total bruto, media mensual, carencia de 180 días y cuota de autónomos a tu cargo hasta el día 60 (art. 309.2 LGSS).",
    inputSchema: TemporaryDisabilityInputSchema,
    run: calculateTemporaryDisability,
  }),
  def({
    id: "vat",
    mcpName: "calculate_vat",
    title: "Calculadora de IVA (sumar o quitar)",
    description: "Suma el IVA a una base imponible o lo quita de un importe con IVA incluido, con los tipos vigentes en España (21 %, 10 % y 4 %): base, cuota y total.",
    inputSchema: VatInputSchema,
    run: calculateVat,
  }),
  def({
    id: "invoice",
    mcpName: "calculate_invoice",
    title: "Factura con IVA y retención de IRPF",
    description:
      "Calcula una factura de autónomo: base imponible, IVA, retención de IRPF de actividades profesionales (tipo general o reducido de inicio), total de la factura y líquido a cobrar. También al revés: desde el importe que se quiere cobrar.",
    inputSchema: InvoiceInputSchema,
    run: calculateInvoice,
  }),
  def({
    id: "dividend-tax",
    mcpName: "calculate_dividend_tax",
    title: "Impuestos sobre dividendos",
    description: "Calcula el IRPF del ahorro sobre dividendos, la retención del 19 % y el neto.",
    inputSchema: DividendInputSchema,
    run: calculateDividendTax,
  }),
  def({
    id: "corporate-tax",
    mcpName: "calculate_corporate_tax",
    title: "Impuesto sobre Sociedades",
    description: "Calcula la cuota del Impuesto sobre Sociedades según tipo de entidad (microempresa, reducida dimensión, general, nueva creación) y ejercicio.",
    inputSchema: CorporateTaxInputSchema,
    run: calculateCorporateTax,
  }),
  def({
    id: "autonomo-vs-sl",
    mcpName: "compare_autonomo_vs_sl",
    title: "Autónomo o sociedad limitada",
    description: "Compara la carga fiscal de seguir como autónomo frente a constituir una sociedad limitada, buscando el sueldo de administrador óptimo.",
    inputSchema: AutonomoVsSlInputSchema,
    run: compareAutonomoVsSl,
  }),
  def({
    id: "employee-cost",
    mcpName: "calculate_employee_cost",
    title: "Coste de contratar a un trabajador",
    description: "Calcula el coste total para la empresa de un trabajador: salario bruto más cotizaciones empresariales a la Seguridad Social.",
    inputSchema: EmployeeCostInputSchema,
    run: calculateEmployeeCost,
  }),
  def({
    id: "required-revenue",
    mcpName: "calculate_required_revenue",
    title: "Cuánto facturar para ganar lo que quieres",
    description: "Calcula cuánto debe facturar un autónomo para obtener un neto mensual objetivo después de gastos, cuota de autónomos e IRPF.",
    inputSchema: RequiredRevenueInputSchema,
    run: calculateRequiredRevenue,
  }),
  def({
    id: "tax-reserve",
    mcpName: "calculate_tax_reserve",
    title: "Cuánto reservar para Hacienda",
    description: "Calcula cuánto dinero debe apartar hoy un autónomo para IRPF e IVA pendientes según lo facturado en el año.",
    inputSchema: TaxReserveInputSchema,
    run: calculateTaxReserve,
  }),
  def({
    id: "rental-income-tax",
    mcpName: "calculate_rental_income_tax",
    title: "Impuestos por alquilar una vivienda",
    description: "Calcula el rendimiento neto de un alquiler de vivienda, la reducción aplicable (Ley 12/2023) y el IRPF adicional que genera.",
    inputSchema: RentalInputSchema,
    run: calculateRentalIncomeTax,
  }),
  def({
    id: "capital-gains-tax",
    mcpName: "calculate_capital_gains_tax",
    title: "Impuestos por ganancias patrimoniales",
    description: "Calcula el IRPF del ahorro sobre la ganancia obtenida al vender acciones, fondos, criptomonedas u otros bienes.",
    inputSchema: CapitalGainsInputSchema,
    run: calculateCapitalGainsTax,
  }),
  def({
    id: "decisiones-2027",
    mcpName: "compare_decisions_2027",
    title: "Asistente de decisiones 2027 (RDL 43/2026)",
    description:
      "Compara las decisiones fiscales de 2027 de un autónomo con sus cifras: régimen anual del IVA (hasta 85.000 €) frente a trimestral, pagos fraccionados del IRPF (19 %, exención, método de cuota), módulos frente a directa simplificada y autónomo frente a SL, con plazos y fuentes. Real Decreto-ley 43/2026 pendiente de convalidación.",
    inputSchema: Decisions2027InputSchema,
    run: calculateDecisions2027,
  }),
  def({
    id: "renta-autonomo",
    mcpName: "estimate_renta_autonomo",
    title: "Renta del autónomo (estimación del modelo 100)",
    description:
      "Estima la declaración anual del IRPF de un autónomo en estimación directa: rendimiento neto con gastos de difícil justificación, cuota, retenciones y pagos fraccionados ya hechos, y resultado a pagar o a devolver. En 2026 aplica la DA 67.ª LIRPF (RDL 43/2026, pendiente de convalidación) y da también el resultado sin ella. Sin deducciones autonómicas; planes de pensiones con el límite del art. 52 LIRPF.",
    inputSchema: RentaAutonomoInputSchema,
    run: calculateRentaAutonomo,
  }),
  def({
    id: "amortization",
    mcpName: "calculate_amortization",
    title: "Amortización de un bien: cuánto deduces este año y los siguientes",
    description:
      "Calcula el cuadro de amortización de bienes del inmovilizado de un autónomo (ordenador, mobiliario, vehículo, maquinaria) en estimación directa simplificada o normal: tabla oficial de coeficientes, prorrateo por días desde la puesta en funcionamiento, libertad de amortización de elementos nuevos de hasta 300 € (límite de 25.000 € al año), coeficiente ×2 de empresas de reducida dimensión y afectación parcial a la actividad. Devuelve año a año lo que se deduce y lo que queda pendiente.",
    inputSchema: AmortizationInputSchema,
    run: calculateAmortization,
  }),
  def({
    id: "tax-calendar",
    mcpName: "get_tax_calendar",
    title: "Calendario fiscal",
    description: "Devuelve los plazos de presentación de impuestos de un año para un autónomo o sociedad según sus obligaciones (303, 130, 111, 115, 349, 390, 190, 180, 347, renta).",
    inputSchema: CalendarInputSchema,
    run: buildCalendar,
  }),
];

export function getCalculator(idOrMcpName: string): CalculatorDefinition | undefined {
  return CALCULATORS.find((c) => c.id === idOrMcpName || c.mcpName === idOrMcpName);
}
