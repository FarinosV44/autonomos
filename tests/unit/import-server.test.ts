import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { invoiceKey } from "@/lib/import";
import type { ValidatedInvoice } from "@/lib/invoice-row";
import { insertInvoices, loadExistingKeys } from "@/server/import";

const inv = (number: string): ValidatedInvoice => ({
  direction: "issued", issue_date: "2026-03-01", number, counterparty_name: "A", counterparty_tax_id: "B1", concept: null,
  base_cents: 10000, vat_rate: 21, withholding_rate: 0, category: null, deductibility: "not_applicable", deductible_share: null,
});

/** Cliente falso: `insert` falla con 23505 si alguna fila repite un número ya guardado (como el índice único). */
function fakeInsertClient(existing: string[] = [], failWith?: string) {
  const stored = new Set(existing);
  const calls: Array<Array<{ number: string | null; owner_id: string }>> = [];
  const client = {
    from: () => ({
      insert: async (rows: Array<{ number: string; owner_id: string }> | { number: string; owner_id: string }) => {
        const list = Array.isArray(rows) ? rows : [rows];
        calls.push(list);
        if (failWith) return { error: { code: failWith } };
        if (list.some((r) => stored.has(r.number)) || new Set(list.map((r) => r.number)).size !== list.length) {
          // Un lote con un duplicado se rechaza entero, como en Postgres.
          const seen = new Set(stored);
          const dup = list.some((r) => (seen.has(r.number) ? true : (seen.add(r.number), false)));
          if (dup) return { error: { code: "23505" } };
        }
        for (const r of list) stored.add(r.number);
        return { error: null };
      },
    }),
  };
  return { client: client as unknown as SupabaseClient, calls, stored };
}

describe("importador: inserción", () => {
  it("inserta por lotes de 100 con el titular de la sesión en cada fila", async () => {
    const { client, calls } = fakeInsertClient();
    const out = await insertInvoices(client, "user-1", Array.from({ length: 250 }, (_, i) => inv(`F-${i}`)));
    expect(out).toEqual({ inserted: 250, duplicates: 0 });
    expect(calls.map((c) => c.length)).toEqual([100, 100, 50]);
    expect(calls.flat().every((r) => r.owner_id === "user-1")).toBe(true);
  });

  it("si un lote tiene un duplicado, guarda las demás filas una a una y cuenta el duplicado", async () => {
    const { client, stored } = fakeInsertClient(["F-2"]);
    const out = await insertInvoices(client, "u", [inv("F-1"), inv("F-2"), inv("F-3")]);
    expect(out).toEqual({ inserted: 2, duplicates: 1 });
    expect([...stored].sort()).toEqual(["F-1", "F-2", "F-3"]);
  });

  it("cualquier otro error de base de datos aborta con un mensaje sin detalles internos", async () => {
    const { client } = fakeInsertClient([], "42501");
    await expect(insertInvoices(client, "u", [inv("F-1")])).rejects.toThrow("No se ha podido guardar el lote de facturas");
  });
});

describe("importador: duplicados contra lo registrado", () => {
  function fakeSelectClient(pages: Array<Array<Record<string, unknown>>>, filters: string[] = []) {
    let page = 0;
    const builder: Record<string, unknown> = {};
    for (const m of ["select", "eq", "neq", "gte", "lte", "order", "range"]) {
      builder[m] = (...args: unknown[]) => {
        filters.push(`${m}:${args.map(String).join(",")}`);
        return builder;
      };
    }
    builder.returns = async () => ({ data: pages[page++] ?? [], error: null });
    return { from: () => builder } as unknown as SupabaseClient;
  }

  const row = (n: string, extra: Record<string, unknown> = {}) => ({ direction: "issued", number: n, issue_date: "2026-03-01", counterparty_tax_id: "B1", counterparty_name: "A", base_cents: "10000", vat_rate: "21.00", ...extra });

  it("construye las claves con la misma función que las filas del archivo, también con importes en texto (numeric)", async () => {
    const keys = await loadExistingKeys(fakeSelectClient([[row("F-1")]]), "u", { min: "2026-01-01", max: "2026-12-31" });
    expect(keys.has(invoiceKey({ ...inv("F-1"), counterparty_tax_id: "B1" }))).toBe(true);
    expect(keys.has(invoiceKey({ ...inv("F-2"), counterparty_tax_id: "B1" }))).toBe(false);
  });

  it("filtra por titular, excluye anuladas y limita al rango de fechas del archivo", async () => {
    const filters: string[] = [];
    await loadExistingKeys(fakeSelectClient([[]], filters), "user-9", { min: "2026-01-01", max: "2026-03-31" });
    expect(filters).toEqual(expect.arrayContaining(["eq:owner_id,user-9", "neq:status,void", "gte:issue_date,2026-01-01", "lte:issue_date,2026-03-31"]));
  });

  it("recorre varias páginas hasta una incompleta", async () => {
    const full = Array.from({ length: 500 }, (_, i) => row(`F-${i}`));
    const keys = await loadExistingKeys(fakeSelectClient([full, [row("ultima")]]), "u", { min: "2026-01-01", max: "2026-12-31" });
    expect(keys.size).toBe(501);
  });
});
