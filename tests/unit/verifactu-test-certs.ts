/**
 * Certificados de PRUEBA generados en el momento (nunca certificados reales): una autoridad de pruebas y certificados de
 * persona física o de representante firmados por ella, o autofirmados, empaquetados en PKCS#12 con node-forge. Las claves RSA
 * se generan con node:crypto (rápido) y se pasan a forge por PEM.
 */
import { generateKeyPairSync, X509Certificate } from "node:crypto";
import forge from "node-forge";

export interface TestKey {
  privatePem: string;
  publicPem: string;
}

export function rsaKey(): TestKey {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  return { privatePem: privateKey.export({ format: "pem", type: "pkcs8" }).toString(), publicPem: publicKey.export({ format: "pem", type: "spki" }).toString() };
}

export type Attr = { type?: string; shortName?: string; value: string; valueTagClass?: number };

let serial = 1000;

export function makeCert(o: {
  subject: Attr[];
  key: TestKey;
  issuer?: { cert: forge.pki.Certificate; key: TestKey };
  ca?: boolean;
  notBefore?: Date;
  notAfter?: Date;
  eku?: "clientAuth" | "serverAuthOnly" | "none";
}): forge.pki.Certificate {
  const cert = forge.pki.createCertificate();
  cert.publicKey = forge.pki.publicKeyFromPem(o.key.publicPem);
  cert.serialNumber = (++serial).toString(16).padStart(4, "0");
  cert.validity.notBefore = o.notBefore ?? new Date(Date.now() - 86_400_000);
  cert.validity.notAfter = o.notAfter ?? new Date(Date.now() + 365 * 86_400_000);
  cert.setSubject(o.subject as forge.pki.CertificateField[]);
  cert.setIssuer((o.issuer ? o.issuer.cert.subject.attributes : o.subject) as forge.pki.CertificateField[]);
  const ext: object[] = [{ name: "basicConstraints", cA: Boolean(o.ca), critical: true }];
  if (o.ca) ext.push({ name: "keyUsage", keyCertSign: true, cRLSign: true, critical: true });
  else {
    ext.push({ name: "keyUsage", digitalSignature: true, keyEncipherment: true, critical: true });
    if ((o.eku ?? "clientAuth") === "clientAuth") ext.push({ name: "extKeyUsage", clientAuth: true, emailProtection: true });
    if (o.eku === "serverAuthOnly") ext.push({ name: "extKeyUsage", serverAuth: true });
  }
  cert.setExtensions(ext);
  cert.sign(forge.pki.privateKeyFromPem((o.issuer?.key ?? o.key).privatePem), forge.md.sha256.create());
  return cert;
}

export const toX509 = (c: forge.pki.Certificate) => new X509Certificate(forge.pki.certificateToPem(c));

export function makePkcs12(key: TestKey, certs: forge.pki.Certificate[], password: string, algorithm: "aes256" | "3des" = "aes256"): Buffer {
  const asn = forge.pkcs12.toPkcs12Asn1(forge.pki.privateKeyFromPem(key.privatePem), certs, password, { algorithm, generateLocalKeyId: true, friendlyName: "prueba" });
  return Buffer.from(forge.asn1.toDer(asn).getBytes(), "binary");
}

/** Autoridad de pruebas (raíz) con su clave. */
export function testCa(name = "AC DE PRUEBAS") {
  const key = rsaKey();
  const cert = makeCert({ subject: [{ shortName: "C", value: "ES" }, { shortName: "O", value: "PRUEBAS" }, { shortName: "CN", value: name }], key, ca: true });
  return { key, cert, x509: toX509(cert) };
}

/** Sujeto de persona física al estilo FNMT: CN «APELLIDOS NOMBRE - NIF» y serialNumber «IDCES-NIF». */
export const personSubject = (nif: string, name = "ESPAÑOL ESPAÑOL JUAN"): Attr[] => [
  { shortName: "C", value: "ES" },
  { type: "2.5.4.5", value: `IDCES-${nif}` },
  { type: "2.5.4.4", value: "ESPAÑOL ESPAÑOL", valueTagClass: forge.asn1.Type.UTF8 },
  { type: "2.5.4.42", value: "JUAN" },
  { shortName: "CN", value: `${name} - ${nif}`, valueTagClass: forge.asn1.Type.UTF8 },
];

/** Sujeto de representante de persona jurídica: serialNumber del representante y organizationIdentifier de la entidad. */
export const representativeSubject = (personNif: string, entityNif: string): Attr[] => [
  { shortName: "C", value: "ES" },
  { shortName: "O", value: "SOCIEDAD DE PRUEBAS SL" },
  { type: "2.5.4.97", value: `VATES-${entityNif}` },
  { type: "2.5.4.5", value: `IDCES-${personNif}` },
  { shortName: "CN", value: `${personNif} JUAN ESPAÑOL (R: ${entityNif})`, valueTagClass: forge.asn1.Type.UTF8 },
];
