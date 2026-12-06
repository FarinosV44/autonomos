import { afterEach, describe, expect, it, vi } from "vitest";
import { loginNext } from "@/lib/supabase/proxy";

const req = (pathname: string, search = "") => ({ nextUrl: { pathname, search } });

describe("loginNext (destino tras iniciar sesión)", () => {
  it("conserva la consulta: /app/plan/?plan=digital", () => {
    expect(loginNext(req("/app/plan/", "?plan=digital"))).toBe(`?next=${encodeURIComponent("/app/plan/?plan=digital")}`);
    expect(decodeURIComponent(loginNext(req("/app/plan/", "?plan=digital&interval=year")).slice(6))).toBe("/app/plan/?plan=digital&interval=year");
  });
  it("sin consulta, solo la ruta", () => {
    expect(loginNext(req("/app/facturas/"))).toBe(`?next=${encodeURIComponent("/app/facturas/")}`);
  });
  it("sigue siendo una ruta interna: lo que no lo es cae en /app/", () => {
    for (const p of ["//evil.example/x", "/\\evil.example", "https://evil.example/"]) expect(loginNext(req(p))).toBe(`?next=${encodeURIComponent("/app/")}`);
  });
  it("la consulta no saca del sitio", () => {
    const next = decodeURIComponent(loginNext(req("/app/", "?next=https://evil.example/&x=//evil.example")).slice(6));
    expect(next.startsWith("/app/?")).toBe(true);
    expect(new URL(next, "https://sitio.test").origin).toBe("https://sitio.test");
  });
});

describe("atributos de las cookies de sesión", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });
  const load = async () => (await import("@/lib/supabase/cookie-options")).SESSION_COOKIE_OPTIONS;

  it("producción: secure, sameSite lax y ruta /; sin httpOnly (el navegador lee la sesión) ni maxAge propio", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.resetModules();
    const o = await load();
    expect(o).toEqual({ path: "/", sameSite: "lax", secure: true });
    expect(o).not.toHaveProperty("httpOnly");
    expect(o).not.toHaveProperty("maxAge");
  });
  it("desarrollo y pruebas: sin secure (http://localhost)", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.resetModules();
    expect((await load()).secure).toBe(false);
  });
});
