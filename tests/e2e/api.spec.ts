import { expect, test } from "@playwright/test";

const MCP_HEADERS = { "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-11-25" };

test.describe("API REST y MCP: mismo motor, mismo resultado", () => {
  test.skip(({ isMobile }) => isMobile, "Solo una vez");

  test("REST y MCP devuelven el mismo calculationId y cifras", async ({ request }) => {
    const args = { fiscalYear: 2026, region: "madrid", annualRevenue: 42000, annualExpenses: 3000 };
    const rest = await (await request.post("/api/v1/tools/autonomo-net-income", { data: args })).json();
    const mcp = await (
      await request.post("/api/mcp", { headers: MCP_HEADERS, data: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "calculate_autonomo_net_income", arguments: args } } })
    ).json();
    expect(mcp.result.structuredContent.calculationId).toBe(rest.calculationId);
    expect(mcp.result.structuredContent.result).toEqual(rest.result);
  });

  test("MCP: initialize y tools/list con esquemas de entrada y salida", async ({ request }) => {
    const init = await (
      await request.post("/api/mcp", { headers: MCP_HEADERS, data: { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "e2e", version: "1" } } } })
    ).json();
    expect(init.result.serverInfo.name).toBe("asesoria-fiscal-digital");
    const list = await (await request.post("/api/mcp", { headers: MCP_HEADERS, data: { jsonrpc: "2.0", id: 2, method: "tools/list" } })).json();
    const irpf = list.result.tools.find((t: { name: string }) => t.name === "calculate_irpf");
    expect(irpf.inputSchema.properties.region).toBeTruthy();
    expect(irpf.outputSchema.properties.calculationId).toBeTruthy();
    expect(irpf.annotations.readOnlyHint).toBe(true);
  });

  test("MCP: argumentos no válidos devuelven error de herramienta, no un fallo del servidor", async ({ request }) => {
    const r = await request.post("/api/mcp", { headers: MCP_HEADERS, data: { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "calculate_irpf", arguments: { fiscalYear: 1990 } } } });
    expect(r.status()).toBe(200);
    const j = await r.json();
    expect(j.result?.isError ?? Boolean(j.error)).toBe(true);
  });

  test("MCP: búsqueda de normativa con estado normativo", async ({ request }) => {
    const j = await (
      await request.post("/api/mcp", { headers: MCP_HEADERS, data: { jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "search_tax_regulations", arguments: { query: "IVA anual 2027" } } } })
    ).json();
    expect(j.result.structuredContent.results[0].status).toBe("publicada_pendiente_convalidacion");
  });

  test("REST: 400 con detalle, 404 para herramienta inexistente, OpenAPI válido", async ({ request }) => {
    const bad = await request.post("/api/v1/tools/irpf", { data: { fiscalYear: 1999 } });
    expect(bad.status()).toBe(400);
    expect((await bad.json()).error.issues[0].path).toBe("fiscalYear");
    expect((await request.post("/api/v1/tools/no-existe", { data: {} })).status()).toBe(404);
    const spec = await (await request.get("/api/v1/openapi.json")).json();
    expect(spec.openapi).toBe("3.1.0");
    expect(Object.keys(spec.paths).length).toBeGreaterThan(15);
  });

  test("REST: cuerpo JSON roto y demasiado grande", async ({ request }) => {
    expect((await request.post("/api/v1/tools/irpf", { headers: { "content-type": "application/json" }, data: "{roto" })).status()).toBe(400);
    expect((await request.post("/api/v1/tools/irpf", { data: { x: "a".repeat(70_000) } })).status()).toBe(400);
  });
});
