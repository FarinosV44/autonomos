import { createHash } from "node:crypto";
import { normaliseText } from "./text";
import type { BankMovementInput } from "./types";

/**
 * Huella de cada movimiento para no guardarlo dos veces si se sube un extracto que se solapa con otro. Es el SHA-256 de
 * fecha de operación, fecha valor, importe, concepto normalizado y clave de cuenta (en la Norma 43, la entidad y las 4 últimas
 * cifras: la cuenta completa permitiría recuperarla por fuerza bruta a quien viera la fila; vacía en un CSV), más el
 * ORDINAL entre los movimientos idénticos del mismo archivo: dos cafés de 3,50 € el mismo día son dos movimientos (ordinales
 * 0 y 1), pero volver a subir el mismo archivo reproduce las mismas huellas.
 * Limitación conocida: dos cuentas distintas en CSV con un movimiento idéntico comparten huella (no se distingue la cuenta).
 */
export function hashMovements(movements: readonly BankMovementInput[], accountKey: string): string[] {
  const seen = new Map<string, number>();
  return movements.map((m) => {
    const base = [m.bookingDate, m.valueDate, String(m.amountCents), normaliseText(m.concept), accountKey].join("|");
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    return createHash("sha256").update(`${base}|${n}`).digest("hex");
  });
}
