import "server-only";
import { request } from "node:https";
import type { AeatEnvironment } from "@/lib/verifactu";

/**
 * Transporte HTTPS con TLS mutuo (certificado del titular) al servicio VERI*FACTU de la AEAT. Solo envía y devuelve el cuerpo:
 * la interpretación está en soap.ts y los reintentos en remission.ts.
 *
 * Direcciones del WSDL oficial (SistemaFacturacion.wsdl, servicio sfVerifactu, puertos para certificado de persona o
 * representante; los de «sello» no se usan). PREPRODUCCIÓN salvo VERIFACTU_ENV=production (aeatEnvironmentFromEnv).
 */
export const AEAT_VERIFACTU_ENDPOINTS: Record<AeatEnvironment, string> = {
  preproduction: "https://prewww1.aeat.es/wlpl/TIKE-CONT/ws/SistemaFacturacion/VerifactuSOAP",
  production: "https://www1.agenciatributaria.gob.es/wlpl/TIKE-CONT/ws/SistemaFacturacion/VerifactuSOAP",
};

export interface TransportRequest {
  url: string;
  body: string;
  keyPem: string;
  certPem: string;
}

export interface TransportResponse {
  status: number;
  body: string;
}

/** Fallo de red (sin respuesta HTTP): conexión, TLS, tiempo agotado o respuesta demasiado grande. */
export class TransportError extends Error {
  constructor(public readonly code: string) {
    super(`verifactu: transporte ${code}`);
    this.name = "TransportError";
  }
}

export type Transport = (req: TransportRequest) => Promise<TransportResponse>;

const MAX_RESPONSE_BYTES = 5_000_000;

/**
 * `idleTimeoutMs`: sin actividad en el socket (por defecto 60 s). `deadlineMs`: plazo total de la petición, de la conexión al
 * último byte (por defecto 120 s; 3 intentos caben de sobra en el bloqueo de la cadena, LEASE_SECONDS = 600). `ca`: solo para
 * pruebas con un servidor local; sin él, el almacén de raíces de Node.
 */
export function httpsTransport(opts: { idleTimeoutMs?: number; deadlineMs?: number; ca?: string } = {}): Transport {
  const idleTimeoutMs = opts.idleTimeoutMs ?? 60_000;
  const deadlineMs = opts.deadlineMs ?? 120_000;
  return (req) =>
    new Promise<TransportResponse>((resolveOuter, rejectOuter) => {
      let deadline: NodeJS.Timeout | undefined;
      const resolve = (v: TransportResponse) => {
        clearTimeout(deadline);
        resolveOuter(v);
      };
      const reject = (e: unknown) => {
        clearTimeout(deadline);
        rejectOuter(e);
      };
      const url = new URL(req.url);
      if (url.protocol !== "https:") return reject(new TransportError("not_https"));
      const payload = Buffer.from(req.body, "utf8");
      const r = request(
        {
          protocol: "https:",
          hostname: url.hostname,
          port: url.port || 443,
          path: url.pathname + url.search,
          method: "POST",
          key: req.keyPem,
          cert: req.certPem,
          minVersion: "TLSv1.2",
          ...(opts.ca ? { ca: opts.ca } : {}),
          rejectUnauthorized: true,
          agent: false,
          headers: { "Content-Type": "text/xml; charset=utf-8", SOAPAction: '""', "Content-Length": payload.length, Accept: "text/xml" },
        },
        (res) => {
          const chunks: Buffer[] = [];
          let size = 0;
          res.on("data", (c: Buffer) => {
            size += c.length;
            if (size > MAX_RESPONSE_BYTES) {
              res.destroy();
              reject(new TransportError("response_too_large"));
              return;
            }
            chunks.push(c);
          });
          res.on("end", () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString("utf8") }));
          res.on("error", () => reject(new TransportError("response_error")));
        },
      );
      r.setTimeout(idleTimeoutMs, () => r.destroy(new TransportError("timeout")));
      // Plazo total: una respuesta que gotea nunca está inactiva, pero no puede alargar el envío sin fin.
      deadline = setTimeout(() => {
        const e = new TransportError("deadline");
        r.destroy(e);
        reject(e);
      }, deadlineMs);
      r.on("error", (e: Error & { code?: string }) => reject(e instanceof TransportError ? e : new TransportError(/^[A-Z_]{3,40}$/.test(e.code ?? "") ? e.code!.toLowerCase() : "network")));
      r.end(payload);
    });
}
