/**
 * Certificados de PRUEBA generados en el momento (nunca certificados reales): una autoridad de pruebas y certificados de
 * persona física o de representante firmados por ella, o autofirmados, empaquetados en PKCS#12 con node-forge. Las claves RSA
 * se generan con node:crypto (rápido) y se pasan a forge por PEM.
 */
import { generateKeyPairSync, X509Certificate } from "node:crypto";
import forge from "node-forge";
import type { TrustAnchors } from "@/server/verifactu/trust";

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

/** Subordinada de pruebas firmada por `parent`. */
export function subCa(parent: { cert: forge.pki.Certificate; key: TestKey }, name: string) {
  const key = rsaKey();
  const cert = makeCert({ subject: [{ shortName: "C", value: "ES" }, { shortName: "O", value: "PRUEBAS" }, { shortName: "CN", value: name }], key, issuer: parent, ca: true });
  return { key, cert, x509: toX509(cert) };
}

/** Jerarquía de pruebas como la de la FNMT: raíz, una emisora de persona física y otra de representantes. */
export function testHierarchy() {
  const root = testCa("AC RAIZ PRUEBAS");
  const usuarios = subCa(root, "AC USUARIOS PRUEBAS");
  const representacion = subCa(root, "AC REPRESENTACION PRUEBAS");
  const anchors: TrustAnchors = {
    roots: [root.x509],
    issuers: [
      { cert: usuarios.x509, kind: "persona_fisica" },
      { cert: representacion.x509, kind: "representante" },
    ],
  };
  return { root, usuarios, representacion, anchors };
}

const A = forge.asn1;

/** Cambia las iteraciones del MAC de un PKCS#12 (el MAC deja de cuadrar: da igual, debe rechazarse antes de calcularlo). */
export function withMacIterations(p12: Buffer, iterations: number): Buffer {
  const asn = A.fromDer(forge.util.createBuffer(p12.toString("binary")));
  const macData = (asn.value as forge.asn1.Asn1[])[2];
  (macData.value as forge.asn1.Asn1[])[2].value = A.integerToDer(iterations).getBytes();
  return Buffer.from(A.toDer(asn).getBytes(), "binary");
}

/** El mismo PKCS#12 con la SEQUENCE exterior en BER de longitud indefinida (como exportan algunos programas). */
export function withIndefiniteOuterLength(p12: Buffer): Buffer {
  const n = p12[1] & 0x80 ? 2 + (p12[1] & 0x7f) : 2;
  return Buffer.concat([Buffer.from([0x30, 0x80]), p12.subarray(n), Buffer.from([0, 0])]);
}

/**
 * PFX sintético (sin claves de verdad) con `bags` bolsas de clave cifradas: PBES2/PBKDF2 o PBE de PKCS#12 con `iterations`.
 * El contenido de datos puede ir troceado (OCTET STRING construida, BER). Sirve para medir el coste antes de abrir nada.
 */
export function syntheticPfx(o: { kdf: "pbes2" | "pkcs12pbe"; iterations: number; bags?: number; chunked?: boolean; macIterations?: number }): Buffer {
  const U = A.Class.UNIVERSAL;
  const T = A.Type;
  const oid = (s: string) => A.create(U, T.OID, false, A.oidToDer(s).getBytes());
  const int = (n: number) => A.create(U, T.INTEGER, false, A.integerToDer(n).getBytes());
  const oct = (s: string) => A.create(U, T.OCTETSTRING, false, s);
  const seq = (...v: forge.asn1.Asn1[]) => A.create(U, T.SEQUENCE, true, v);
  const ctx0 = (...v: forge.asn1.Asn1[]) => A.create(A.Class.CONTEXT_SPECIFIC, 0, true, v);
  const der = (n: forge.asn1.Asn1) => A.toDer(n).getBytes();
  const DATA = "1.2.840.113549.1.7.1";
  const alg =
    o.kdf === "pbes2"
      ? seq(oid("1.2.840.113549.1.5.13"), seq(seq(oid("1.2.840.113549.1.5.12"), seq(oct("sal-sal-"), int(o.iterations))), seq(oid("2.16.840.1.101.3.4.1.42"), oct("0123456789abcdef"))))
      : seq(oid("1.2.840.113549.1.12.1.3"), seq(oct("sal-sal-"), int(o.iterations)));
  const bag = () => seq(oid("1.2.840.113549.1.12.10.1.2"), ctx0(seq(alg, oct("cifrado de mentira"))));
  const safeContents = der(seq(...Array.from({ length: o.bags ?? 1 }, bag)));
  const inner = o.chunked ? A.create(U, T.OCTETSTRING, true, [oct(safeContents.slice(0, 7)), oct(safeContents.slice(7))]) : oct(safeContents);
  const authSafe = der(seq(seq(oid(DATA), ctx0(inner))));
  const pfx = [int(3), seq(oid(DATA), ctx0(oct(authSafe)))];
  if (o.macIterations !== undefined) {
    pfx.push(seq(seq(seq(oid("1.3.14.3.2.26"), A.create(U, T.NULL, false, "")), oct("x".repeat(20))), oct("sal-mac-"), int(o.macIterations)));
  }
  return Buffer.from(der(seq(...pfx)), "binary");
}
