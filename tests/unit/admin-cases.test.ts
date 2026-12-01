import { beforeEach, describe, expect, it, vi } from "vitest";
import { ADMIN_NAV } from "@/components/admin/nav";
import { caseOrigin, parseCaseStatus, parseReplyBody, parseReplyStatus, CASE_REPLY_MAX } from "@/server/admin/cases-query";

describe("consultas: utilidades puras", () => {
  it("estado de la URL: solo valores conocidos", () => {
    expect(parseCaseStatus("waiting_client")).toBe("waiting_client");
    expect(parseCaseStatus(["closed", "x"])).toBe("closed");
    expect(parseCaseStatus("DROP TABLE")).toBeNull();
    expect(parseCaseStatus(undefined)).toBeNull();
  });
  it("estado de la respuesta: no se puede «reabrir» ni poner uno arbitrario", () => {
    expect(parseReplyStatus("closed")).toBe("closed");
    expect(parseReplyStatus("requested")).toBeNull();
    expect(parseReplyStatus(7)).toBeNull();
  });
  it("origen: el asistente tiene su service_id", () => {
    expect(caseOrigin("asistente-fiscal")).toBe("asistente");
    expect(caseOrigin("alta-autonomo")).toBe("cliente");
  });
  it("cuerpo de la respuesta: recorta, rechaza vacío y excesivo, normaliza saltos de línea", () => {
    expect(parseReplyBody("  hola\r\nmundo  ")).toEqual({ ok: true, body: "hola\nmundo" });
    expect(parseReplyBody("   ").ok).toBe(false);
    expect(parseReplyBody(null).ok).toBe(false);
    expect(parseReplyBody("x".repeat(CASE_REPLY_MAX + 1)).ok).toBe(false);
    expect(parseReplyBody("x".repeat(CASE_REPLY_MAX)).ok).toBe(true);
  });
  it("el menú del backoffice incluye «Consultas» con ruta de /admin/", () => {
    expect(ADMIN_NAV.flatMap((g) => g.items).some((i) => i.href === "/admin/consultas/" && i.label === "Consultas")).toBe(true);
  });
});

// --- Acciones: orden de las comprobaciones (origen → requireAdmin → validación → escritura → auditoría) ---
const ID = "11111111-1111-4111-8111-111111111111";
const MSG = "22222222-2222-4222-8222-222222222222";
const calls: string[] = [];
let host: { origin: string | null; host: string | null } = { origin: "https://asesoriafiscaldigital.es", host: "asesoriafiscaldigital.es" };
let isAdmin = true;
let replyOk = true;

vi.mock("next/headers", () => ({ headers: async () => ({ get: (k: string) => (k === "origin" ? host.origin : k === "host" ? host.host : null) }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));
vi.mock("@/server/admin/guard", () => ({
  requireAdmin: async () => {
    calls.push("requireAdmin");
    if (!isAdmin) throw new Error("NEXT_NOT_FOUND");
    return { user: { id: "admin-1", email: "a@x.test" }, db: {} };
  },
}));
vi.mock("@/server/admin/audit", () => ({
  logAdmin: async (_a: unknown, action: string, _p: string, opts: { meta?: Record<string, unknown> }) => {
    calls.push(`audit:${action}:${JSON.stringify(opts.meta ?? {})}`);
  },
}));
vi.mock("@/server/admin/cases", () => ({
  replyToCase: async (_a: unknown, _id: string, body: string, status: string | null) => {
    calls.push(`reply:${body}:${status}`);
    return replyOk ? { ok: true, messageId: MSG } : { ok: false, reason: "x" };
  },
  markMessageEmailed: async () => {
    calls.push("mark");
    return true;
  },
}));

async function run(fn: () => Promise<void>): Promise<string> {
  try {
    await fn();
    return "returned";
  } catch (e) {
    return (e as Error).message;
  }
}
const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};

describe("consultas: acciones del servidor", () => {
  beforeEach(() => {
    calls.length = 0;
    host = { origin: "https://asesoriafiscaldigital.es", host: "asesoriafiscaldigital.es" };
    isAdmin = true;
    replyOk = true;
  });

  it("un origen ajeno o ausente da 404 sin llegar a la guarda ni a la base de datos", async () => {
    const { replyCaseAction } = await import("@/app/admin/(protected)/consultas/actions");
    host = { origin: "https://evil.example", host: "asesoriafiscaldigital.es" };
    expect(await run(() => replyCaseAction(form({ case_id: ID, body: "hola" })))).toBe("NEXT_NOT_FOUND");
    host = { origin: null, host: "asesoriafiscaldigital.es" };
    expect(await run(() => replyCaseAction(form({ case_id: ID, body: "hola" })))).toBe("NEXT_NOT_FOUND");
    expect(calls).toEqual([]);
  });

  it("quien no es admin recibe 404 y no se escribe nada", async () => {
    const { replyCaseAction, markEmailedAction } = await import("@/app/admin/(protected)/consultas/actions");
    isAdmin = false;
    expect(await run(() => replyCaseAction(form({ case_id: ID, body: "hola" })))).toBe("NEXT_NOT_FOUND");
    expect(await run(() => markEmailedAction(form({ case_id: ID, message_id: MSG })))).toBe("NEXT_NOT_FOUND");
    expect(calls).toEqual(["requireAdmin", "requireAdmin"]);
  });

  it("valida el id, el cuerpo y el estado antes de escribir", async () => {
    const { replyCaseAction } = await import("@/app/admin/(protected)/consultas/actions");
    expect(await run(() => replyCaseAction(form({ case_id: "no-uuid", body: "hola" })))).toBe("NEXT_NOT_FOUND");
    expect(await run(() => replyCaseAction(form({ case_id: ID, body: "   " })))).toBe(`REDIRECT:/admin/consultas/${ID}/?r=vacio#respuesta`);
    expect(await run(() => replyCaseAction(form({ case_id: ID, body: "hola", status: "requested" })))).toBe(`REDIRECT:/admin/consultas/${ID}/?r=estado#respuesta`);
    expect(calls.some((c) => c.startsWith("reply:") || c.startsWith("audit:"))).toBe(false);
  });

  it("responde, audita sin guardar el texto y vuelve a la ficha", async () => {
    const { replyCaseAction } = await import("@/app/admin/(protected)/consultas/actions");
    expect(await run(() => replyCaseAction(form({ case_id: ID, body: "  Datos de Ana  ", status: "closed" })))).toBe(`REDIRECT:/admin/consultas/${ID}/?r=ok#respuesta`);
    expect(calls).toEqual(["requireAdmin", "reply:Datos de Ana:closed", 'audit:case.reply:{"chars":12,"status":"closed"}']);
    expect(calls.join(" ")).not.toMatch(/audit:[^ ]*Ana/);
  });

  it("si la base rechaza la respuesta no se audita como hecha", async () => {
    const { replyCaseAction } = await import("@/app/admin/(protected)/consultas/actions");
    replyOk = false;
    expect(await run(() => replyCaseAction(form({ case_id: ID, body: "hola" })))).toBe(`REDIRECT:/admin/consultas/${ID}/?r=error#respuesta`);
    expect(calls.some((c) => c.startsWith("audit:"))).toBe(false);
  });

  it("marcar como enviado audita el mensaje", async () => {
    const { markEmailedAction } = await import("@/app/admin/(protected)/consultas/actions");
    expect(await run(() => markEmailedAction(form({ case_id: ID, message_id: MSG })))).toBe(`REDIRECT:/admin/consultas/${ID}/?r=enviado#respuesta`);
    expect(calls).toEqual(["requireAdmin", "mark", "audit:case.email_marked:{}"]);
  });
});
