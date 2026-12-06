import { describe, expect, it } from "vitest";
import { canonicalHostRedirect } from "@/lib/security/canonical-host";

const base: { siteUrl: string; proto: string | null; pathname: string; search: string; method: string } = { siteUrl: "https://asesoriafiscaldigital.es", proto: "https", pathname: "/precios/", search: "", method: "GET" };
const go = (o: Partial<typeof base> & { host: string | null }) => canonicalHostRedirect({ ...base, ...o });

describe("redirección al host canónico", () => {
  it("www → raíz con 301 y conserva ruta y consulta", () => {
    expect(go({ host: "www.asesoriafiscaldigital.es", pathname: "/guias/x/", search: "?a=1" })).toEqual({ url: "https://asesoriafiscaldigital.es/guias/x/?a=1", status: 301 });
  });
  it("www sin barra final: un solo salto (barra incluida)", () => {
    expect(go({ host: "www.asesoriafiscaldigital.es", pathname: "/precios" })?.url).toBe("https://asesoriafiscaldigital.es/precios/");
    expect(go({ host: "www.asesoriafiscaldigital.es", pathname: "/" })?.url).toBe("https://asesoriafiscaldigital.es/");
  });
  it("no añade barra a ficheros ni a APIs", () => {
    expect(go({ host: "www.asesoriafiscaldigital.es", pathname: "/llms.txt" })?.url).toBe("https://asesoriafiscaldigital.es/llms.txt");
    expect(go({ host: "www.asesoriafiscaldigital.es", pathname: "/api/mcp" })?.url).toBe("https://asesoriafiscaldigital.es/api/mcp");
  });
  it("un POST conserva el método (308)", () => {
    expect(go({ host: "www.asesoriafiscaldigital.es", pathname: "/api/mcp", method: "POST" })?.status).toBe(308);
  });
  it("http://www → https raíz en un salto", () => {
    expect(go({ host: "www.asesoriafiscaldigital.es", proto: "http" })?.url).toBe("https://asesoriafiscaldigital.es/precios/");
  });
  it("el dominio raíz nunca se redirige a sí mismo, venga como venga X-Forwarded-Proto (sin bucle 301)", () => {
    // Next rellena la cabecera con «http» si el proxy del hosting no la envía: redirigir por ella sería un bucle.
    for (const proto of ["http", "https", null, "http, https"]) expect(go({ host: "asesoriafiscaldigital.es", proto })).toBeNull();
    expect(go({ host: "asesoriafiscaldigital.es", proto: "http", pathname: "/precios" })).toBeNull();
  });
  it("otros hosts (local, staging, mcp./api.) no se tocan", () => {
    expect(go({ host: "localhost:3217", proto: "http" })).toBeNull();
    expect(go({ host: "mcp.asesoriafiscaldigital.es", proto: "http" })).toBeNull();
    expect(go({ host: "staging.ejemplo.test", proto: "http" })).toBeNull();
  });
  it("sin dominio público configurado (local) no redirige nunca", () => {
    expect(canonicalHostRedirect({ ...base, siteUrl: "http://localhost:3217", host: "www.localhost", proto: "http" })).toBeNull();
    expect(canonicalHostRedirect({ ...base, siteUrl: "no es una url", host: "www.x.es", proto: "http" })).toBeNull();
  });
  it("un host que solo empieza igual no se confunde con www", () => {
    expect(go({ host: "www.asesoriafiscaldigital.es.evil.test" })).toBeNull();
  });
});
