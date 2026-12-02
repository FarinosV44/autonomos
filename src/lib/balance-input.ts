import { z } from "zod";
import { parseEsNumber } from "@/lib/es-number";

/** Tope de la base de datos y del motor: 100 M€ en céntimos. */
export const MAX_BALANCE_CENTS = 10_000_000_000;

export type BalanceErrors = { balance?: string; balance_date?: string };

/** Importe del saldo: formato español, con signo, a lo sumo dos decimales y dentro del tope del motor (100 M€). */
const BalanceField = z.string({ error: "Indica el saldo de tu cuenta." }).transform((v, ctx) => {
  const n = parseEsNumber(v);
  if (n === null || Math.abs(n * 100 - Math.round(n * 100)) > 1e-6 || Math.abs(Math.round(n * 100)) > MAX_BALANCE_CENTS) {
    ctx.addIssue({ code: "custom", message: "Escribe un importe válido, por ejemplo 3.450,20 (o con signo menos si la cuenta está en descubierto)." });
    return z.NEVER;
  }
  return Math.round(n * 100);
});

/** El saldo y su fecha: la fecha por defecto es hoy (Madrid) y no puede ser futura ni anterior al año 2000. */
export function parseBalanceForm(raw: Record<string, FormDataEntryValue>, todayIso: string): { ok: true; cents: number; date: string } | { ok: false; errors: BalanceErrors } {
  const errors: BalanceErrors = {};
  const balance = BalanceField.safeParse(typeof raw.balance === "string" ? raw.balance : undefined);
  if (!balance.success) errors.balance = balance.error.issues[0]?.message ?? "Indica el saldo de tu cuenta.";
  const dateRaw = typeof raw.balance_date === "string" && raw.balance_date !== "" ? raw.balance_date : todayIso;
  const date = z.iso.date().safeParse(dateRaw);
  if (!date.success) errors.balance_date = "La fecha no es válida.";
  else if (date.data > todayIso) errors.balance_date = "La fecha del saldo no puede ser futura.";
  else if (date.data < "2000-01-01") errors.balance_date = "La fecha del saldo es demasiado antigua.";
  if (!balance.success || !date.success || errors.balance_date) return { ok: false, errors };
  return { ok: true, cents: balance.data, date: date.data };
}
