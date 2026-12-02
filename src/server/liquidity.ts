import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { calculateLiquidity, type CalculationResult, type LiquidityResult } from "@cuadra/tax-engine";
import { MAX_BALANCE_CENTS } from "@/lib/balance-input";
import type { summarize } from "./account";

/** Saldo de cuenta que el cliente ha indicado a mano (tabla `account_balances`, migración 20261201001600). */
export interface BalanceRow {
  balanceCents: number;
  /** aaaa-mm-dd */
  balanceDate: string;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Una fila mal formada o de fecha futura se descarta (el panel sigue sin el bloque de liquidez, nunca da error). */
export function parseBalanceRow(row: unknown, todayIso: string): BalanceRow | null {
  if (!row || typeof row !== "object") return null;
  const r = row as { balance_cents?: unknown; balance_date?: unknown };
  const cents = Number(r.balance_cents);
  const date = typeof r.balance_date === "string" ? r.balance_date : "";
  if (!Number.isSafeInteger(cents) || Math.abs(cents) > MAX_BALANCE_CENTS) return null;
  if (!ISO_DATE.test(date) || date > todayIso) return null;
  return { balanceCents: cents, balanceDate: date };
}

/** Último saldo indicado por el titular (cliente de SESIÓN: RLS + filtro owner_id). Sin la tabla o con un fallo: null. */
export async function loadLatestBalance(supabase: SupabaseClient, userId: string, todayIso: string): Promise<BalanceRow | null> {
  const { data, error } = await supabase.from("account_balances").select("balance_cents,balance_date").eq("owner_id", userId).order("balance_date", { ascending: false }).limit(1);
  if (error || !data || data.length === 0) return null;
  return parseBalanceRow(data[0], todayIso);
}

const MAX_EUR = 100_000_000;
const clamp = (n: number, lo: number, hi: number) => (Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : 0);

/**
 * Compara el saldo indicado con la reserva fiscal y los pagos pendientes del resumen. El cálculo es del motor
 * (`calculateLiquidity`); aquí solo se pasan sus entradas. Sin saldo (o con una entrada que el motor rechaza) devuelve null.
 */
export function buildLiquidity(s: Pick<ReturnType<typeof summarize>, "year" | "today" | "moneySplit" | "pending" | "profitYtd" | "socialSecurityMonthlyFee">, balance: BalanceRow | null): CalculationResult<LiquidityResult> | null {
  if (!balance) return null;
  const split = s.moneySplit.result;
  try {
    return calculateLiquidity({
      fiscalYear: s.year,
      balance: balance.balanceCents / 100,
      balanceDate: balance.balanceDate,
      today: s.today,
      haciendaTotal: clamp(split.haciendaTotal, 0, MAX_EUR),
      pendingWithholdings: clamp(s.pending.payables.pendingWithholdingCents / 100, 0, MAX_EUR),
      pendingPayables: clamp(s.pending.payables.pendingTotalCents / 100, 0, MAX_EUR),
      pendingReceivables: clamp(s.pending.receivables.pendingTotalCents / 100, 0, MAX_EUR),
      socialSecurityMonthlyFee: clamp(s.socialSecurityMonthlyFee, 0, MAX_EUR),
      profitYtd: clamp(s.profitYtd, -MAX_EUR, MAX_EUR),
      cashEstimate: clamp(split.cashEstimate, -MAX_EUR, MAX_EUR),
    });
  } catch {
    return null;
  }
}
