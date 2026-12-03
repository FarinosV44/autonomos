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

export function httpsTransport(opts: { timeoutMs?: number } = {}): Transport {
  const timeoutMs = opts.timeoutMs ?? 120_000;
  return (req) =>
    new Promise<TransportResponse>((resolve, reject) => {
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
      r.setTimeout(timeoutMs, () => r.destroy(new TransportError("timeout")));
      r.on("error", (e: Error & { code?: string }) => reject(e instanceof TransportError ? e : new TransportError(/^[A-Z_]{3,40}$/.test(e.code ?? "") ? e.code!.toLowerCase() : "network")));
      r.end(payload);
    });
}
