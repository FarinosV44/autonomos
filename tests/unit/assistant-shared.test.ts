/** Saneado de fuentes (sin javascript:, data: ni http:) y troceado del flujo SSE del asistente. */
import { describe, expect, it } from "vitest";
import { parseSseBuffer, safeSourceUrl, sanitizeSources, sseEncode } from "@/lib/assistant/shared";

describe("fuentes", () => {
  it("solo https absolutas o rutas internas", () => {
    expect(safeSourceUrl("https://www.boe.es/x")).toBe("https://www.boe.es/x");
    expect(safeSourceUrl("/modelos/modelo-303/")).toBe("/modelos/modelo-303/");
    for (const bad of ["javascript:alert(1)", "data:text/html,x", "http://boe.es", "//evil.example/x", "https://u:p@evil.example", "", 42]) expect(safeSourceUrl(bad)).toBeNull();
  });

  it("filtra, deduplica y acota", () => {
    const list = sanitizeSources([{ title: "A", url: "https://a.es/" }, { title: "A2", url: "https://a.es/" }, { title: "X", url: "javascript:1" }, { title: " ", url: "/b/" }, null, { title: "B", url: "/b/" }]);
    expect(list).toEqual([{ title: "A", url: "https://a.es/" }, { title: "B", url: "/b/" }]);
    expect(sanitizeSources("no")).toEqual([]);
  });
});

describe("SSE", () => {
  it("devuelve los eventos completos y guarda el resto para el siguiente trozo", () => {
    const whole = sseEncode({ type: "text", delta: "Hola" }) + sseEncode({ type: "done", status: "ok", text: "Hola" });
    const cut = whole.length - 5;
    const a = parseSseBuffer(whole.slice(0, cut));
    expect(a.events).toEqual([{ type: "text", delta: "Hola" }]);
    const b = parseSseBuffer(a.rest + whole.slice(cut));
    expect(b.events).toEqual([{ type: "done", status: "ok", text: "Hola" }]);
    expect(parseSseBuffer("data: {roto\n\n").events).toEqual([]);
  });
});
