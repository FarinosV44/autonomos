import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { loadAllInvoices } from "@/server/account";
import { keysetAfter } from "@/server/keyset";

type Call = [string, ...unknown[]];

function fakeSupabase(pages: Record<string, unknown>[][]) {
  const queries: Call[][] = [];
  let page = 0;
  const client = {
    from(table: string) {
      const calls: Call[] = [["from", table]];
      queries.push(calls);
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq", "or", "order", "limit", "range"]) q[m] = (...a: unknown[]) => (calls.push([m, ...a]), q);
      q.returns = () => q;
      q.then = (resolve: (v: unknown) => void) => resolve({ data: pages[page++] ?? [], error: null });
      return q;
    },
  };
  return { client: client as unknown as SupabaseClient, queries };
}

const UID = "11111111-1111-4111-8111-111111111111";
const row = (k: number, date = "2026-02-01") => ({ id: `00000000-0000-4000-8000-${String(k).padStart(12, "0")}`, issue_date: date });
const pages = (n: number) => Array.from({ length: Math.ceil(n / 500) }, (_, p) => Array.from({ length: Math.min(500, n - p * 500) }, (_, k) => row(p * 500 + k + 1)));
const has = (calls: Call[], ...e: unknown[]) => calls.some((c) => JSON.stringify(c) === JSON.stringify(e));

describe("carga de todas las facturas de la cuenta", () => {
  it("filtra por owner_id y pagina por clave descendente, sin OFFSET", async () => {
    const { client, queries } = fakeSupabase([pages(500)[0], [row(501, "2026-01-01")]]);
    const r = await loadAllInvoices(client, UID);
    expect(r).toMatchObject({ truncated: false });
    expect(r.invoices).toHaveLength(501);
    expect(has(queries[0], "eq", "owner_id", UID)).toBe(true);
    expect(has(queries[1], "eq", "owner_id", UID)).toBe(true);
    expect(has(queries[1], "or", `issue_date.lt.2026-02-01,and(issue_date.eq.2026-02-01,id.gt.${row(500).id})`)).toBe(true);
    expect(queries.flat().some((c) => c[0] === "range")).toBe(false);
  });

  it("con exactamente 20 000 facturas no marca truncado; con una más, sí y avisa", async () => {
    const exact = await loadAllInvoices(fakeSupabase(pages(20_000)).client, UID);
    expect(exact).toMatchObject({ truncated: false });
    expect(exact.invoices).toHaveLength(20_000);
    const over = await loadAllInvoices(fakeSupabase([...pages(20_000), [row(20_001)]]).client, UID);
    expect(over.truncated).toBe(true);
    expect(over.invoices).toHaveLength(20_000);
  });
});

describe("filtro de paginación por clave", () => {
  it("rechaza valores que no sean fecha y uuid (se interpolan en un filtro de PostgREST)", () => {
    expect(() => keysetAfter({ issue_date: "2026-01-01", id: "x),or(a.eq.1" }, "asc")).toThrow();
    expect(() => keysetAfter({ issue_date: "2026-01-01),or(a.eq.1", id: row(1).id }, "desc")).toThrow();
  });
});
