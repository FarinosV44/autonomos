import { Worker } from "node:worker_threads";

/**
 * Apertura del PKCS#12 en un hilo aparte (worker_threads) con plazo: node-forge deriva las claves en JavaScript puro y de forma
 * síncrona, así que un archivo con muchas iteraciones bloquearía el bucle de eventos del servidor. Aquí, si tarda más del plazo,
 * se termina el hilo (terminate() corta incluso un bucle síncrono) y el servidor sigue atendiendo.
 *
 * Dentro del hilo, además del análisis previo del llamante (inspectPkcs12Cost), cada derivación comprueba su número de
 * iteraciones antes de empezar (MAC y PBE de PKCS#12, PBKDF2), y PBKDF2 con SHA-1/2 usa la implementación nativa de Node a
 * través de la propia vía de forge (mismo tratamiento de la contraseña; unas 30 veces más rápida).
 *
 * El código del hilo va como texto (eval) para no depender de cómo empaquete Next.js un archivo aparte; carga node-forge desde
 * node_modules del directorio de trabajo, como el resto del servidor. Solo devuelve DER (clave PKCS#8 y certificados): los
 * objetos de node:crypto se crean en el hilo principal.
 */

export type WorkerFailure = "invalid_file" | "bad_password" | "too_costly" | "timeout" | "unavailable";
export type WorkerResult = { ok: true; keys: Buffer[]; certs: Buffer[] } | { ok: false; code: WorkerFailure };

/** Aperturas simultáneas como mucho (el alojamiento limita hilos por proceso). */
export const MAX_CONCURRENT_PARSES = 2;
const MAX_ITEMS = 16;

const WORKER_SOURCE = `
"use strict";
const { parentPort, workerData } = require("node:worker_threads");
function run() {
  const forge = require("node-forge");
  const max = workerData.maxIterations;
  const guard = (n) => {
    if (!(n >= 1 && n <= max)) { const e = new Error("iteration_cap"); e.code = "too_costly"; throw e; }
  };
  const p12Kdf = forge.pkcs12.generateKey;
  forge.pkcs12.generateKey = function (pw, salt, id, iter, n, md) { guard(iter); return p12Kdf.call(this, pw, salt, id, iter, n, md); };
  const pbeKdf = forge.pki.pbe.generatePkcs12Key;
  forge.pki.pbe.generatePkcs12Key = function (pw, salt, id, iter, n, md) { guard(iter); return pbeKdf.call(this, pw, salt, id, iter, n, md); };
  const pbkdf2 = forge.pkcs5.pbkdf2;
  const NATIVE = new Set(["sha1", "sha256", "sha384", "sha512"]);
  forge.pkcs5.pbkdf2 = function (p, s, c, dkLen, md, cb) {
    guard(c);
    if (md && typeof md === "object" && NATIVE.has(md.algorithm)) md = md.algorithm;
    return pbkdf2.call(this, p, s, c, dkLen, md, cb);
  };

  const data = Buffer.from(workerData.data);
  let p12;
  try {
    const asn = forge.asn1.fromDer(forge.util.createBuffer(data.toString("binary")), true);
    p12 = forge.pkcs12.pkcs12FromAsn1(asn, true, workerData.password);
  } catch (e) {
    if (e && e.code === "too_costly") return { ok: false, code: "too_costly" };
    const m = e instanceof Error ? e.message : "";
    return { ok: false, code: /password|MAC could not be verified|decrypt/i.test(m) ? "bad_password" : "invalid_file" };
  }
  const der = (asn) => Buffer.from(forge.asn1.toDer(asn).getBytes(), "binary");
  const keys = [];
  const certs = [];
  try {
    for (const type of [forge.pki.oids.pkcs8ShroudedKeyBag, forge.pki.oids.keyBag]) {
      for (const bag of p12.getBags({ bagType: type })[type] || []) {
        // forge solo convierte claves RSA; para las demás deja el PrivateKeyInfo en bag.asn1. Las dos vías acaban en PKCS#8 DER.
        const info = bag.key ? forge.pki.wrapRsaPrivateKey(forge.pki.privateKeyToAsn1(bag.key)) : bag.asn1;
        if (info) keys.push(der(info));
      }
    }
    for (const bag of p12.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag] || []) {
      const asn = bag.cert ? forge.pki.certificateToAsn1(bag.cert) : bag.asn1;
      if (asn) certs.push(der(asn));
    }
  } catch (e) {
    return { ok: false, code: "invalid_file" };
  }
  return { ok: true, keys, certs };
}
let out;
try { out = run(); } catch (e) { out = { ok: false, code: e && e.code === "too_costly" ? "too_costly" : "invalid_file" }; }
parentPort.postMessage(out);
`;

let running = 0;

const FAILURES = new Set<WorkerFailure>(["invalid_file", "bad_password", "too_costly"]);

function sanitize(m: unknown): WorkerResult {
  if (!m || typeof m !== "object") return { ok: false, code: "invalid_file" };
  const r = m as { ok?: unknown; code?: unknown; keys?: unknown; certs?: unknown };
  if (r.ok === true && Array.isArray(r.keys) && Array.isArray(r.certs) && r.keys.length <= MAX_ITEMS && r.certs.length <= MAX_ITEMS) {
    const all = [...r.keys, ...r.certs];
    if (all.every((x) => x instanceof Uint8Array)) {
      return { ok: true, keys: (r.keys as Uint8Array[]).map((x) => Buffer.from(x)), certs: (r.certs as Uint8Array[]).map((x) => Buffer.from(x)) };
    }
  }
  if (r.ok === false && typeof r.code === "string" && FAILURES.has(r.code as WorkerFailure)) return { ok: false, code: r.code as WorkerFailure };
  return { ok: false, code: "invalid_file" };
}

/** Abre el PKCS#12 en un hilo aparte con tope de iteraciones por derivación y plazo total. */
export async function openPkcs12InWorker(data: Buffer, password: string, opts: { maxIterations: number; timeoutMs: number }): Promise<WorkerResult> {
  if (running >= MAX_CONCURRENT_PARSES) return { ok: false, code: "unavailable" };
  running++;
  try {
    return await new Promise<WorkerResult>((resolve) => {
      let settled = false;
      let worker: Worker | null = null;
      let timer: NodeJS.Timeout | undefined;
      const finish = (r: WorkerResult) => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        if (worker) void worker.terminate().catch(() => undefined);
        resolve(r);
      };
      timer = setTimeout(() => finish({ ok: false, code: "timeout" }), Math.max(1, opts.timeoutMs));
      try {
        worker = new Worker(WORKER_SOURCE, {
          eval: true,
          workerData: { data: new Uint8Array(data), password, maxIterations: opts.maxIterations },
          resourceLimits: { maxOldGenerationSizeMb: 64, maxYoungGenerationSizeMb: 16, stackSizeMb: 4 },
          stdout: true,
          stderr: true,
        });
      } catch {
        finish({ ok: false, code: "unavailable" });
        return;
      }
      worker.once("message", (m) => finish(sanitize(m)));
      worker.once("error", (e) => {
        // Sin datos del archivo ni de la contraseña: solo el tipo de fallo.
        console.error("[verifactu] el hilo del PKCS#12 ha fallado", { code: e instanceof Error ? e.name : "desconocido" });
        finish({ ok: false, code: "unavailable" });
      });
      worker.once("exit", () => finish({ ok: false, code: "unavailable" }));
    });
  } finally {
    running--;
  }
}
