/**
 * Herramientas del asistente fiscal (F8): definiciones estrictas y estables, validación de entradas y ejecución
 * en servidor (el motor hace las cuentas; mis_datos y el expediente solo con el usuario de la sesión).
 */
import { CALCULATORS, calculateModelo303 } from "@cuadra/tax-engine";
import { describe, expect, it } from "vitest";
import { CASE_SERVICE_ID, MAX_CASES_PER_DAY, TOOL_INPUTS, executeTool, toolDefinitions } from "@/server/assistant/tools";
import { searchContent } from "@/server/assistant/search";
import { calculatorSignature } from "@/server/assistant/calculator-signatures";
import { fakeSupabase } from "./assistant-fakes";

const NOW = new Date("2026-11-15T10:00:00Z");
const ctx = (client = fakeSupabase().client) => ({ supabase: client, userId: "user-A", now: NOW });

function everyObjectClosed(node: unknown): boolean {
  if (!node || typeof node !== "object") return true;
  const n = node as Record<string, unknown>;
  if (n.type === "object" && n.additionalProperties !== false) return false;
  return Object.values(n).every(everyObjectClosed);
}

describe("definiciones de herramientas", () => {
  it("cinco herramientas, ordenadas por nombre, strict y con todos los objetos cerrados", () => {
    const defs = toolDefinitions();
    expect(defs.map((d) => d.name)).toEqual(["buscar_contenido", "calcular", "calendario", "hablar_con_asesor", "mis_datos"]);
    for (const d of defs) {
      expect(d.strict).toBe(true);
      expect(everyObjectClosed(d.input_schema)).toBe(true);
      expect(d.input_schema.required.sort()).toEqual(Object.keys(d.input_schema.properties).sort());
      expect(Object.keys(TOOL_INPUTS)).toContain(d.name);
    }
  });

  it("son deterministas y están congeladas (forman parte del prefijo cacheado)", () => {
    expect(JSON.stringify(toolDefinitions())).toBe(JSON.stringify(toolDefinitions()));
    expect(Object.isFrozen(toolDefinitions())).toBe(true);
    expect(() => (toolDefinitions() as unknown as unknown[]).push({})).toThrow();
  });

  it("la descripción de calcular lista todas las calculadoras del motor con su firma", () => {
    const calc = toolDefinitions().find((d) => d.name === "calcular")!;
    for (const c of CALCULATORS) expect(calc.description).toContain(`- ${c.id}: `);
    expect(calculatorSignature(CALCULATORS.find((c) => c.id === "modelo-303")!.inputSchema)).toMatch(/quarter: 1\|2\|3\|4/);
    // El prefijo es grande pero acotado (~1 token cada 3-4 caracteres).
    expect(JSON.stringify(toolDefinitions()).length).toBeLessThan(40_000);
  });
});

describe("calcular", () => {
  const input = { fiscalYear: 2026 as const, quarter: 1 as const, sales: [{ base: 10_000, rate: 21 as const }], purchases: [{ base: 2_000, rate: 21 as const }] };

  it("usa el motor: mismo resultado que llamarlo directamente, con fuentes y versión", async () => {
    const out = await executeTool(ctx(), "calcular", { calculadora: "modelo-303", datos: JSON.stringify(input) });
    expect(out.isError).toBe(false);
    const body = JSON.parse(out.content);
    const direct = calculateModelo303(input);
    expect(body.resultado).toEqual(direct.result);
    expect(body.motor).toBe(direct.engineVersion);
    expect(out.sources.length).toBeGreaterThan(0);
    expect(out.sources.every((s) => s.url.startsWith("https://"))).toBe(true);
    expect(out.pages[0].url).toMatch(/^\/.*303/);
  });

  it("rechaza sin ejecutar: JSON roto, entrada inválida para la calculadora, calculadora o campos desconocidos", async () => {
    expect((await executeTool(ctx(), "calcular", { calculadora: "modelo-303", datos: "{no json" })).isError).toBe(true);
    const bad = await executeTool(ctx(), "calcular", { calculadora: "modelo-303", datos: JSON.stringify({ quarter: 9 }) });
    expect(bad.isError).toBe(true);
    expect(JSON.parse(bad.content).error).toContain("quarter");
    expect((await executeTool(ctx(), "calcular", { calculadora: "no-existe", datos: "{}" })).isError).toBe(true);
    expect((await executeTool(ctx(), "calcular", { calculadora: "vat", datos: "{}", extra: 1 })).isError).toBe(true);
    expect((await executeTool(ctx(), "borrar_todo", {})).isError).toBe(true);
  });
});

describe("buscar_contenido", () => {
  it("devuelve nuestras páginas con ruta interna y extracto", async () => {
    const hits = searchContent("modelo 303 IVA trimestral");
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0].url).toMatch(/^\/.+\/$/);
    expect(hits.some((h) => h.url.includes("303"))).toBe(true);
    const out = await executeTool(ctx(), "buscar_contenido", { consulta: "gastos deducibles" });
    expect(out.isError).toBe(false);
    expect(JSON.parse(out.content).resultados[0].url).toMatch(/^https?:\/\//);
    expect((await executeTool(ctx(), "buscar_contenido", { consulta: "x" })).isError).toBe(true);
  });
});

const PROFILE = { id: "user-A", full_name: "Nombre Secreto", region: "valencia", entity_type: "autonomo", irpf_regime: "directa", has_employees: false, rents_premises: false, intra_eu: false, birth_year: 1985, descendants_ages: [], onboarding_step: "done" };
const INVOICE = { id: "i1", direction: "issued", number: "F-1", issue_date: "2026-02-01", counterparty_name: "Cliente Secreto SL", concept: "x", base_cents: 100_000, vat_rate: 21, vat_cents: 21_000, withholding_cents: 15_000, total_cents: 106_000, category: null, deductibility: "not_applicable", deductible_share: null, status: "confirmed" };

describe("mis_datos", () => {
  it("solo consulta con el usuario de la sesión y devuelve agregados sin nombres", async () => {
    const { client, calls } = fakeSupabase((c) => (c.table === "profiles" ? { data: PROFILE } : c.table === "invoices" ? { data: [INVOICE] } : { data: null }));
    const out = await executeTool(ctx(client), "mis_datos", { ejercicio: 2026 });
    expect(out.isError).toBe(false);
    for (const c of calls) expect(c.filters.some(([col, , v]) => (col === "id" || col === "owner_id") && v === "user-A")).toBe(true);
    const body = JSON.parse(out.content);
    expect(body.ingresosAcumulados).toBe(1000);
    expect(out.content).not.toContain("Secreto");
    expect(out.content).not.toContain("F-1");
  });

  it("la entrada no admite elegir usuario ni ejercicios que el motor no calcula", async () => {
    expect((await executeTool(ctx(), "mis_datos", { ejercicio: 2026, userId: "user-B" })).isError).toBe(true);
    expect((await executeTool(ctx(), "mis_datos", { ejercicio: 2030 })).isError).toBe(true);
  });
});

describe("calendario", () => {
  it("plazos del perfil desde hoy, con el número pedido", async () => {
    const { client, calls } = fakeSupabase((c) => (c.table === "profiles" ? { data: PROFILE } : { data: null }));
    const out = await executeTool(ctx(client), "calendario", { cuantos: 3 });
    const body = JSON.parse(out.content);
    expect(body.plazos).toHaveLength(3);
    expect(body.plazos.every((p: { fecha: string }) => p.fecha >= "2026-11-15")).toBe(true);
    expect(calls[0].filters).toContainEqual(["id", "eq", "user-A"]);
    expect((await executeTool(ctx(client), "calendario", { cuantos: 5 })).isError).toBe(true);
  });
});

describe("hablar_con_asesor", () => {
  const resumen = "Duda sobre si puede deducir el IVA de un portátil de uso mixto en el 303.";

  it("abre el expediente a nombre del usuario de la sesión, con el resumen como primer mensaje", async () => {
    const { client, calls } = fakeSupabase((c) => (c.table === "cases" && c.head ? { count: 0 } : c.table === "cases" && c.op === "insert" ? { data: { id: "abcdef12-0000-0000-0000-000000000000" } } : { data: null }));
    const out = await executeTool(ctx(client), "hablar_con_asesor", { resumen, motivo: "peticion_usuario" });
    const body = JSON.parse(out.content);
    expect(body).toMatchObject({ enviado: true, referencia: "ABCDEF12" });
    const insert = calls.find((c) => c.table === "cases" && c.op === "insert")!;
    expect(insert.payload).toMatchObject({ client_id: "user-A", service_id: CASE_SERVICE_ID });
    const msg = calls.find((c) => c.table === "case_messages")!;
    expect(msg.payload).toMatchObject({ author_id: "user-A" });
    expect((msg.payload as { body: string }).body).toContain(resumen);
  });

  it("como mucho unos pocos expedientes al día (contra abusos o una instrucción inyectada)", async () => {
    const { client, calls } = fakeSupabase((c) => (c.table === "cases" && c.head ? { count: MAX_CASES_PER_DAY } : { data: null }));
    const body = JSON.parse((await executeTool(ctx(client), "hablar_con_asesor", { resumen, motivo: "revision_profesional" })).content);
    expect(body.enviado).toBe(false);
    expect(calls.some((c) => c.op === "insert")).toBe(false);
  });

  it("valida el resumen y el motivo", async () => {
    expect((await executeTool(ctx(), "hablar_con_asesor", { resumen: "corto", motivo: "peticion_usuario" })).isError).toBe(true);
    expect((await executeTool(ctx(), "hablar_con_asesor", { resumen, motivo: "otro" })).isError).toBe(true);
  });
});
