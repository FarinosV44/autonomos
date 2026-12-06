import { calculateAutonomoNetIncome, type Region } from "@cuadra/tax-engine";

/**
 * Reparto de lo que cobra un autónomo (pieza central de la portada). Usa el motor fiscal real.
 * Se calcula en el servidor para el HTML inicial y, si la persona mueve el control, se carga en el navegador
 * con `import()` dinámico: así el motor (decimal.js) no entra en el JS inicial de la portada.
 * Los componentes de cliente solo deben importar de aquí con `import type` o con `import()`.
 */
export type { Region };

export interface InvoiceSplitAmounts {
  /** Cobrado con IVA. */
  collected: number;
  tuyo: number;
  gastos: number;
  ss: number;
  irpf: number;
  iva: number;
}

export const SPLIT_DEFAULT = { monthly: 3000, region: "madrid" as Region };

export function computeInvoiceSplit(monthly: number, region: Region): InvoiceSplitAmounts {
  const expensesMonthly = Math.round(monthly * 0.1);
  const r = calculateAutonomoNetIncome({ annualRevenue: monthly * 12, annualExpenses: expensesMonthly * 12, region }).result;
  const vat = monthly * 0.21;
  return {
    collected: monthly + vat,
    // Mismo neto que la calculadora de autónomos (evita diferencias de redondeo entre páginas).
    tuyo: Math.max(0, r.netIncomeMonthly),
    gastos: expensesMonthly,
    ss: r.socialSecurityMonthly,
    irpf: r.irpfAnnual / 12,
    iva: vat,
  };
}
