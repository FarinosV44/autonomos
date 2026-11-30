/**
 * Punto de entrada público del motor fiscal. Web, API REST y servidor MCP importan
 * SOLO desde aquí: así un mismo cálculo da el mismo resultado en cualquier canal.
 */
import type { z } from "zod";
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
import { EmployeeCostInputSchema, SalaryInputSchema, calculateEmployeeCost, calculateSalaryNet } from "./modules/employment";
import { IrpfInputSchema, calculateIrpf } from "./modules/irpf";
import { Modelo130InputSchema, Modelo303InputSchema, calculateModelo130, calculateModelo303 } from "./modules/modelos";
import {
  CapitalGainsInputSchema,
  RentalInputSchema,
  TaxReserveInputSchema,
  calculateCapitalGainsTax,
  calculateRentalIncomeTax,
  calculateTaxReserve,
} from "./modules/personal";
import { RetaInputSchema, calculateReta } from "./modules/reta";

export * from "./types";
export * from "./money";
export { ENGINE_VERSION, rulesetVersion, canonicalJson } from "./core";
export { getParams, listParamSets } from "./params";
export type { TaxParameters } from "./params";
export { SOURCES } from "./sources";
export * from "./modules/autonomo";
export * from "./modules/calendar";
export * from "./modules/company";
export * from "./modules/employment";
export * from "./modules/irpf";
export * from "./modules/modelos";
export * from "./modules/personal";
export * from "./modules/reta";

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
    id: "modelo-303",
    mcpName: "calculate_model_303",
    title: "Modelo 303 (IVA trimestral)",
    description: "Calcula la autoliquidación trimestral de IVA (modelo 303, régimen general): IVA repercutido por tipos, IVA soportado deducible, compensaciones y resultado.",
    inputSchema: Modelo303InputSchema,
    run: calculateModelo303,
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
