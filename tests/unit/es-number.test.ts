import { describe, expect, it } from "vitest";
import { parseEsNumber } from "@/lib/es-number";

describe("parseEsNumber", () => {
  it.each([
    ["1.234,56", 1234.56],
    ["1234,56", 1234.56],
    ["1.234", 1234],
    ["36.000", 36000],
    ["1.234.567,8", 1234567.8],
    ["12.5", 12.5],
    ["1234", 1234],
    ["-50,00 €", -50],
    [" 2 000 ", 2000],
    ["0.500", 0.5],
  ])("%s → %d", (raw, n) => expect(parseEsNumber(raw)).toBe(n));

  it.each(["", "abc", "1,2,3", "12.34.5", "1.23,4.5", "1e5"])("rechaza %j", (raw) => expect(parseEsNumber(raw)).toBeNull());
});
