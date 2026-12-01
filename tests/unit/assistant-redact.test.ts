/**
 * Minimización antes de enviar texto al proveedor de IA: identificadores con los separadores y agrupaciones habituales
 * (revisión de seguridad) y falsos positivos razonables (importes, fechas, años) que deben quedar intactos.
 */
import { describe, expect, it } from "vitest";
import { redactPersonalData } from "@/lib/assistant/redact";

const hidden = (s: string) => redactPersonalData(`antes ${s} después`);

describe("redactPersonalData", () => {
  it.each([
    ["+34612345678", "[teléfono oculto]"],
    ["0034612345678", "[teléfono oculto]"],
    ["+34 612 345 678", "[teléfono oculto]"],
    ["612-345-678", "[teléfono oculto]"],
    ["612.345.678", "[teléfono oculto]"],
    ["612 34 56 78", "[teléfono oculto]"],
    ["12345678 Z", "[DNI/NIF oculto]"],
    ["12.345.678-Z", "[DNI/NIF oculto]"],
    ["12345678z", "[DNI/NIF oculto]"],
    ["X 1234567 L", "[DNI/NIF oculto]"],
    ["y-1234567-x", "[DNI/NIF oculto]"],
    ["b12345678", "[DNI/NIF oculto]"],
    ["B 12345678", "[DNI/NIF oculto]"],
    ["B-1234567-J", "[DNI/NIF oculto]"],
    ["ES91 2100 0418 45 0200051332", "[IBAN oculto]"],
    ["es91-2100-0418-4502-0005-1332", "[IBAN oculto]"],
    ["DE89 3704 0044 0532 0130 00", "[IBAN oculto]"],
    ["2100 0418 45 0200051332", "[cuenta bancaria oculta]"],
    ["2100.0418.45.0200051332", "[cuenta bancaria oculta]"],
    ["21000418450200051332", "[cuenta bancaria oculta]"],
    ["ana.perez@example.com", "[correo oculto]"],
  ])("oculta %s", (input, label) => {
    const r = hidden(input);
    expect(r).toEqual({ text: `antes ${label} después`, redacted: true });
  });

  it.each([
    "6.000 €",
    "1.234,56 €",
    "1.600.000 €",
    "la base es 60.000 y el tipo 15",
    "facturé 12345678 y cobré",
    "pagué 12345678 de IVA",
    "el 15/03/2026",
    "el 2026-03-20",
    "30.01.2026",
    "ejercicio 2025, modelo 303 y 130",
    "C.P. 46001",
    "IVA del 21 %",
  ])("deja intacto %s", (input) => {
    expect(redactPersonalData(input)).toEqual({ text: input, redacted: false });
  });

  it("es determinista (el historial reenviado no cambia y la caché sigue sirviendo)", () => {
    const text = "Mi móvil es 612 345 678 y mi NIE X 1234567 L";
    expect(redactPersonalData(text)).toEqual(redactPersonalData(text));
    expect(redactPersonalData(redactPersonalData(text).text).redacted).toBe(false);
  });
});
