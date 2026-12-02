import { z } from "zod";
import { REGIONS, SUPPORTED_YEARS, type FiscalYear, type Region } from "./types";

export const FiscalYearSchema = z
  .union(SUPPORTED_YEARS.map((y) => z.literal(y)) as unknown as [z.ZodLiteral<FiscalYear>, z.ZodLiteral<FiscalYear>, z.ZodLiteral<FiscalYear>])
  .default(2026)
  .describe("Ejercicio fiscal (2025, 2026 o 2027; el 2027 es provisional: usa parámetros de 2026 hasta que se publiquen los nuevos)");

export const RegionSchema = z
  .enum(Object.keys(REGIONS) as [Region, ...Region[]])
  .default("otra")
  .describe("Comunidad autónoma de residencia: madrid, cataluna, valencia, andalucia u otra");

/** Importe monetario no negativo en euros, con tope de cordura. */
export const MoneySchema = z.number().min(0).max(100_000_000);
