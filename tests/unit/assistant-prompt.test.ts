/**
 * Montaje de la petición: modelo y parámetros exactos, caché de prompts (prefijo congelado, nada variable antes del
 * punto de corte), historial acotado y datos identificativos ocultos.
 */
import { describe, expect, it } from "vitest";
import { redactPersonalData } from "@/lib/assistant/redact";
import { HISTORY_LAST_USER_MAX_CHARS, HISTORY_MAX_MESSAGES } from "@/server/assistant/config";
import { SYSTEM_PROMPT, buildRequest, contextText, pickEffort, trimHistory, type AccountContext } from "@/server/assistant/prompt";

const ctxA: AccountContext = { today: "2026-11-15", entityType: "autonomo", region: "valencia", irpfRegime: "directa", hasEmployees: false, rentsPremises: true, intraEu: false, flatRateActive: false, activityStartYear: 2024 };
const ctxB: AccountContext = { ...ctxA, today: "2026-11-16", region: "madrid", hasEmployees: true };

describe("petición al modelo", () => {
  const req = buildRequest({ history: [], userText: "¿Qué es el IVA?", context: ctxA, effort: "low" });

  it("modelo exacto, esfuerzo explícito, respaldo en servidor y sin thinking ni tool_choice", () => {
    expect(req.model).toBe("claude-opus-5-5");
    expect(req.output_config).toEqual({ effort: "low" });
    expect(req.betas).toEqual(["server-side-fallback-2026-07-01"]);
    expect(req.fallbacks).toBe("default");
    expect(req).not.toHaveProperty("thinking");
    expect(req).not.toHaveProperty("tool_choice");
    expect(req).not.toHaveProperty("temperature");
    // 16.000 con cualquier esfuerzo (siempre con streaming; el razonamiento cuenta dentro).
    expect(req.max_tokens).toBe(16_000);
    expect(buildRequest({ history: [], userText: "x", context: ctxA, effort: "medium" }).max_tokens).toBe(16_000);
  });

  it("punto de caché al final del system congelado; caché automática para el final de la conversación", () => {
    expect(req.system).toHaveLength(1);
    expect(req.system[0]).toEqual({ type: "text", text: SYSTEM_PROMPT, cache_control: { type: "ephemeral" } });
    expect(req.cache_control).toEqual({ type: "ephemeral" });
    // Ninguna herramienta lleva punto de caché propio: tools + system se cachean juntos con el del system.
    expect(req.tools.every((t) => !("cache_control" in t))).toBe(true);
  });

  it("nada variable antes del punto de corte: tools y system idénticos byte a byte con otro usuario y otro día", () => {
    const other = buildRequest({ history: [{ role: "user", content: "hola" }, { role: "assistant", content: "Hola." }], userText: "¿Y el IRPF de 2026?", context: ctxB, effort: "low" });
    expect(JSON.stringify(other.tools)).toBe(JSON.stringify(req.tools));
    expect(JSON.stringify(other.system)).toBe(JSON.stringify(req.system));
    for (const v of ["2026-11-15", "valencia", "Tipo de cliente"]) expect(SYSTEM_PROMPT).not.toContain(v);
  });

  it("el contexto de la cuenta va como mensaje system tras la primera pregunta de la ventana, después del prefijo", () => {
    expect(req.messages.map((m) => m.role)).toEqual(["user", "system"]);
    expect(req.messages[1].content).toBe(contextText(ctxA));
    const multi = buildRequest({ history: [{ role: "user", content: "a" }, { role: "assistant", content: "b" }], userText: "c", context: ctxA, effort: "low" });
    expect(multi.messages.map((m) => m.role)).toEqual(["user", "system", "assistant", "user"]);
    expect(contextText(ctxA)).not.toMatch(/@|NIF|nombre/i);
  });

  it("el historial ya enviado se reproduce igual en el turno siguiente (prefijo estable para la caché)", () => {
    const t1 = buildRequest({ history: [], userText: "pregunta 1", context: ctxA, effort: "low" });
    const t2 = buildRequest({ history: [{ role: "user", content: "pregunta 1" }, { role: "assistant", content: "respuesta 1" }], userText: "pregunta 2", context: ctxA, effort: "low" });
    expect(JSON.stringify(t2.messages.slice(0, t1.messages.length))).toBe(JSON.stringify(t1.messages));
  });

  it("los datos identificativos no llegan al modelo", () => {
    const r = buildRequest({ history: [{ role: "user", content: "Mi DNI es 12345678Z" }, { role: "assistant", content: "Vale." }], userText: "Mi IBAN es ES91 2100 0418 4502 0005 1332", context: ctxA, effort: "low" });
    const sent = JSON.stringify(r.messages);
    expect(sent).not.toContain("12345678Z");
    expect(sent).not.toContain("2100 0418");
    expect(sent).toContain("[IBAN oculto]");
  });
});

describe("historial y esfuerzo", () => {
  it("como mucho los últimos mensajes, empezando por el usuario y sin pasar del tope de caracteres", () => {
    const long = Array.from({ length: 40 }, (_, i) => ({ role: (i % 2 ? "assistant" : "user") as "user" | "assistant", content: `m${i}` }));
    const w = trimHistory(long);
    expect(w.length).toBeLessThanOrEqual(HISTORY_MAX_MESSAGES);
    expect(w[0].role).toBe("user");
    expect(w[w.length - 1].content).toBe("m39");
    const huge = [{ role: "user" as const, content: "x".repeat(20_000) }, { role: "assistant" as const, content: "y".repeat(20_000) }, { role: "user" as const, content: "z" }];
    expect(trimHistory(huge).map((m) => m.content)).toEqual(["z"]);
  });

  it("siempre conserva el último mensaje del usuario, recortado, aunque supere el tope (nunca una petición vacía)", () => {
    // Varias preguntas sin respuesta guardada (errores) se unen en un solo turno del usuario más largo que el tope.
    const unanswered = Array.from({ length: 8 }, (_, i) => ({ role: "user" as const, content: `${i}`.repeat(4_000) }));
    const w = trimHistory([...unanswered, { role: "user", content: "pregunta final" }]);
    expect(w).toHaveLength(1);
    expect(w[0].role).toBe("user");
    expect(w[0].content.endsWith("pregunta final")).toBe(true);
    expect(w[0].content.length).toBeLessThanOrEqual(HISTORY_LAST_USER_MAX_CHARS + 1);
    const r = buildRequest({ history: unanswered, userText: "pregunta final", context: ctxA, effort: "low" });
    expect(r.messages.map((m) => m.role)).toEqual(["user", "system"]);
    expect(String(r.messages[0].content).endsWith("pregunta final")).toBe(true);
  });

  it("low para dudas conceptuales; medium si hay cifras, plazos, datos propios o un asesor", () => {
    expect(pickEffort("¿Qué es el recargo de equivalencia?")).toBe("low");
    expect(pickEffort("¿Cuánto pago de cuota si gano 2.000 € al mes?")).toBe("medium");
    expect(pickEffort("¿Cuándo vence el próximo trimestral?")).toBe("medium");
    expect(pickEffort("Revisa mis datos")).toBe("medium");
    expect(pickEffort("Quiero hablar con un asesor")).toBe("medium");
  });
});

describe("minimización de datos", () => {
  it("oculta DNI, NIE, NIF de entidad, IBAN, correo y teléfono, y respeta importes y modelos", () => {
    const { text, redacted } = redactPersonalData("DNI 12345678-Z, NIE X1234567L, CIF B12345678, IBAN ES9121000418450200051332, correo ana@example.com, móvil 612 345 678");
    expect(redacted).toBe(true);
    expect(text).not.toMatch(/12345678|X1234567|B12345678|ES91|ana@|612/);
    const plain = "Facturé 12.500,50 € en el 3T de 2026 y el 303 me sale a 1.234 €; tipo 21 %";
    expect(redactPersonalData(plain)).toEqual({ text: plain, redacted: false });
  });
});
