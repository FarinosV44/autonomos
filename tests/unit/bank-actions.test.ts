/**
 * Acciones de /app/conciliacion con la sesión, el plan y Supabase simulados: validación del archivo, plan y segundo factor,
 * payload de la importación (huellas, etiqueta de cuenta), y confirmación (puntuación recalculada en servidor, límites).
 * La base de datos real se prueba en tests/unit/rls-bank.test.ts.
 */
import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const USER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const state = {
  session: true,
  blocked: false,
  allowed: true,
  rpc: [] as { name: string; args: Record<string, unknown> }[],
  rpcResult: {} as Record<string, { data?: unknown; error?: { message: string } | null }>,
  movements: [] as Record<string, unknown>[],
  invoices: [] as Record<string, unknown>[],
  deleted: [] as unknown[],
  deleteRows: [{ id: "x" }] as unknown[],
};

function query(rows: () => unknown[]) {
  const q: Record<string, unknown> = {};
  for (const k of ["select", "eq", "in", "returns", "order", "limit"]) q[k] = () => q;
  q.delete = () => {
    state.deleted.push(true);
    return q;
  };
  q.then = (resolve: (v: unknown) => void) => resolve({ data: rows(), error: null });
  return q;
}
const fakeSupabase = () => ({
  from: (t: string) => query(() => (t === "bank_movements" ? state.movements : t === "invoices" ? state.invoices : state.deleteRows)),
  rpc: async (name: string, args: Record<string, unknown>) => {
    state.rpc.push({ name, args });
    return state.rpcResult[name] ?? { data: null, error: null };
  },
});

class Redirect extends Error {
  constructor(public url: string) {
    super(url);
  }
}
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Redirect(url);
  },
}));
vi.mock("@/lib/supabase/server", () => ({ createSessionClient: async () => (state.session ? fakeSupabase() : null) }));
vi.mock("@/lib/supabase/mfa-session", () => ({ sessionMfaState: async () => (state.session ? { user: { id: USER }, blocked: state.blocked, amr: [] } : null) }));
vi.mock("@/server/session", () => ({ requireSessionUser: async () => ({ supabase: fakeSupabase(), user: { id: USER }, amr: [] }) }));
vi.mock("@/server/billing/features", () => ({ featureAccess: async () => ({ allowed: state.allowed }) }));
vi.mock("@/server/http", () => ({ limiters: { api: { check: () => ({ ok: true }) } } }));

const { confirmMatches, deleteStatement, importStatement, previewStatement, undoMatch } = await import("@/app/app/conciliacion/actions");

const fx = (name: string) => fs.readFileSync(path.resolve(import.meta.dirname, "../fixtures/bank", name));
const fileForm = (buf: Buffer | string, name = "extracto.csv", extra: Record<string, string> = {}) => {
  const f = new FormData();
  f.set("file", new File([typeof buf === "string" ? Buffer.from(buf) : new Uint8Array(buf)], name));
  for (const [k, v] of Object.entries(extra)) f.set(k, v);
  return f;
};
const redirectOf = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    if (e instanceof Redirect) return new URL(e.url, "http://x");
    throw e;
  }
  throw new Error("no ha redirigido");
};

beforeEach(() => {
  Object.assign(state, { session: true, blocked: false, allowed: true, rpc: [], rpcResult: {}, movements: [], invoices: [], deleted: [], deleteRows: [{ id: "x" }] });
});

describe("previewStatement", () => {
  it("lee el CSV de ejemplo y resume importes, filas y mapeo sin guardar nada", async () => {
    const r = await previewStatement(fileForm(fx("extracto-sintetico-importe.csv")));
    expect(r).toMatchObject({ ok: true, source: "csv", movements: 4, incomeCents: 181_500, outgoingCents: 37_895 });
    if (!r.ok) return;
    expect(r.csv?.mapping).toMatchObject({ date: 0, valueDate: 1, concept: 2, amount: 4 });
    expect(r.rows).toHaveLength(4);
    expect(state.rpc).toEqual([]);
  });

  it("lee la Norma 43 de ejemplo (aunque el nombre del archivo sea otro)", async () => {
    const r = await previewStatement(fileForm(fx("extracto-sintetico.n43"), "movimientos.txt"));
    expect(r).toMatchObject({ ok: true, source: "norma43", movements: 4 });
    if (r.ok) expect(r.accounts).toEqual([{ label: "···· 6789", from: "2026-11-01", to: "2026-11-30", count: 4 }]);
  });

  it("aplica el mapeo corregido por la persona", async () => {
    const f = fileForm("Fecha;Texto;Importe;Otro\n01/11/2026;Pago;-10,00;99,00\n", "x.csv", { overrides: JSON.stringify({ amount: 3 }) });
    const r = await previewStatement(f);
    expect(r).toMatchObject({ ok: true, incomeCents: 9_900, outgoingCents: 0 });
  });

  it("rechaza sin sesión, con el segundo factor pendiente, sin plan, sin archivo, demasiado grande o con mapeo inválido", async () => {
    const ok = () => fileForm(fx("extracto-sintetico-importe.csv"));
    state.session = false;
    expect(await previewStatement(ok())).toMatchObject({ ok: false, error: expect.stringContaining("sesión") });
    state.session = true;
    state.blocked = true;
    expect(await previewStatement(ok())).toMatchObject({ ok: false, error: expect.stringContaining("segundo factor") });
    state.blocked = false;
    state.allowed = false;
    expect(await previewStatement(ok())).toMatchObject({ ok: false, error: expect.stringContaining("plan") });
    state.allowed = true;
    expect(await previewStatement(new FormData())).toMatchObject({ ok: false });
    expect(await previewStatement(fileForm(Buffer.alloc(600_001, 65)))).toMatchObject({ ok: false, error: expect.stringContaining("600 KB") });
    expect(await previewStatement(fileForm("Fecha;Importe\n01/01/2026;1,00\n", "x.csv", { overrides: "{no es json" }))).toMatchObject({ ok: false });
    expect(await previewStatement(fileForm("Fecha;Importe\n01/01/2026;1,00\n", "x.csv", { overrides: JSON.stringify({ amount: -1 }) }))).toMatchObject({ ok: false });
    expect(await previewStatement(fileForm("Fecha;Importe\n01/01/2026;1,00\n", "x.csv", { overrides: JSON.stringify({ inventado: 1 }) }))).toMatchObject({ ok: false });
  });

  it("un archivo que no es un extracto da un error claro y no revienta", async () => {
    expect(await previewStatement(fileForm("hola mundo\notra línea\n"))).toMatchObject({ ok: false, error: expect.stringContaining("nombres de las columnas") });
    expect(await previewStatement(fileForm(Buffer.from([0, 1, 2, 3, 255, 254])))).toMatchObject({ ok: false });
  });
});

describe("importStatement", () => {
  it("manda a la base de datos movimientos con huella y la etiqueta de cuenta (nunca el número completo)", async () => {
    state.rpcResult.import_bank_statement = { data: { statement_id: uuid(1), inserted: 4, duplicates: 0 } };
    const r = await importStatement(fileForm(fx("extracto-sintetico.n43"), "enero.n43"));
    expect(r).toEqual({ ok: true, inserted: 4, duplicates: 0, statements: 1 });
    expect(state.rpc).toHaveLength(1);
    const { name, args } = state.rpc[0];
    expect(name).toBe("import_bank_statement");
    expect(args).toMatchObject({ p_source: "norma43", p_file_name: "enero.n43", p_account_label: "···· 6789", p_period_from: "2026-11-01", p_period_to: "2026-11-30" });
    const mv = args.p_movements as { amount_cents: number; hash: string; value_date: string }[];
    expect(mv.map((m) => m.amount_cents)).toEqual([121_000, -1_595, -36_300, 60_500]);
    expect(mv.every((m) => /^[0-9a-f]{64}$/.test(m.hash))).toBe(true);
    expect(new Set(mv.map((m) => m.hash)).size).toBe(4);
    expect(JSON.stringify(args)).not.toContain("0123456789");
  });

  it("el nombre del archivo se sanea (sin ruta ni caracteres de control)", async () => {
    state.rpcResult.import_bank_statement = { data: { statement_id: uuid(1), inserted: 4, duplicates: 0 } };
    await importStatement(fileForm(fx("extracto-sintetico-importe.csv"), "C:\\Users\\yo\\banco\u0007\\octubre.csv"));
    expect(state.rpc[0].args.p_file_name).toBe("octubre.csv");
    expect(state.rpc[0].args.p_source).toBe("csv");
    expect(state.rpc[0].args.p_account_label).toBeNull();
  });

  it("un nombre de archivo con el IBAN se guarda enmascarado y la vista previa tampoco lo devuelve", async () => {
    state.rpcResult.import_bank_statement = { data: { statement_id: uuid(1), inserted: 4, duplicates: 0 } };
    await importStatement(fileForm(fx("extracto-sintetico.n43"), "ES9121000418450200051332.n43"));
    expect(state.rpc[0].args.p_file_name).toBe("····1332.n43");
    expect(JSON.stringify(state.rpc[0].args)).not.toContain("21000418450200");
    const preview = await previewStatement(fileForm(fx("extracto-sintetico.n43"), "ES9121000418450200051332.n43"));
    expect(JSON.stringify(preview)).not.toContain("21000418450200");
  });

  it("suma los duplicados y no cuenta extractos vacíos", async () => {
    state.rpcResult.import_bank_statement = { data: { statement_id: null, inserted: 0, duplicates: 4 } };
    expect(await importStatement(fileForm(fx("extracto-sintetico-importe.csv")))).toEqual({ ok: true, inserted: 0, duplicates: 4, statements: 0 });
  });

  it("sin plan no llama a la base de datos; los errores de la base de datos salen con texto claro", async () => {
    state.allowed = false;
    expect(await importStatement(fileForm(fx("extracto-sintetico-importe.csv")))).toMatchObject({ ok: false });
    expect(state.rpc).toEqual([]);
    state.allowed = true;
    state.rpcResult.import_bank_statement = { error: { message: "too_many_statements" } };
    expect(await importStatement(fileForm(fx("extracto-sintetico-importe.csv")))).toMatchObject({ ok: false, error: expect.stringContaining("500") });
    state.rpcResult.import_bank_statement = { error: { message: "boom: detalle interno" } };
    const r = await importStatement(fileForm(fx("extracto-sintetico-importe.csv")));
    expect(r).toMatchObject({ ok: false });
    if (!r.ok) expect(r.error).not.toContain("detalle interno");
  });
});

describe("confirmMatches", () => {
  const pairForm = (pairs: string[], only?: string) => {
    const f = new FormData();
    for (const p of pairs) f.append("pair", p);
    if (only) f.set("only", only);
    return f;
  };
  const M = uuid(1);
  const I = uuid(2);

  it("manda a la base de datos las parejas marcadas con la puntuación RECALCULADA por el servidor", async () => {
    state.movements = [{ id: M, value_date: "2026-11-03", amount_cents: 121_000, concept: "TRANSFERENCIA REFORMAS LOPEZ SL FACTURA F-2026-0012", reference: "" }];
    state.invoices = [{ id: I, direction: "issued", series: null, number: "F-2026-0012", issue_date: "2026-10-20", due_date: "2026-11-03", counterparty_name: "Reformas Lopez SL", counterparty_tax_id: null, total_cents: 121_000 }];
    state.rpcResult.confirm_bank_matches = { data: [{ movement_id: M, ok: true }] };
    const url = await redirectOf(confirmMatches(pairForm([`${M}:${I}`])));
    expect(state.rpc[0]).toEqual({ name: "confirm_bank_matches", args: { p_items: [{ movement_id: M, invoice_id: I, score: 97 }] } });
    expect(url.searchParams.get("aviso")).toBe("confirmadas");
    expect(url.searchParams.get("n")).toBe("1");
    expect(url.searchParams.get("fallos")).toBe("0");
  });

  it("«only» (botón de una fila) manda solo esa pareja aunque haya más casillas marcadas", async () => {
    state.rpcResult.confirm_bank_matches = { data: [{ movement_id: M, ok: false, error: "period_filed" }] };
    const url = await redirectOf(confirmMatches(pairForm([`${uuid(5)}:${uuid(6)}`, `${uuid(7)}:${uuid(8)}`], `${M}:${I}`)));
    expect((state.rpc[0].args.p_items as unknown[]).length).toBe(1);
    expect(url.searchParams.get("aviso")).toBe("no_confirmadas");
    expect(url.searchParams.get("motivo")).toBe("period_filed");
  });

  it("si el movimiento o la factura no son del titular (no salen de la consulta), la puntuación es 0 y la base de datos decide", async () => {
    state.rpcResult.confirm_bank_matches = { data: [{ movement_id: M, ok: false, error: "movement_not_found" }] };
    await redirectOf(confirmMatches(pairForm([`${M}:${I}`])));
    expect(state.rpc[0].args.p_items).toEqual([{ movement_id: M, invoice_id: I, score: 0 }]);
  });

  it("valida la entrada: nada marcado, formato, duplicados y más de 200", async () => {
    expect((await redirectOf(confirmMatches(pairForm([])))).searchParams.get("aviso")).toBe("nada_seleccionado");
    for (const bad of ["no-es-una-pareja", `${M}`, `${M}:${I}:${I}`, `${M}:no-uuid`, "x".repeat(200)]) {
      expect((await redirectOf(confirmMatches(pairForm([bad])))).searchParams.get("aviso"), bad).toBe("error");
    }
    expect((await redirectOf(confirmMatches(pairForm([`${M}:${uuid(3)}`, `${M}:${uuid(4)}`])))).searchParams.get("aviso")).toBe("error");
    const many = Array.from({ length: 201 }, (_, i) => `${uuid(1000 + i)}:${uuid(2000 + i)}`);
    expect((await redirectOf(confirmMatches(pairForm(many)))).searchParams.get("aviso")).toBe("demasiadas");
    expect(state.rpc).toEqual([]);
  });

  it("sin plan redirige al aviso de plan y no llama a la base de datos", async () => {
    state.allowed = false;
    expect((await redirectOf(confirmMatches(pairForm([`${M}:${I}`])))).searchParams.get("aviso")).toBe("plan");
    expect(state.rpc).toEqual([]);
  });

  it("un error de la base de datos no filtra su mensaje", async () => {
    state.rpcResult.confirm_bank_matches = { error: { message: "relation x does not exist" } };
    const url = await redirectOf(confirmMatches(pairForm([`${M}:${I}`])));
    expect(url.searchParams.get("aviso")).toBe("error");
    expect(url.toString()).not.toContain("relation");
  });
});

describe("undoMatch y deleteStatement", () => {
  it("deshacer valida el identificador y traduce el bloqueo del trimestre presentado", async () => {
    const f = (v: string) => {
      const x = new FormData();
      x.set("movement", v);
      return x;
    };
    expect((await redirectOf(undoMatch(f("nada")))).searchParams.get("aviso")).toBe("error");
    state.rpcResult.undo_bank_match = { error: { message: "period_filed" } };
    expect((await redirectOf(undoMatch(f(uuid(1))))).searchParams.get("aviso")).toBe("deshacer_bloqueado");
    state.rpcResult.undo_bank_match = { data: { restored: false } };
    expect((await redirectOf(undoMatch(f(uuid(1))))).searchParams.get("aviso")).toBe("deshecho_sin_factura");
    state.rpcResult.undo_bank_match = { data: { restored: true } };
    expect((await redirectOf(undoMatch(f(uuid(1))))).searchParams.get("aviso")).toBe("deshecho");
  });

  it("borrar exige la casilla de confirmación y distingue el borrado del bloqueo", async () => {
    const f = (confirm: boolean) => {
      const x = new FormData();
      x.set("statement", uuid(1));
      if (confirm) x.set("confirmar", "on");
      return x;
    };
    expect((await redirectOf(deleteStatement(f(false)))).searchParams.get("aviso")).toBe("borrar_sin_confirmar");
    expect(state.deleted).toEqual([]);
    expect((await redirectOf(deleteStatement(f(true)))).searchParams.get("aviso")).toBe("extracto_borrado");
    state.deleteRows = []; // la política de la base de datos no deja borrarlo (movimientos casados): 0 filas
    expect((await redirectOf(deleteStatement(f(true)))).searchParams.get("aviso")).toBe("extracto_bloqueado");
  });
});
