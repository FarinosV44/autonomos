/**
 * Importación documental masiva en el navegador (src/lib/documents/upload-client.ts): comprobación previa, reparto del cupo
 * de lecturas, envío de un archivo con reintento ante el límite por minuto y cola con concurrencia acotada.
 */
import { describe, expect, it } from "vitest";
import { BULK_CONCURRENCY, BULK_MAX_FILES, defaultSleep, MAX_RETRIES, MAX_WAIT_S, precheckFile, quotaSplit, retryWait, runQueue, sendFile, STANDARD_MAX_FILES } from "@/lib/documents/upload-client";

const file = (name = "a.png", type = "image/png") => new File([new Uint8Array([1, 2, 3])], name, { type });
const json = (status: number, body: unknown, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
const created = { results: [{ ok: true, id: "z", status: "uploaded" }] };

describe("precheckFile", () => {
  it("rechaza vacío, más de 15 MB y formatos que no son foto ni PDF; acepta fotos y PDF", () => {
    expect(precheckFile({ name: "a.png", size: 0, type: "image/png" })).toMatch(/vacío/);
    expect(precheckFile({ name: "a.png", size: 15 * 1024 * 1024 + 1, type: "image/png" })).toMatch(/15 MB/);
    expect(precheckFile({ name: "a.docx", size: 10, type: "application/msword" })).toMatch(/Formato/);
    expect(precheckFile({ name: "a.exe", size: 10, type: "" })).toMatch(/Formato/);
    expect(precheckFile({ name: "a.png", size: 10, type: "image/png" })).toBeNull();
    expect(precheckFile({ name: "FACTURA.PDF", size: 10, type: "application/pdf" })).toBeNull();
    expect(precheckFile({ name: "IMG_1.HEIC", size: 10, type: "" })).toBeNull();
  });
  it("los topes de tanda: 50 en masiva y menos en el cargador estándar", () => {
    expect(BULK_MAX_FILES).toBe(50);
    expect(STANDARD_MAX_FILES).toBeLessThan(BULK_MAX_FILES);
  });
});

describe("quotaSplit: cuántos se leerán y cuántos quedarán pendientes", () => {
  it("reparte según las lecturas que quedan", () => {
    expect(quotaSplit(50, 30)).toEqual({ readable: 30, waiting: 20 });
    expect(quotaSplit(10, 10)).toEqual({ readable: 10, waiting: 0 });
    expect(quotaSplit(10, 99)).toEqual({ readable: 10, waiting: 0 });
    expect(quotaSplit(10, 0)).toEqual({ readable: 0, waiting: 10 });
    expect(quotaSplit(10, -3)).toEqual({ readable: 0, waiting: 10 });
    expect(quotaSplit(10, null)).toEqual({ readable: 10, waiting: 0 });
  });
});

describe("retryWait", () => {
  it("usa Retry-After, acotado, o 5 s por defecto", () => {
    expect(retryWait("12")).toBe(12);
    expect(retryWait("9999")).toBe(MAX_WAIT_S);
    expect(retryWait(null)).toBe(5);
    expect(retryWait("abc")).toBe(5);
  });
});

describe("sendFile (mismo endpoint de siempre, un archivo por petición)", () => {
  it("subido, repetido y rechazado con su motivo", async () => {
    const ok = await sendFile(file(), { fetcher: async () => json(201, { results: [{ name: "a.png", ok: true, id: "x", status: "uploaded" }] }) });
    expect(ok).toEqual({ kind: "uploaded", id: "x" });
    const dup = await sendFile(file(), { fetcher: async () => json(201, { results: [{ name: "a.png", ok: true, id: "y", status: "duplicate" }] }) });
    expect(dup).toEqual({ kind: "duplicate", id: "y" });
    const bad = await sendFile(file(), { fetcher: async () => json(422, { results: [{ name: "a.png", ok: false, error: "Formato no admitido" }] }) });
    expect(bad).toEqual({ kind: "rejected", message: "Formato no admitido" });
    const store = await sendFile(file(), { fetcher: async () => json(413, { error: "Has llegado al almacenamiento de tu plan." }) });
    expect(store).toEqual({ kind: "rejected", message: "Has llegado al almacenamiento de tu plan." });
  });

  it("envía un solo archivo en el campo «files», por POST con las credenciales de la sesión", async () => {
    let seen: { url: string; init: RequestInit } | null = null;
    await sendFile(file("t.png"), {
      fetcher: async (url, init) => {
        seen = { url: String(url), init: init! };
        return json(201, created);
      },
    });
    expect(seen!.url).toBe("/api/documentos/subir");
    expect(seen!.init.method).toBe("POST");
    expect(seen!.init.credentials).toBe("same-origin");
    expect((seen!.init.body as FormData).getAll("files")).toHaveLength(1);
  });

  it("límite por minuto (429): espera lo que dice Retry-After y reintenta; luego sube", async () => {
    const waits: number[] = [];
    let n = 0;
    const out = await sendFile(file(), {
      sleep: async (ms) => void waits.push(ms),
      fetcher: async () => (n++ < 2 ? json(429, { error: "espera", code: "rate_minute" }, { "Retry-After": "20" }) : json(201, created)),
    });
    expect(out).toEqual({ kind: "uploaded", id: "z" });
    expect(waits).toEqual([20_000, 20_000]);
  });

  it("si el límite persiste, se rinde tras los reintentos con el mensaje del servidor", async () => {
    let n = 0;
    const out = await sendFile(file(), {
      sleep: async () => {},
      fetcher: async () => {
        n++;
        return json(429, { error: "espera", code: "rate_minute" }, { "Retry-After": "1" });
      },
    });
    expect(out).toEqual({ kind: "rejected", message: "espera" });
    expect(n).toBe(MAX_RETRIES + 1);
  });

  it("límite diario (429 rate_day): no reintenta y avisa de que hay que parar la cola", async () => {
    let n = 0;
    const out = await sendFile(file(), {
      sleep: async () => {},
      fetcher: async () => {
        n++;
        return json(429, { error: "máximo diario", code: "rate_day" }, { "Retry-After": "3600" });
      },
    });
    expect(out).toEqual({ kind: "day_limit", message: "máximo diario" });
    expect(n).toBe(1);
  });

  it("503 de «función apagada» (sin Retry-After) no se reintenta; el de «subidas en curso» (con Retry-After) sí", async () => {
    let n = 0;
    const off = await sendFile(file(), {
      sleep: async () => {},
      fetcher: async () => {
        n++;
        return json(503, { error: "no disponible" });
      },
    });
    expect([off.kind, n]).toEqual(["rejected", 1]);
    let m = 0;
    const busy = await sendFile(file(), { sleep: async () => {}, fetcher: async () => (m++ === 0 ? json(503, { error: "muchas" }, { "Retry-After": "5" }) : json(201, created)) });
    expect(busy.kind).toBe("uploaded");
  });

  it("«Parar» durante la espera de un reintento: la espera se interrumpe y NO se vuelve a enviar", async () => {
    const ctl = new AbortController();
    let sent = 0;
    const started = Date.now();
    const out = await sendFile(file(), {
      signal: ctl.signal,
      // La espera real (defaultSleep) con un Retry-After largo: abortar la corta al instante.
      sleep: (ms, signal) => {
        setTimeout(() => ctl.abort(), 5);
        return defaultSleep(ms, signal);
      },
      fetcher: async () => {
        sent++;
        return json(429, { error: "espera", code: "rate_minute" }, { "Retry-After": "60" });
      },
    });
    expect(out).toEqual({ kind: "stopped" });
    expect(sent).toBe(1);
    expect(Date.now() - started).toBeLessThan(2_000);
  });

  it("«Parar» con la petición en vuelo: no es un error, puede haberse subido (revisa la bandeja)", async () => {
    const ctl = new AbortController();
    const out = await sendFile(file(), {
      signal: ctl.signal,
      fetcher: async () => {
        ctl.abort();
        throw new DOMException("aborted", "AbortError");
      },
    });
    expect(out).toEqual({ kind: "unknown", message: "Puede que se haya subido: revisa la bandeja de documentos." });
  });

  it("defaultSleep termina enseguida si la señal ya está abortada", async () => {
    const ctl = new AbortController();
    ctl.abort();
    const t = Date.now();
    await defaultSleep(60_000, ctl.signal);
    expect(Date.now() - t).toBeLessThan(500);
  });

  it("sin conexión: rechazado con mensaje, sin lanzar", async () => {
    const out = await sendFile(file(), {
      fetcher: async () => {
        throw new TypeError("network");
      },
    });
    expect(out).toEqual({ kind: "rejected", message: "Sin conexión: vuelve a intentarlo." });
  });
});

describe("runQueue", () => {
  const tick = () => new Promise((r) => setTimeout(r, 1));

  it("nunca supera la concurrencia pedida, respeta el orden de salida y los procesa todos", async () => {
    let active = 0;
    let peak = 0;
    const started: number[] = [];
    const idx = Array.from({ length: 12 }, (_, i) => i);
    const left = await runQueue(
      idx,
      async (i) => {
        started.push(i);
        active++;
        peak = Math.max(peak, active);
        await tick();
        active--;
      },
      BULK_CONCURRENCY,
      () => false,
    );
    expect(left).toEqual([]);
    expect(peak).toBeLessThanOrEqual(BULK_CONCURRENCY);
    expect(started).toEqual(idx);
  });

  it("si hay que parar, no empieza más y devuelve los que quedaron sin empezar", async () => {
    let stop = false;
    const done: number[] = [];
    const left = await runQueue(
      [0, 1, 2, 3, 4, 5],
      async (i) => {
        done.push(i);
        await tick();
        if (i === 1) stop = true;
      },
      1,
      () => stop,
    );
    expect(done).toEqual([0, 1]);
    expect(left).toEqual([2, 3, 4, 5]);
  });

  it("una cola vacía no hace nada", async () => {
    expect(await runQueue([], async () => {}, 2, () => false)).toEqual([]);
  });
});

describe("«Parar» mientras se lee la respuesta", () => {
  it("si se aborta con la respuesta a medias, queda «sin confirmar» (el servidor pudo guardarlo), no «no subido»", async () => {
    const ctrl = new AbortController();
    const fetcher = async () => {
      ctrl.abort();
      return new Response("{", { status: 201, headers: { "content-type": "application/json" } });
    };
    const out = await sendFile(new File([new Uint8Array([1, 2, 3])], "a.png", { type: "image/png" }), { fetcher, signal: ctrl.signal });
    expect(out.kind).toBe("unknown");
  });
});
