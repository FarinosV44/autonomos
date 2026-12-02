import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { LedgerTooLargeError, MAX_LEDGER_INVOICES, loadLedger, loadLedgerInvoices } from "@/server/ledger";

type Call = [string, ...unknown[]];

/** Constructor de consultas falso: registra cada llamada y devuelve las páginas que se le indiquen. */
function fakeSupabase(pages: Record<string, unknown>[][], others: Record<string, unknown> = {}) {
  const queries: Call[][] = [];
  let page = 0;
  const client = {
    from(table: string) {
      const calls: Call[] = [["from", table]];
      queries.push(calls);
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq", "gte", "lte", "or", "order", "limit", "in"]) {
        q[m] = (...args: unknown[]) => (calls.push([m, ...args]), q);
      }
      q.returns = () => q;
      // Las demás tablas (perfil, bienes amortizables, estado de facturas) responden con lo indicado, o vacío.
      q.maybeSingle = () => Promise.resolve({ data: others[table] ?? null, error: null });
      q.then = (resolve: (v: unknown) => void) => {
        if (table === "fixed_assets" || table === "profiles") return resolve({ data: others[table] ?? [], error: null });
        if (table === "invoices" && calls.some((c) => c[0] === "in")) return resolve({ data: others.invoice_status ?? [], error: null });
        return resolve({ data: pages[page++] ?? [], error: null });
      };
      return q;
    },
  };
  return { client: client as unknown as SupabaseClient, queries };
}

const UID = "11111111-1111-4111-8111-111111111111";
const row = (k: number, date = "2026-02-01") => ({
  id: `00000000-0000-4000-8000-${String(k).padStart(12, "0")}`, direction: "issued", series: null, number: String(k), issue_date: date,
  counterparty_name: "C", counterparty_tax_id: null, concept: null, base_cents: 100, vat_rate: "21.00", vat_cents: 21, withholding_rate: "0.00",
  withholding_cents: 0, total_cents: 121, category: null, deductibility: "not_applicable", deductible_share: null, is_rectifying: false,
});
const has = (calls: Call[], ...expected: unknown[]) => calls.some((c) => JSON.stringify(c) === JSON.stringify(expected));

describe("carga de facturas del libro (filtros de seguridad y paginación)", () => {
  it("filtra siempre por owner_id, estado confirmado y el rango de fechas del ejercicio", async () => {
    const { client, queries } = fakeSupabase([[row(1)]]);
    const out = await loadLedgerInvoices(client, UID, 2026);
    expect(out).toHaveLength(1);
    const q = queries[0];
    expect(has(q, "from", "invoices")).toBe(true);
    expect(has(q, "eq", "owner_id", UID)).toBe(true);
    expect(has(q, "eq", "status", "confirmed")).toBe(true);
    expect(has(q, "gte", "issue_date", "2026-01-01")).toBe(true);
    expect(has(q, "lte", "issue_date", "2026-12-31")).toBe(true);
  });

  it("convierte los numeric de PostgREST (cadenas) a números", async () => {
    const { client } = fakeSupabase([[row(1)]]);
    const [i] = await loadLedgerInvoices(client, UID, 2026);
    expect(i.vat_rate).toBe(21);
    expect(i.withholding_rate).toBe(0);
  });

  it("pagina por clave (issue_date, id) conservando los filtros de seguridad en cada página", async () => {
    const full = Array.from({ length: 500 }, (_, k) => row(k + 1, "2026-03-01"));
    const { client, queries } = fakeSupabase([full, [row(501, "2026-03-02")]]);
    const out = await loadLedgerInvoices(client, UID, 2026);
    expect(out).toHaveLength(501);
    expect(queries).toHaveLength(2);
    const last = full[499];
    expect(has(queries[1], "or", `issue_date.gt.2026-03-01,and(issue_date.eq.2026-03-01,id.gt.${last.id})`)).toBe(true);
    expect(has(queries[1], "eq", "owner_id", UID)).toBe(true);
    expect(has(queries[1], "eq", "status", "confirmed")).toBe(true);
    expect(queries[0].some((c) => c[0] === "or")).toBe(false);
    // sin OFFSET: ninguna llamada a range
    expect(queries.flat().some((c) => c[0] === "range")).toBe(false);
  });

  const fullPages = (n: number) => Array.from({ length: Math.ceil(n / 500) }, (_, p) => Array.from({ length: Math.min(500, n - p * 500) }, (_, k) => row(p * 500 + k + 1)));

  it("con exactamente el tope de facturas NO falla: pide una página más y está vacía", async () => {
    const { client, queries } = fakeSupabase(fullPages(MAX_LEDGER_INVOICES));
    const out = await loadLedgerInvoices(client, UID, 2026);
    expect(out).toHaveLength(MAX_LEDGER_INVOICES);
    expect(queries).toHaveLength(MAX_LEDGER_INVOICES / 500 + 1);
  });

  it("con una factura más que el tope falla de forma explícita en lugar de devolver un libro incompleto", async () => {
    const { client } = fakeSupabase([...fullPages(MAX_LEDGER_INVOICES), [row(MAX_LEDGER_INVOICES + 1)]]);
    await expect(loadLedgerInvoices(client, UID, 2026)).rejects.toBeInstanceOf(LedgerTooLargeError);
  });

  it("una fila fuera de rango no entra en el libro y se cuenta como omitida", async () => {
    const { client } = fakeSupabase([[row(1), { ...row(2), base_cents: 2e10 }]]);
    const v = await loadLedger(client, UID, 2026, null);
    expect(v.skipped).toBe(1);
    expect(v.ledger.issued.year.count).toBe(1);
  });

  it("no inyecta en el filtro valores que no tengan forma de fecha y uuid", async () => {
    const bad = Array.from({ length: 500 }, (_, k) => ({ ...row(k + 1), id: "x),or(owner_id.neq.0" }));
    const { client } = fakeSupabase([bad, []]);
    await expect(loadLedgerInvoices(client, UID, 2026)).rejects.toThrow();
  });

  it("loadLedger deja que el motor agrupe: el libro sale con los totales del motor", async () => {
    const { client } = fakeSupabase([[row(1, "2026-02-01"), row(2, "2026-05-01")]]);
    const v = await loadLedger(client, UID, 2026, 2);
    expect(v.ledger.issued.rows).toHaveLength(1);
    expect(v.ledger.issued.year.baseCents).toBe(200);
    expect(v.ledger.engineVersion).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it("la factura vinculada a un bien cuenta 0 en el libro de gastos (como en el 130) y la amortización se informa aparte", async () => {
    const compra = { ...row(7, "2026-03-10"), direction: "received", base_cents: 150_000, vat_cents: 31_500, total_cents: 181_500, deductibility: "deductible", category: "equipos" };
    const asset = { id: "a1", invoice_id: compra.id, name: "Portátil", kind: "equipos_informaticos", in_service_date: "2026-03-15", base_cents: 150_000, non_deductible_vat_cents: 0, units: 1, is_new: true, business_use_percent: 100, free_depreciation: true, double_coefficient: false, coefficient_percent: null };
    const { client } = fakeSupabase([[compra]], { fixed_assets: [asset], profiles: { irpf_regime: "directa", estimation_mode: null }, invoice_status: [{ id: compra.id, status: "confirmed" }] });
    const v = await loadLedger(client, UID, 2026, null);
    expect(v.ledger.received.rows[0].deductibleBaseCents).toBe(0);
    expect(v.ledger.received.rows[0].deductibleVatCents).toBe(31_500);
    expect(v.amortization.linkedInvoiceIds.has(compra.id)).toBe(true);
    expect(v.amortization.yearCents).toBe(31_200);
  });

  it("sin bienes el libro no cambia", async () => {
    const compra = { ...row(7, "2026-03-10"), direction: "received", deductibility: "deductible" };
    const { client } = fakeSupabase([[compra]]);
    const v = await loadLedger(client, UID, 2026, null);
    expect(v.ledger.received.rows[0].deductibleBaseCents).toBe(100);
    expect(v.amortization.yearCents).toBe(0);
  });
});
