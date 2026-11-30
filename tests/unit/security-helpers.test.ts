import { describe, expect, it } from "vitest";
import { RateLimiter, clientIp, rateLimitKeyForIp } from "@cuadra/shared";
import { safeNext } from "@/lib/safe-next";
import { readJson } from "@/server/http";

describe("safeNext: sin redirecciones abiertas", () => {
  it.each(["https://evil.com", "javascript:alert(1)", "evil.com", "//evil.com", "/\\evil.com", "/\t/evil.com", "/\n/evil.com", "/\r/evil.com", "", null])(
    "rechaza %j",
    (n) => expect(safeNext(n as string | null)).toBe("/app/"),
  );
  it("conserva rutas internas con consulta", () => expect(safeNext("/app/facturas/?q=1#x")).toBe("/app/facturas/?q=1#x"));
  it.each(["/%09/evil.com", "/%0A/evil.com", "/./\\evil.com", "/\t\\evil.com"])("%j nunca sale del sitio", (n) => {
    const out = safeNext(n);
    expect(out.startsWith("/")).toBe(true);
    expect(new URL(out, "https://a.es").origin).toBe("https://a.es");
  });
});

describe("límite de peticiones", () => {
  it("agrupa IPv6 por /64", () => {
    expect(rateLimitKeyForIp("2001:db8:1:2:aaaa::1")).toBe(rateLimitKeyForIp("2001:db8:1:2:bbbb:cccc:dddd:eeee"));
    expect(rateLimitKeyForIp("2001:db8:1:3::1")).not.toBe(rateLimitKeyForIp("2001:db8:1:2::1"));
    expect(rateLimitKeyForIp("::ffff:1.2.3.4")).toBe("1.2.3.4");
    expect(clientIp(new Headers({ "x-forwarded-for": "2001:db8:1:2::99" }))).toBe("2001:db8:1:2::/64");
  });
  it("el mapa de claves tiene tamaño acotado", () => {
    const rl = new RateLimiter(5, 60_000, 1000);
    for (let i = 0; i < 5000; i++) rl.check(`k${i}`, 1_000);
    expect(rl.size).toBeLessThanOrEqual(1000);
  });
});

describe("readJson", () => {
  it("corta un cuerpo sin Content-Length que supera el límite", async () => {
    const big = new ReadableStream<Uint8Array>({
      start(c) {
        for (let i = 0; i < 100; i++) c.enqueue(new Uint8Array(1024).fill(32));
        c.close();
      },
    });
    const req = new Request("http://x/", { method: "POST", body: big, duplex: "half" } as RequestInit);
    expect(await readJson(req, 8 * 1024)).toEqual({ ok: false, message: "Cuerpo demasiado grande" });
  });
  it("lee JSON normal", async () => {
    expect(await readJson(new Request("http://x/", { method: "POST", body: '{"a":1}' }))).toEqual({ ok: true, value: { a: 1 } });
  });
});

describe("normalizeIp: la clave del límite no se puede inflar", () => {
  it("quita el puerto y los corchetes", async () => {
    const { normalizeIp } = await import("@cuadra/shared");
    expect(normalizeIp("203.0.113.7:50001")).toBe("203.0.113.7");
    expect(normalizeIp("[2001:db8::1]:443")).toBe("2001:db8::1");
    expect(normalizeIp("fe80::1%eth0")).toBe("fe80::1");
  });
  it("valores no IP o enormes van a un único cubo", () => {
    expect(clientIp(new Headers({ "x-forwarded-for": "hola" }))).toBe("invalid");
    expect(clientIp(new Headers({ "x-forwarded-for": "x".repeat(8000) }))).toBe("invalid");
    const a = clientIp(new Headers({ "x-forwarded-for": "203.0.113.7:1" }));
    const b = clientIp(new Headers({ "x-forwarded-for": "203.0.113.7:2" }));
    expect(a).toBe(b);
  });
});
