import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LiquidityCard } from "@/components/app/LiquidityCard";
import { MoneyVsTaxPanel } from "@/components/app/MoneyVsTaxPanel";
import { PendingItemsCard } from "@/components/app/PendingItemsCard";
import { parseBalanceForm } from "@/lib/balance-input";
import { InvoiceInput } from "@/lib/invoice-input";
import { filterInvoices } from "@/lib/invoice-filter";
import { buildInvoiceRow } from "@/lib/invoice-row";
import { openItems } from "@/lib/open-items";
import { pendingItems, summarize, type InvoiceRow, type ProfileRow } from "@/server/account";
import { buildLiquidity, loadLatestBalance, parseBalanceRow } from "@/server/liquidity";

/**
 * Liquidez real (#21) y pendientes de cobro y de pago (#22): capa del servidor y de la pantalla.
 * El cálculo está en tests/unit/tax-engine-liquidez.test.ts; aquí, la composición con el resumen del panel.
 */
const profile: ProfileRow = {
  id: "u1", full_name: "Ana", region: "madrid", entity_type: "autonomo", irpf_regime: "directa",
  has_employees: false, rents_premises: false, intra_eu: false, birth_year: 1985, descendants_ages: [], onboarding_step: "done",
};
const NOW = new Date("2026-11-30T10:00:00Z");
let n = 0;
const inv = (direction: "issued" | "received", date: string, base: number, extra: Partial<InvoiceRow> = {}): InvoiceRow => ({
  id: `i${++n}`, direction, number: `N-${n}`, issue_date: date, counterparty_name: `Contraparte ${n}`, concept: null,
  base_cents: base * 100, vat_rate: 21, vat_cents: base * 21, withholding_cents: 0, total_cents: base * 121,
  category: null, deductibility: direction === "issued" ? "not_applicable" : "deductible", deductible_share: null, status: "confirmed", ...extra,
});
const issued = ["2026-02-10", "2026-05-10", "2026-08-10", "2026-11-10"].map((d) => inv("issued", d, 10_000));

describe("gastos pendientes de pago en el resumen del panel", () => {
  const base = summarize(profile, issued, 2026, NOW);

  it("un gasto sin pagar sigue en la cuenta: sube el dinero estimado, no cambia los impuestos y no es tuyo", () => {
    const paid = summarize(profile, [...issued, inv("received", "2026-11-12", 1_000)], 2026, NOW);
    const pending = summarize(profile, [...issued, inv("received", "2026-11-12", 1_000, { payment_status: "pending", due_date: "2026-12-10" })], 2026, NOW);
    expect(pending.moneySplit.result.cashEstimate).toBe(paid.moneySplit.result.cashEstimate + 1_210);
    expect(pending.moneySplit.result.pendingPayment).toBe(1_210);
    expect(pending.moneySplit.result.haciendaTotal).toBe(paid.moneySplit.result.haciendaTotal);
    expect(pending.moneySplit.result.vat).toBe(paid.moneySplit.result.vat); // el IVA soportado se deduce igualmente
    expect(pending.moneySplit.result.yours).toBeCloseTo(paid.moneySplit.result.yours, 2); // lo tuyo no cambia
  });

  it("los pagos pendientes salen con su vencimiento, de todos los ejercicios, vencidos primero", () => {
    const old = inv("received", "2025-12-20", 200, { payment_status: "pending", due_date: "2026-01-20" });
    const soon = inv("received", "2026-11-25", 100, { payment_status: "pending", due_date: "2026-12-04" });
    const late = inv("received", "2026-10-01", 500, { payment_status: "pending", due_date: "2026-11-10" });
    const noDue = inv("received", "2026-11-01", 50, { payment_status: "pending" });
    const paidOne = inv("received", "2026-10-01", 900, { payment_status: "paid" });
    const unknown = inv("received", "2026-10-01", 900, { payment_status: "unknown" });
    const voided = inv("received", "2026-10-01", 900, { payment_status: "pending", status: "void" });
    const s = summarize(profile, [...issued, old, soon, late, noDue, paidOne, unknown, voided], 2026, NOW);
    const p = s.pending.payables;
    expect(p.pendingCount).toBe(4);
    expect(p.pendingTotalCents).toBe(200 * 121 + 100 * 121 + 500 * 121 + 50 * 121);
    expect(p.overdueIds.sort()).toEqual([old.id, late.id].sort());
    expect(p.dueSoonIds).toEqual([soon.id]);
    // La del año anterior no entra en el dinero estimado del ejercicio (solo las del año), pero sí en la lista de pendientes.
    expect(s.moneySplit.result.pendingPayment).toBe(((100 + 500 + 50) * 121) / 100);
    expect(s.pending.payableItems.map((i) => i.id)).toEqual([old.id, late.id, soon.id, noDue.id]); // 2 vencidas (más atrasada primero), luego la que vence antes, y la que no tiene fecha
    expect(s.pending.payableItems[0].overdueDays).toBe(314); // 20/01 → 30/11
    expect(s.pending.payableItems[2].dueSoon).toBe(true);
  });

  it("los cobros pendientes incluyen los de ejercicios anteriores y los vencidos", () => {
    const old = inv("issued", "2025-11-20", 1_000, { payment_status: "pending", due_date: "2025-12-20" });
    const open = inv("issued", "2026-11-20", 2_000, { payment_status: "pending", due_date: "2026-12-30" });
    const s = summarize(profile, [...issued, old, open], 2026, NOW);
    expect(s.pending.receivables.pendingCount).toBe(2);
    expect(s.pending.receivables.overdueIds).toEqual([old.id]);
    expect(s.pending.receivableItems.map((i) => i.id)).toEqual([old.id, open.id]);
    expect(s.receivables.pendingCount).toBe(1); // la del panel de dinero sigue siendo la del ejercicio
  });

  it("ignora filas con importes o fechas imposibles sin romper el resumen", () => {
    const bad = inv("received", "2026-11-01", 100, { payment_status: "pending", total_cents: 1e12, vat_cents: 1 });
    const s = summarize(profile, [...issued, bad], 2026, NOW);
    expect(s.pending.payables.pendingCount).toBe(0);
    // La lista de pendientes (todos los ejercicios) descarta además las fechas que no son ISO en lugar de fallar.
    const badDate = inv("received", "2026-11-01", 100, { payment_status: "pending", due_date: "mañana" });
    const good = inv("received", "2026-11-01", 100, { payment_status: "pending", due_date: "2026-12-01" });
    expect(pendingItems([badDate, good], "2026-11-30").payables.pendingCount).toBe(1);
  });

  it("sin nada pendiente todo es cero", () => {
    expect(base.pending.payables).toMatchObject({ pendingCount: 0, overdueCount: 0, dueSoonCount: 0 });
    expect(base.pending.receivableItems).toEqual([]);
    expect(base.moneySplit.result.pendingPayment).toBe(0);
  });
});

describe("openItems: orden y recorte", () => {
  const row = (id: string, issue: string, due: string | null) => ({ id, number: null, issue_date: issue, counterparty_name: null, due_date: due, total_cents: 100 });
  it("vencidas (más atrasada primero), luego por vencimiento y al final las sin fecha; recorta al límite", () => {
    const rows = [row("sin", "2026-01-01", null), row("futura", "2026-11-01", "2026-12-30"), row("v1", "2026-09-01", "2026-10-01"), row("v2", "2026-09-01", "2026-09-15"), row("pronto", "2026-11-01", "2026-12-02")];
    const out = openItems(rows, { v1: 60, v2: 76 }, new Set(["pronto"]), 4);
    expect(out.map((i) => i.id)).toEqual(["v2", "v1", "pronto", "futura"]);
    expect(out[2].dueSoon).toBe(true);
    expect(out[0].name).toBeNull();
  });
});

describe("saldo manual → liquidez", () => {
  const s = summarize(profile, [...issued, inv("received", "2026-11-12", 500, { payment_status: "pending", due_date: "2026-12-10" }), inv("issued", "2026-11-20", 1_000, { payment_status: "pending", due_date: "2026-11-25" })], 2026, NOW);

  it("compara el saldo con la reserva fiscal del reparto y los pagos pendientes (a mano)", () => {
    const l = buildLiquidity(s, { balanceCents: 30_000_00, balanceDate: "2026-11-28" })!;
    const hacienda = s.moneySplit.result.haciendaTotal;
    expect(l.result.haciendaReserve).toBe(hacienda);
    expect(l.result.payables).toBe(500 * 121 / 100);
    expect(l.result.toCollect).toBe(1_210);
    expect(l.result.free).toBeCloseTo(30_000 - hacienda - 605, 2);
    expect(l.result.profitYtd).toBe(s.profitYtd);
    expect(l.result.balanceAgeDays).toBe(2);
    expect(l.engineVersion).toBe("0.11.0");
  });

  it("sin saldo no hay liquidez; una fila futura o rota se descarta", () => {
    expect(buildLiquidity(s, null)).toBeNull();
    expect(parseBalanceRow({ balance_cents: 100, balance_date: "2026-12-01" }, "2026-11-30")).toBeNull();
    expect(parseBalanceRow({ balance_cents: "abc", balance_date: "2026-11-01" }, "2026-11-30")).toBeNull();
    expect(parseBalanceRow({ balance_cents: 1.5, balance_date: "2026-11-01" }, "2026-11-30")).toBeNull();
    expect(parseBalanceRow({ balance_cents: 1e12, balance_date: "2026-11-01" }, "2026-11-30")).toBeNull();
    expect(parseBalanceRow({ balance_cents: "-5000", balance_date: "2026-11-01" }, "2026-11-30")).toEqual({ balanceCents: -5000, balanceDate: "2026-11-01" });
    expect(parseBalanceRow(null, "2026-11-30")).toBeNull();
  });

  it("loadLatestBalance pide solo el último saldo del titular y tolera un error", async () => {
    const calls: unknown[][] = [];
    const chain = (result: { data: unknown; error: unknown }) => {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq", "order", "limit"]) q[m] = (...a: unknown[]) => (calls.push([m, ...a]), m === "limit" ? Promise.resolve(result) : q);
      return q;
    };
    const ok = { from: () => chain({ data: [{ balance_cents: 12345, balance_date: "2026-11-20" }], error: null }) };
    expect(await loadLatestBalance(ok as never, "u1", "2026-11-30")).toEqual({ balanceCents: 12345, balanceDate: "2026-11-20" });
    expect(calls).toContainEqual(["eq", "owner_id", "u1"]);
    expect(calls).toContainEqual(["order", "balance_date", { ascending: false }]);
    expect(calls).toContainEqual(["limit", 1]);
    expect(await loadLatestBalance({ from: () => chain({ data: null, error: { message: "no existe la tabla" } }) } as never, "u1", "2026-11-30")).toBeNull();
    expect(await loadLatestBalance({ from: () => chain({ data: [], error: null }) } as never, "u1", "2026-11-30")).toBeNull();
  });
});

describe("formulario del saldo (parseBalanceForm)", () => {
  const today = "2026-11-30";
  it("acepta importes en formato español con signo, a lo sumo dos decimales, y usa hoy por defecto", () => {
    expect(parseBalanceForm({ balance: "3.450,20" }, today)).toEqual({ ok: true, cents: 345_020, date: today });
    expect(parseBalanceForm({ balance: "-120,5", balance_date: "2026-11-01" }, today)).toEqual({ ok: true, cents: -12_050, date: "2026-11-01" });
    expect(parseBalanceForm({ balance: "0", balance_date: today }, today)).toMatchObject({ ok: true, cents: 0 });
  });
  it("rechaza importes absurdos y fechas futuras o antiguas, con el mensaje en el campo", () => {
    for (const bad of ["", "abc", "1,234", "100000001", "1e5"]) expect(parseBalanceForm({ balance: bad }, today), bad).toMatchObject({ ok: false, errors: { balance: expect.any(String) } });
    expect(parseBalanceForm({ balance: "10", balance_date: "2026-12-01" }, today)).toMatchObject({ ok: false, errors: { balance_date: "La fecha del saldo no puede ser futura." } });
    expect(parseBalanceForm({ balance: "10", balance_date: "1999-12-31" }, today)).toMatchObject({ ok: false, errors: { balance_date: expect.any(String) } });
    expect(parseBalanceForm({ balance: "10", balance_date: "2026-02-30" }, today)).toMatchObject({ ok: false });
    expect(parseBalanceForm({}, today)).toMatchObject({ ok: false, errors: { balance: expect.any(String) } });
  });
});

describe("gastos con estado de pago (formulario, fila y filtro)", () => {
  const form = { direction: "received", issue_date: "2026-03-01", base: "1.000,00", vat_rate: "21", withholding_rate: "0" };
  it("un gasto pendiente de pago admite vencimiento, pero no fecha de pago", () => {
    expect(InvoiceInput.safeParse({ ...form, payment_status: "pending", due_date: "2026-04-01" }).success).toBe(true);
    expect(InvoiceInput.safeParse({ ...form, payment_status: "pending", due_date: "2026-02-01" }).error?.issues[0].path).toEqual(["due_date"]);
    expect(InvoiceInput.safeParse({ ...form, payment_status: "pending", payment_date: "2026-03-05" }).error?.issues[0].path).toEqual(["payment_date"]);
    expect(InvoiceInput.safeParse({ ...form, payment_status: "paid", payment_date: "2026-03-05" }).success).toBe(true);
  });
  it("buildInvoiceRow guarda el estado y el vencimiento de un gasto; con fecha de pago queda pagado", () => {
    const v = { direction: "received" as const, issue_date: "2026-03-01", number: null, counterparty_name: null, counterparty_tax_id: null, concept: null, base_cents: 100_000, vat_rate: 21, withholding_rate: 0, category: null, deductibility: "deductible" as const, deductible_share: null };
    expect(buildInvoiceRow("u", { ...v, payment_status: "pending", due_date: "2026-04-01" })).toMatchObject({ payment_status: "pending", due_date: "2026-04-01" });
    expect(buildInvoiceRow("u", { ...v, payment_status: "unknown", payment_date: "2026-03-05" })).toMatchObject({ payment_status: "paid", payment_date: "2026-03-05" });
    expect(Object.keys(buildInvoiceRow("u", v))).not.toContain("payment_status");
  });
  it("el filtro «por-pagar» recoge solo gastos pendientes de pago", () => {
    const rows = [inv("received", "2026-03-01", 10, { payment_status: "pending" }), inv("issued", "2026-03-01", 10, { payment_status: "pending" }), inv("received", "2026-03-01", 10, { payment_status: "paid" })];
    expect(filterInvoices(rows, { filtro: "por-pagar" }).map((i) => i.id)).toEqual([rows[0].id]);
    expect(filterInvoices(rows, { filtro: "pendientes" }).map((i) => i.id)).toEqual([rows[1].id]);
  });
});

describe("pantalla: liquidez y pendientes", () => {
  const s = summarize(
    profile,
    [
      ...issued,
      inv("issued", "2026-08-10", 4_000, { payment_status: "pending", due_date: "2026-09-10", counterparty_name: "<script>alert(1)</script>" }),
      inv("received", "2026-10-02", 900, { payment_status: "pending", due_date: "2026-11-15" }),
      inv("received", "2026-11-20", 400, { payment_status: "pending", due_date: "2026-12-03" }),
    ],
    2026,
    NOW,
  );
  const card = (balanceCents?: number) => {
    const bal = balanceCents === undefined ? null : { balanceCents, balanceDate: "2026-11-28" };
    return renderToStaticMarkup(createElement(LiquidityCard, { result: buildLiquidity(s, bal), today: s.today, balanceCents: bal?.balanceCents, balanceDate: bal?.balanceDate }));
  };

  it("sin saldo invita a indicarlo y enseña el formulario con etiquetas", () => {
    const html = card();
    expect(html).toContain('data-testid="liquidity"');
    expect(html).toContain("Guardar saldo");
    expect(html).toMatch(/<label[^>]*for="balance"[^>]*>Saldo de tu cuenta/);
    expect(html).toMatch(/<label[^>]*for="balance_date"/);
    expect(html).not.toContain('data-testid="liquidity-free"');
  });

  it("con un saldo que no llega avisa de cuánto falta; con uno holgado, lo dice con calma", () => {
    const short = card(200_000);
    expect(short).toContain("Tu saldo no llega para lo que debes");
    expect(short).toContain("faltan");
    const ok = card(60_000_000);
    expect(ok).toContain("Estás cubierto");
    expect(ok).toContain('data-testid="liquidity-free"');
    expect(ok).toContain("Actualizar mi saldo");
    expect(ok).toContain("Quitar mi saldo");
    expect(ok).toContain("¿Por qué esta cifra?");
  });

  it("la tarjeta de pendientes resalta lo vencido, avisa de lo que vence pronto y escapa los nombres", () => {
    const html = renderToStaticMarkup(createElement(PendingItemsCard, { receivables: s.pending.receivables, payables: s.pending.payables, receivableItems: s.pending.receivableItems, payableItems: s.pending.payableItems }));
    expect(html).toContain('data-testid="pending-items"');
    expect(html).toContain('data-testid="pending-overdue"');
    expect(html).toContain("2 facturas vencidas");
    expect(html).toContain('data-testid="pending-due-soon"');
    expect(html).toContain("Vencida hace 81 días"); // 10/09 → 30/11
    expect(html).toContain("Vence pronto");
    expect(html).toContain('data-overdue="true"');
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toMatch(/href="\/app\/facturas\/?\?tipo=gasto&amp;filtro=por-pagar"/);
    expect(html).toMatch(/href="\/app\/facturas\/?\?tipo=ingreso&amp;filtro=pendientes"/);
  });

  it("sin pendientes lo dice y no pinta avisos", () => {
    const e = summarize(profile, issued, 2026, NOW);
    const html = renderToStaticMarkup(createElement(PendingItemsCard, { receivables: e.pending.receivables, payables: e.pending.payables, receivableItems: [], payableItems: [] }));
    expect(html).toContain("No tienes nada pendiente");
    expect(html).not.toContain("pending-overdue");
  });

  it("el reparto del panel muestra los gastos por pagar como parte aparte", () => {
    const html = renderToStaticMarkup(createElement(MoneyVsTaxPanel, { split: s.moneySplit, upcoming: s.upcoming, regularization: null, retaBaseMissing: false, socialSecurityMonthlyFee: 0, empty: false }));
    expect(html).toContain("Facturas de gastos por pagar");
  });
});

describe("acciones del saldo", () => {
  const calls: { rpc: unknown[][]; deletes: unknown[][] } = { rpc: [], deletes: [] };
  let rpcError: { message: string } | null = null;
  beforeEach(() => {
    calls.rpc = [];
    calls.deletes = [];
    rpcError = null;
    vi.resetModules();
  });
  async function actions() {
    vi.doMock("next/cache", () => ({ revalidatePath: () => {} }));
    vi.doMock("@/server/session", () => ({
      requireSessionUser: async () => ({
        user: { id: "u1" },
        supabase: {
          rpc: async (...a: unknown[]) => (calls.rpc.push(a), { error: rpcError }),
          from: () => ({ delete: () => ({ eq: async (...a: unknown[]) => (calls.deletes.push(a), { error: null }) }) }),
        },
      }),
    }));
    return import("@/app/app/liquidez/actions");
  }
  const fd = (o: Record<string, string>) => Object.entries(o).reduce((f, [k, v]) => (f.set(k, v), f), new FormData());

  it("guarda a través de la función de la base de datos con céntimos y fecha, sin pasar el titular", async () => {
    const { saveBalance } = await actions();
    const r = await saveBalance({ ok: false }, fd({ balance: "1.234,56", balance_date: "2026-01-05" }));
    expect(r.ok).toBe(true);
    expect(calls.rpc).toEqual([["save_account_balance", { p_balance_cents: 123_456, p_balance_date: "2026-01-05" }]]);
    expect(JSON.stringify(calls.rpc)).not.toContain("u1");
  });

  it("un dato inválido no llega a la base de datos y devuelve los errores por campo", async () => {
    const { saveBalance } = await actions();
    const r = await saveBalance({ ok: false }, fd({ balance: "mucho", balance_date: "2999-01-01" }));
    expect(r.ok).toBe(false);
    expect(r.errors?.balance).toBeTruthy();
    expect(r.errors?.balance_date).toBeTruthy();
    expect(calls.rpc).toEqual([]);
  });

  it("traduce los errores de la base de datos sin filtrar su texto", async () => {
    const { saveBalance } = await actions();
    rpcError = { message: "mfa_required" };
    expect((await saveBalance({ ok: false }, fd({ balance: "5" }))).message).toContain("segundo factor");
    rpcError = { message: "algo interno: relation public.account_balances at 10.0.0.1" };
    const r = await saveBalance({ ok: false }, fd({ balance: "5" }));
    expect(r.ok).toBe(false);
    expect(r.message).not.toContain("10.0.0.1");
  });

  it("quitar el saldo borra solo los del titular de la sesión", async () => {
    const { clearBalances } = await actions();
    expect((await clearBalances({ ok: false }, new FormData())).ok).toBe(true);
    expect(calls.deletes).toEqual([["owner_id", "u1"]]);
  });
});
