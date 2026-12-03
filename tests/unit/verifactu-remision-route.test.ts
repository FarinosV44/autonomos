/**
 * BAJO (c) de la auditoría: la ruta de cron de la remisión usa su propio secreto (VERIFACTU_CRON_SECRET), falla cerrada sin él,
 * y el transporte HTTPS tiene un plazo total además del de inactividad (una respuesta que gotea no lo alarga sin fin).
 */
import https from "node:https";
import type { AddressInfo } from "node:net";
import forge from "node-forge";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/server", () => ({ createServiceClient: () => null }));

import { POST } from "@/app/api/verifactu/remision/route";
import { httpsTransport, TransportError } from "@/server/verifactu/aeat-client";
import { rsaKey } from "./verifactu-test-certs";

afterEach(() => {
  vi.unstubAllEnvs();
});

const call = (auth: string) => POST(new Request("http://localhost/api/verifactu/remision/", { method: "POST", headers: { authorization: auth } }));

describe("cron de la remisión", () => {
  it("solo con VERIFACTU_CRON_SECRET: el secreto de facturación no vale y sin secreto propio responde 401 a todos", async () => {
    const billing = "b".repeat(32);
    const own = "v".repeat(32);
    vi.stubEnv("BILLING_CRON_SECRET", billing);
    vi.stubEnv("VERIFACTU_CRON_SECRET", "");
    vi.stubEnv("VERIFACTU_REMISSION_ENABLED", "0");
    expect((await call(`Bearer ${billing}`)).status).toBe(401);
    vi.stubEnv("VERIFACTU_CRON_SECRET", own);
    expect((await call(`Bearer ${billing}`)).status).toBe(401);
    const ok = await call(`Bearer ${own}`);
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ ok: true, enabled: false });
  });
});

/** Certificado de servidor de PRUEBA para 127.0.0.1 (generado aquí). */
function localhostCert() {
  const k = rsaKey();
  const cert = forge.pki.createCertificate();
  cert.publicKey = forge.pki.publicKeyFromPem(k.publicPem);
  cert.serialNumber = "01";
  cert.validity.notBefore = new Date(Date.now() - 60_000);
  cert.validity.notAfter = new Date(Date.now() + 86_400_000);
  const attrs = [{ shortName: "CN", value: "127.0.0.1" }];
  cert.setSubject(attrs);
  cert.setIssuer(attrs);
  cert.setExtensions([{ name: "subjectAltName", altNames: [{ type: 7, ip: "127.0.0.1" }] }]);
  cert.sign(forge.pki.privateKeyFromPem(k.privatePem), forge.md.sha256.create());
  return { keyPem: k.privatePem, certPem: forge.pki.certificateToPem(cert) };
}

describe("transporte HTTPS", () => {
  it("una respuesta que gotea sin parar se corta por el plazo total aunque nunca esté inactiva", async () => {
    const tls = localhostCert();
    const timers = new Set<NodeJS.Timeout>();
    const server = https.createServer({ key: tls.keyPem, cert: tls.certPem }, (_req, res) => {
      res.writeHead(200, { "Content-Type": "text/xml" });
      const t = setInterval(() => res.write("<"), 20);
      timers.add(t);
      res.on("close", () => clearInterval(t));
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    try {
      const port = (server.address() as AddressInfo).port;
      const send = httpsTransport({ idleTimeoutMs: 2_000, deadlineMs: 300, ca: tls.certPem });
      const t0 = Date.now();
      const err = await send({ url: `https://127.0.0.1:${port}/`, body: "<x/>", keyPem: tls.keyPem, certPem: tls.certPem }).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(TransportError);
      expect((err as TransportError).code).toBe("deadline");
      expect(Date.now() - t0).toBeLessThan(1_500);
    } finally {
      for (const t of timers) clearInterval(t);
      server.closeAllConnections();
      await new Promise<void>((r) => server.close(() => r()));
    }
  }, 10_000);
});
