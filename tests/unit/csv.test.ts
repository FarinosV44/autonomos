import { describe, expect, it } from "vitest";
import { CSV_BOM, cents, csvCents, csvDate, csvPercent, csvText, date, percent, text, toCsv } from "@/lib/csv";

describe("serializador CSV", () => {
  it("céntimos → coma decimal sin separador de miles, con signo", () => {
    expect(csvCents(123456)).toBe("1234,56");
    expect(csvCents(5)).toBe("0,05");
    expect(csvCents(0)).toBe("0,00");
    expect(csvCents(-1250)).toBe("-12,50");
    expect(csvCents(-5)).toBe("-0,05");
    expect(csvCents(null)).toBe("");
    expect(() => csvCents(1.5)).toThrow();
    expect(() => csvCents(Number.NaN)).toThrow();
  });

  it("porcentajes y fechas", () => {
    expect(csvPercent(21)).toBe("21,00");
    expect(csvPercent(7.5)).toBe("7,50");
    expect(csvDate("2026-03-09")).toBe("09/03/2026");
    expect(csvDate(null)).toBe("");
    expect(() => csvDate("09/03/2026")).toThrow();
  });

  it("cita las celdas con separador, comillas o saltos de línea", () => {
    expect(csvText("a;b")).toBe('"a;b"');
    expect(csvText('di "hola"')).toBe('"di ""hola"""');
    expect(csvText("l1\nl2")).toBe('"l1\nl2"');
    expect(csvText("Gómez, Ñandú")).toBe("\"Gómez, Ñandú\""); // la coma también se cita
    expect(csvText("a\tb")).toBe("\"a\tb\""); // y el tabulador
    expect(csvText("Ñandú")).toBe("Ñandú");
    expect(csvText(null)).toBe("");
  });

  describe("inyección de fórmulas", () => {
    for (const bad of ["=1+1", "+34600000000", "-2+3", "@SUM(A1)", "\tcmd", "\r=cmd", '=HYPERLINK("http://x","y")', "=cmd|' /C calc'!A0"]) {
      it(`neutraliza ${JSON.stringify(bad)}`, () => {
        const out = csvText(bad);
        const raw = out.startsWith('"') ? out.slice(1, -1).replace(/""/g, '"') : out;
        expect(raw.startsWith("'")).toBe(true);
        expect(raw.slice(1)).toBe(bad);
      });
    }
    it("una fórmula tras una coma o un tabulador queda dentro de un campo entrecomillado", () => {
      expect(csvText("x,=1+1")).toBe("\"x,=1+1\"");
      expect(csvText("x\t=cmd|a")).toBe("\"x\t=cmd|a\"");
      expect(csvText(",=1+1")).toBe("\",=1+1\"");
      expect(csvText("\t=cmd")).toBe("\"'\t=cmd\""); // empieza por tabulador: prefijo y comillas
    });
    it("no altera texto normal ni el que solo contiene el símbolo en medio", () => {
      expect(csvText("Pago a=b")).toBe("Pago a=b");
      expect(csvText("Ana-María")).toBe("Ana-María");
      expect(csvText("'ya con comilla")).toBe("'ya con comilla");
    });
    it("un número negativo es un número, no se prefija", () => {
      expect(toCsv(["Importe"], [[cents(-1250)]])).toBe(`${CSV_BOM}Importe\r\n-12,50\r\n`);
    });
  });

  it("documento: BOM, ';', CRLF y salto final", () => {
    const out = toCsv(["A", "B", "C", "D"], [[text("x"), cents(100), percent(21), date("2026-01-02")]]);
    expect(out.charCodeAt(0)).toBe(0xfeff);
    expect(out).toBe(`${CSV_BOM}A;B;C;D\r\nx;1,00;21,00;02/01/2026\r\n`);
  });

  it("rechaza filas con distinto número de columnas", () => {
    expect(() => toCsv(["A", "B"], [[text("x")]])).toThrow();
  });
});
