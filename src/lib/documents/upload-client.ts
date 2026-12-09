/**
 * Lógica del navegador para subir documentos en tanda (importación documental masiva): comprobación previa, reparto del
 * cupo de lecturas, envío de un archivo al endpoint de siempre (POST /api/documentos/subir, que lo comprueba TODO de
 * nuevo) con reintento educado ante el límite por minuto, y cola con poca concurrencia. Sin React ni DOM: se prueba en
 * tests/unit/document-bulk.test.ts. Nada de esto sustituye al servidor: es solo para avisar antes y ordenar la subida.
 */

/** Límites que también comprueba el servidor (aquí solo para avisar antes de subir). */
export const MAX_BYTES = 15 * 1024 * 1024;
export const ACCEPT = "image/*,application/pdf";
export const ACCEPT_EXT = /\.(jpe?g|png|webp|heic|heif|pdf)$/i;
/** Archivos por tanda en la importación masiva y subidas simultáneas (el servidor admite 6 en curso en todo el proceso). */
export const BULK_MAX_FILES = 50;
/** Archivos que acepta de golpe el cargador de siempre (los planes sin importación masiva suben 10 al minuto). */
export const STANDARD_MAX_FILES = 10;
export const BULK_CONCURRENCY = 2;
/** Reintentos tras un 429 por minuto o un 503, esperando lo que diga Retry-After (como mucho MAX_WAIT_S). */
export const MAX_RETRIES = 3;
export const MAX_WAIT_S = 65;

/** Motivo local para rechazar un archivo antes de subirlo, o null si pasa (el servidor decide de verdad). */
export function precheckFile(f: { name: string; size: number; type?: string }): string | null {
  if (f.size === 0) return "El archivo está vacío.";
  if (f.size > MAX_BYTES) return "Pesa más de 15 MB.";
  if (f.type && !f.type.startsWith("image/") && f.type !== "application/pdf" && !ACCEPT_EXT.test(f.name)) return "Formato no admitido: foto o PDF.";
  if (!f.type && !ACCEPT_EXT.test(f.name)) return "Formato no admitido: foto o PDF.";
  return null;
}

/**
 * Reparto del cupo de lecturas ANTES de empezar: cuántos archivos se leerán y cuántos se subirán pero quedarán a la
 * espera (process.ts los deja «pendientes» con el motivo quota_exceeded hasta que haya cupo). `left` nulo = no se sabe.
 */
export function quotaSplit(total: number, left: number | null): { readable: number; waiting: number } {
  if (left === null) return { readable: total, waiting: 0 };
  const readable = Math.max(0, Math.min(total, Math.floor(left)));
  return { readable, waiting: total - readable };
}

/**
 * Lecturas que se pueden hacer HOY: el menor entre las del cupo (mes o prueba, con paquetes) y las llamadas al modelo que
 * quedan en el tope diario (DAILY_CALLS, por usuario y día de Madrid). `binding` dice cuál manda, para explicarlo. Una
 * lectura que se repite con el modelo grande gasta dos llamadas, así que el número es un máximo.
 */
export function readBudget(quotaLeft: number | null, dailyLeft: number | null): { left: number | null; binding: "month" | "day" | null } {
  if (quotaLeft === null && dailyLeft === null) return { left: null, binding: null };
  if (quotaLeft === null) return { left: Math.max(0, dailyLeft!), binding: "day" };
  if (dailyLeft === null) return { left: Math.max(0, quotaLeft), binding: "month" };
  return dailyLeft < quotaLeft ? { left: Math.max(0, dailyLeft), binding: "day" } : { left: Math.max(0, quotaLeft), binding: "month" };
}

export type SendOutcome =
  | { kind: "uploaded"; id?: string }
  | { kind: "duplicate"; id?: string }
  | { kind: "rejected"; message: string }
  /** Parado por el usuario antes de enviarlo (o durante la espera de un reintento): seguro que NO se ha guardado. */
  | { kind: "stopped" }
  /** Parado con la petición en vuelo: puede haberse guardado o no. */
  | { kind: "unknown"; message: string }
  /** Límite de subidas de 24 h: no tiene sentido seguir con el resto de la cola. */
  | { kind: "day_limit"; message: string };

type UploadJson = { results?: Array<{ ok: boolean; id?: string; status?: string; error?: string }>; error?: string; code?: string };

export interface SendDeps {
  fetcher?: typeof fetch;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  signal?: AbortSignal;
}

/** Espera `ms`; si se aborta la señal, termina enseguida (la cola no sigue dormida tras «Parar»). */
export const defaultSleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal?.aborted) return resolve();
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal?.addEventListener("abort", done, { once: true });
  });

/** Segundos que pide Retry-After (acotados), o un valor prudente. */
export function retryWait(header: string | null): number {
  const n = Number(header);
  return Number.isFinite(n) && n > 0 ? Math.min(Math.ceil(n), MAX_WAIT_S) : 5;
}

/** Envía UN archivo. Reintenta (con espera) el límite por minuto y el 503 de «muchas subidas en curso»; el resto, tal cual. */
export async function sendFile(file: File, deps: SendDeps = {}): Promise<SendOutcome> {
  const fetcher = deps.fetcher ?? fetch;
  const sleep = deps.sleep ?? defaultSleep;
  for (let attempt = 0; ; attempt++) {
    if (deps.signal?.aborted) return { kind: "stopped" };
    let res: Response;
    try {
      const body = new FormData();
      body.append("files", file, file.name || "foto.jpg");
      res = await fetcher("/api/documentos/subir", { method: "POST", body, credentials: "same-origin", signal: deps.signal });
    } catch {
      if (deps.signal?.aborted) return { kind: "unknown", message: "Puede que se haya subido: revisa la bandeja de documentos." };
      return { kind: "rejected", message: "Sin conexión: vuelve a intentarlo." };
    }
    const json = (await res.json().catch(() => null)) as UploadJson | null;
    // «Parar» mientras se leía la respuesta: el servidor pudo guardarlo.
    if (json === null && deps.signal?.aborted) return { kind: "unknown", message: "Puede que se haya subido: revisa la bandeja de documentos." };
    const r = json?.results?.[0];
    if (r?.ok && r.status === "duplicate") return { kind: "duplicate", id: r.id };
    if (r?.ok) return { kind: "uploaded", id: r.id };
    const message = r?.error ?? json?.error ?? "No se ha podido subir.";
    if (res.status === 429 && json?.code === "rate_day") return { kind: "day_limit", message };
    // El 503 de «función apagada» no trae Retry-After (no se arregla esperando); el de «muchas subidas en curso» sí.
    const transient = res.status === 429 || (res.status === 503 && res.headers.has("Retry-After"));
    if (transient && attempt < MAX_RETRIES && !deps.signal?.aborted) {
      await sleep(retryWait(res.headers.get("Retry-After")) * 1000, deps.signal);
      continue;
    }
    return { kind: "rejected", message };
  }
}

/**
 * Cola con poca concurrencia: lanza `worker` sobre cada índice, como mucho `concurrency` a la vez y en orden. Se detiene
 * (no empieza más) si `shouldStop()` es verdadero. Devuelve los índices que NO llegó a empezar.
 */
export async function runQueue(indices: number[], worker: (index: number) => Promise<void>, concurrency: number, shouldStop: () => boolean): Promise<number[]> {
  let next = 0;
  const lanes = Array.from({ length: Math.max(1, Math.min(concurrency, indices.length)) }, async () => {
    while (next < indices.length && !shouldStop()) {
      const i = indices[next++];
      await worker(i);
    }
  });
  await Promise.all(lanes);
  return indices.slice(next);
}
