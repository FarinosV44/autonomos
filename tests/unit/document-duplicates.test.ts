/** Duplicados de un documento leído: exacto por datos (NIF, número, fecha y total) y casi duplicado (±3 días). */
import { describe, expect, it } from "vitest";
import { findDuplicates, type DuplicateCandidate } from "@/lib/documents/duplicates";

const target = { issuerTaxId: "B12345674", issuerName: "Papelería Ejemplo SL", number: "F-2026/0001", date: "2026-11-15", totalCents: 12100 };
const cand = (o: Partial<DuplicateCandidate>): DuplicateCandidate => ({ id: "x", kind: "invoice", ...target, ...o });

describe("findDuplicates", () => {
  it("exacto: mismo NIF (con o sin prefijo ES), número (sin separadores), fecha y total", () => {
    expect(findDuplicates(target, [cand({ id: "a", issuerTaxId: "ESB12345674", number: "F2026-0001" })])).toEqual([{ id: "a", kind: "invoice", match: "exact" }]);
  });

  it("casi duplicado: mismo emisor y total con fechas a tres días o menos", () => {
    expect(findDuplicates(target, [cand({ id: "b", number: "F-2026/0002", date: "2026-11-18", kind: "document" })])).toEqual([{ id: "b", kind: "document", match: "near" }]);
    expect(findDuplicates(target, [cand({ id: "c", number: null, date: "2026-11-12" })])).toEqual([{ id: "c", kind: "invoice", match: "near" }]);
  });

  it("no es duplicado: a cuatro días, otro total u otro emisor", () => {
    expect(findDuplicates(target, [cand({ date: "2026-11-19" }), cand({ totalCents: 12000 }), cand({ issuerTaxId: "A58818501" })])).toEqual([]);
  });

  it("ticket sin NIF: se compara el nombre normalizado (sin acentos, mayúsculas ni forma jurídica)", () => {
    const t = { ...target, issuerTaxId: null, number: null, issuerName: "PAPELERÍA EJEMPLO, S.L." };
    expect(findDuplicates(t, [cand({ id: "d", issuerTaxId: null, issuerName: "Papeleria Ejemplo SL", number: null })])).toEqual([{ id: "d", kind: "invoice", match: "near" }]);
    expect(findDuplicates(t, [cand({ issuerTaxId: null, issuerName: "Otra tienda", number: null })])).toEqual([]);
  });

  it("sin total o sin fecha no se busca", () => {
    expect(findDuplicates({ ...target, totalCents: null }, [cand({})])).toEqual([]);
    expect(findDuplicates({ ...target, date: null }, [cand({})])).toEqual([]);
  });

  it("los exactos van primero", () => {
    const r = findDuplicates(target, [cand({ id: "near", number: "X", date: "2026-11-16" }), cand({ id: "exact" })]);
    expect(r.map((m) => m.id)).toEqual(["exact", "near"]);
  });
});
