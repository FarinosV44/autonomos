import Decimal from "decimal.js";

/**
 * Aritmética monetaria del motor. Nunca usamos `number` para operar importes:
 * todo pasa por Decimal y solo se redondea a céntimos al presentar resultados.
 */
export const D = Decimal.clone({ precision: 34, rounding: Decimal.ROUND_HALF_UP });
export type Dec = InstanceType<typeof D>;
export type Num = Dec | number | string;

export const ZERO = new D(0);

export function d(v: Num): Dec {
  return v instanceof D ? v : new D(v);
}

/** Redondeo a céntimos (half-up, criterio habitual en autoliquidaciones). */
export function cents(v: Num): Dec {
  return d(v).toDecimalPlaces(2, D.ROUND_HALF_UP);
}

/** Importe en euros como número con dos decimales, solo para salida/serialización. */
export function eur(v: Num): number {
  return cents(v).toNumber();
}

export function max(a: Num, b: Num): Dec {
  return D.max(d(a), d(b));
}

export function min(a: Num, b: Num): Dec {
  return D.min(d(a), d(b));
}

export function clampZero(v: Num): Dec {
  return max(v, 0);
}

export function pct(rate: Num): Dec {
  return d(rate).div(100);
}

export function sum(values: Num[]): Dec {
  return values.reduce<Dec>((acc, v) => acc.plus(d(v)), ZERO);
}

const esFmt = new Intl.NumberFormat("es-ES", { useGrouping: "always", minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Importe en formato español para textos de avisos (3.005,06), siempre con separador de miles. */
export function esAmount(v: Num): string {
  return esFmt.format(eur(v));
}

/** Tipo o porcentaje en formato español para textos (2,8; 0,9). */
export function esRate(v: Num): string {
  return d(v).toString().replace(".", ",");
}

/** Porcentaje (0-100) con dos decimales para salida. */
export function ratio(part: Num, total: Num): number {
  const t = d(total);
  if (t.isZero()) return 0;
  return d(part).div(t).times(100).toDecimalPlaces(2, D.ROUND_HALF_UP).toNumber();
}
