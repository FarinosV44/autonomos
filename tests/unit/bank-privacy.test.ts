/**
 * Privacidad de la conciliación: lo que se guarda de un extracto no debe permitir recuperar el número de cuenta.
 *  - La huella de deduplicación se calcula con la entidad y las 4 últimas cifras, no con la cuenta completa (si no, quien viera
 *    la fila podría probar las cifras que faltan por fuerza bruta hasta dar con la huella).
 *  - El nombre del archivo (que muchos bancos titulan con el IBAN) se guarda con los IBAN y las cifras largas enmascarados.
 * Ficheros SINTÉTICOS: la cuenta de pruebas es 9999 0001 0123456789 y el IBAN de ejemplo, el de la documentación.
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { analyseBankFile } from "@/lib/bank";
import { safeFileName } from "@/lib/bank/file-name";
import { hashMovements } from "@/lib/bank/hash";

const n43 = fs.readFileSync(path.resolve(import.meta.dirname, "../fixtures/bank/extracto-sintetico.n43")).toString("latin1").replace(/\r?\n/g, "\r\n");

function hashesOf(text: string) {
  const r = analyseBankFile(text);
  if (!r.ok) throw new Error(r.error);
  return { account: r.accounts[0], hashes: hashMovements(r.accounts[0].movements, r.accounts[0].key) };
}

describe("huella de deduplicación", () => {
  it("no depende de las cifras intermedias de la cuenta: solo de la entidad y las 4 últimas", () => {
    const base = hashesOf(n43);
    // Misma entidad (9999) y mismas 4 últimas (6789); cambian la oficina y las cifras intermedias (en los registros 11 y 33).
    const other = hashesOf(n43.split("999900010123456789").join("999977770999996789"));
    expect(other.hashes).toEqual(base.hashes);
    // Otra entidad o otras 4 últimas: otra huella.
    expect(hashesOf(n43.split("999900010123456789").join("123400010123456789")).hashes).not.toEqual(base.hashes);
    expect(hashesOf(n43.split("999900010123456789").join("999900010123450000")).hashes).not.toEqual(base.hashes);
  });

  it("la clave que sale del lector no contiene la cuenta completa", () => {
    const { account } = hashesOf(n43);
    expect(account.key).toBe("99996789");
    expect(account.key).not.toContain("012345");
    expect(account.label).toBe("···· 6789");
  });

});

describe("nombre de archivo guardado", () => {
  it("enmascara un IBAN español pegado al nombre y deja las 4 últimas cifras", () => {
    expect(safeFileName("ES9121000418450200051332.n43")).toBe("····1332.n43");
  });

  it("enmascara el IBAN con espacios o guiones y en minúsculas", () => {
    expect(safeFileName("extracto ES91 2100 0418 4502 0005 1332 nov.csv")).toBe("extracto ····1332 nov.csv");
    expect(safeFileName("mov_es91-2100-0418-4502-0005-1332.csv")).toBe("mov_····1332.csv");
  });

  it("enmascara cualquier tirada de 8 o más cifras y no toca las más cortas", () => {
    expect(safeFileName("cuenta_01234567890123456789.csv")).toBe("cuenta_····6789.csv");
    expect(safeFileName("12345678.csv")).toBe("····5678.csv");
    expect(safeFileName("extracto-2026-11-30.csv")).toBe("extracto-2026-11-30.csv");
    expect(safeFileName("1234567.csv")).toBe("1234567.csv");
  });

  it("sigue quitando la ruta y los caracteres de control, y recorta a 120", () => {
    expect(safeFileName("C:\\Users\\yo\\banco\u0007\\octubre.csv")).toBe("octubre.csv");
    expect(safeFileName("/tmp/a/b/extracto.n43")).toBe("extracto.n43");
    expect(safeFileName("")).toBe("extracto");
    expect(safeFileName("x".repeat(300)).length).toBe(120);
  });

  it("el resultado nunca contiene una tirada de 8 cifras ni un IBAN", () => {
    for (const name of ["ES9121000418450200051332", "a99999999999z", "ES91 2100 0418 4502 0005 1332", "12345678-12345678"]) {
      const out = safeFileName(name);
      expect(out).not.toMatch(/\d{8}/);
      expect(out).not.toMatch(/ES\d{2}/i);
    }
  });
});
