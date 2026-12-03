import { createPrivateKey, X509Certificate, type KeyObject } from "node:crypto";
import forge from "node-forge";
import { checkSpanishTaxId, normalizeTaxId } from "@/lib/tax-id";
import type { TrustAnchors } from "./trust";

/**
 * Lectura de un certificado electrónico en PKCS#12 (.p12 / .pfx) y comprobaciones antes de aceptarlo como prueba del NIF.
 *
 * node:crypto no lee PKCS#12, así que el contenedor se abre con node-forge (BSD-3-Clause, sin dependencias; ver
 * docs/VERIFACTU.md). En cuanto se extraen, la clave y los certificados pasan a objetos de node:crypto (KeyObject y
 * X509Certificate), que hacen el resto: emparejar clave y certificado, vigencia, cadena de confianza y huellas.
 * El sujeto se lee del DER con el lector ASN.1 de forge (vale para claves RSA y EC).
 */

export type Pkcs12Failure = "invalid_file" | "bad_password" | "no_key" | "multiple_keys" | "no_matching_cert";

export interface SubjectInfo {
  commonName?: string;
  serialNumber?: string;
  organizationIdentifier?: string;
  organization?: string;
  givenName?: string;
  surname?: string;
}

export interface ParsedPkcs12 {
  privateKey: KeyObject;
  /** Certificado de la clave privada. */
  leaf: X509Certificate;
  /** Resto de certificados del archivo (normalmente la cadena de la autoridad). */
  extra: X509Certificate[];
}

export const MAX_PKCS12_BYTES = 50_000;
export const MAX_PASSWORD_CHARS = 200;

const OID = {
  commonName: "2.5.4.3",
  surname: "2.5.4.4",
  serialNumber: "2.5.4.5",
  organization: "2.5.4.10",
  givenName: "2.5.4.42",
  organizationIdentifier: "2.5.4.97",
} as const;
const CLIENT_AUTH = "1.3.6.1.5.5.7.3.2";

const toBinary = (b: Buffer) => b.toString("binary");
const fromBinary = (s: string) => Buffer.from(s, "binary");

/** Abre el PKCS#12 con su contraseña. Exige exactamente una clave privada y el certificado que le corresponde. */
export function parsePkcs12(data: Buffer, password: string): { ok: true; value: ParsedPkcs12 } | { ok: false; code: Pkcs12Failure } {
  if (data.length === 0 || data.length > MAX_PKCS12_BYTES) return { ok: false, code: "invalid_file" };
  let p12: forge.pkcs12.Pkcs12Pfx;
  try {
    const asn = forge.asn1.fromDer(forge.util.createBuffer(toBinary(data)), true);
    p12 = forge.pkcs12.pkcs12FromAsn1(asn, true, password);
  } catch (e) {
    const m = e instanceof Error ? e.message : "";
    return { ok: false, code: /password|MAC could not be verified|decrypt/i.test(m) ? "bad_password" : "invalid_file" };
  }

  const keys: KeyObject[] = [];
  const certs: X509Certificate[] = [];
  try {
    for (const type of [forge.pki.oids.pkcs8ShroudedKeyBag, forge.pki.oids.keyBag]) {
      for (const bag of p12.getBags({ bagType: type })[type] ?? []) {
        // forge solo convierte claves RSA; para las demás deja el PrivateKeyInfo en bag.asn1. Las dos vías acaban en PKCS#8 DER.
        const info = bag.key ? forge.pki.wrapRsaPrivateKey(forge.pki.privateKeyToAsn1(bag.key)) : (bag.asn1 as forge.asn1.Asn1 | undefined);
        if (!info) continue;
        keys.push(createPrivateKey({ key: fromBinary(forge.asn1.toDer(info).getBytes()), format: "der", type: "pkcs8" }));
      }
    }
    for (const bag of p12.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag] ?? []) {
      const asn = bag.cert ? forge.pki.certificateToAsn1(bag.cert) : (bag.asn1 as forge.asn1.Asn1 | undefined);
      if (!asn) continue;
      certs.push(new X509Certificate(fromBinary(forge.asn1.toDer(asn).getBytes())));
    }
  } catch {
    return { ok: false, code: "invalid_file" };
  }
  if (keys.length === 0) return { ok: false, code: "no_key" };
  if (keys.length > 1) return { ok: false, code: "multiple_keys" };
  const privateKey = keys[0];
  const leaf = certs.find((c) => safeCheckKey(c, privateKey));
  if (!leaf) return { ok: false, code: "no_matching_cert" };
  return { ok: true, value: { privateKey, leaf, extra: certs.filter((c) => c !== leaf) } };
}

function safeCheckKey(c: X509Certificate, key: KeyObject): boolean {
  try {
    return c.checkPrivateKey(key);
  } catch {
    return false;
  }
}

function decodeAsn1String(node: forge.asn1.Asn1): string | undefined {
  if (typeof node.value !== "string") return undefined;
  const T = forge.asn1.Type;
  switch (node.type as number) {
    case T.UTF8:
      return forge.util.decodeUtf8(node.value);
    case T.BMPSTRING: {
      const b = fromBinary(node.value);
      let s = "";
      for (let i = 0; i + 1 < b.length; i += 2) s += String.fromCharCode(b.readUInt16BE(i));
      return s;
    }
    case T.PRINTABLESTRING:
    case T.IA5STRING:
    case 20 /* TeletexString */:
      return fromBinary(node.value).toString("latin1");
    default:
      return undefined;
  }
}

/** Atributos del sujeto que interesan (CN, serialNumber, organizationIdentifier, O, nombre y apellidos). */
export function subjectOf(cert: X509Certificate): SubjectInfo {
  const asn = forge.asn1.fromDer(forge.util.createBuffer(toBinary(cert.raw)));
  const tbs = (asn.value as forge.asn1.Asn1[])[0];
  const fields = tbs.value as forge.asn1.Asn1[];
  const offset = fields[0].tagClass === forge.asn1.Class.CONTEXT_SPECIFIC && fields[0].type === 0 ? 1 : 0;
  const subject = fields[4 + offset];
  const out: SubjectInfo = {};
  for (const rdn of subject.value as forge.asn1.Asn1[]) {
    for (const atv of rdn.value as forge.asn1.Asn1[]) {
      const [oidNode, valueNode] = atv.value as forge.asn1.Asn1[];
      const oid = forge.asn1.derToOid(oidNode.value as string);
      const value = decodeAsn1String(valueNode)?.trim();
      if (!value) continue;
      const key = (Object.keys(OID) as Array<keyof typeof OID>).find((k) => OID[k] === oid);
      if (key && out[key] === undefined) out[key] = value;
    }
  }
  return out;
}

/**
 * NIF español de un identificador del sujeto: serialNumber o organizationIdentifier con o sin prefijo semántico de
 * ETSI EN 319 412-1 («IDCES-», «TINES-», «PNOES-», «VATES-»). Solo si el NIF es válido (dígito o letra de control).
 */
export function nifFromIdentifier(raw: string | undefined): string | null {
  if (!raw) return null;
  const s = raw.trim().toUpperCase();
  const m = /^(?:(?:IDC|TIN|PNO|VAT)ES-?)?([0-9A-Z]{9})$/.exec(s.replace(/\s+/g, ""));
  const candidate = m ? m[1] : normalizeTaxId(s);
  const check = checkSpanishTaxId(candidate);
  return check.valid && check.normalized.length === 9 ? check.normalized : null;
}

export interface CertificateIdentity {
  kind: "persona_fisica" | "representante";
  /** NIF al que el certificado da acceso: el de la persona, o el de la entidad representada. */
  nif: string;
  holder: string;
}

/**
 * Persona física: NIF del serialNumber. Representante de persona jurídica o entidad: si el sujeto trae organizationIdentifier
 * (2.5.4.97), cuenta SOLO el NIF de la entidad (el serialNumber es el del representante, que actúa por ella).
 */
export function identityOf(s: SubjectInfo): CertificateIdentity | null {
  const holder = (s.commonName ?? ([s.givenName, s.surname].filter(Boolean).join(" ") || s.organization) ?? "").slice(0, 200);
  if (s.organizationIdentifier !== undefined) {
    const nif = nifFromIdentifier(s.organizationIdentifier);
    return nif ? { kind: "representante", nif, holder: holder || s.organization || nif } : null;
  }
  const nif = nifFromIdentifier(s.serialNumber);
  return nif ? { kind: "persona_fisica", nif, holder: holder || nif } : null;
}

export type ChainFailure = "untrusted" | "expired" | "not_yet_valid" | "is_ca" | "not_client_auth";

const validAt = (c: X509Certificate, now: Date) => {
  const from = Date.parse(c.validFrom);
  const to = Date.parse(c.validTo);
  return now.getTime() >= from && now.getTime() < to;
};

/**
 * Cadena del certificado hasta una raíz de confianza, con firmas y vigencia de cada eslabón comprobadas. El archivo puede
 * traer la cadena o no (se completan con las subordinadas conocidas). Sin comprobación de revocación (OCSP/CRL): pendiente.
 */
export function verifyChain(leaf: X509Certificate, extra: X509Certificate[], anchors: TrustAnchors, now: Date): { ok: true; intermediates: X509Certificate[] } | { ok: false; code: ChainFailure } {
  if (leaf.ca) return { ok: false, code: "is_ca" };
  if (now.getTime() < Date.parse(leaf.validFrom)) return { ok: false, code: "not_yet_valid" };
  if (now.getTime() >= Date.parse(leaf.validTo)) return { ok: false, code: "expired" };
  // Node llama keyUsage al uso extendido (EKU). Si lo declara, debe servir para autenticación de cliente (TLS mutuo).
  const eku = leaf.keyUsage;
  if (Array.isArray(eku) && eku.length > 0 && !eku.includes(CLIENT_AUTH)) return { ok: false, code: "not_client_auth" };

  const isRoot = (c: X509Certificate) => anchors.roots.some((r) => r.fingerprint256 === c.fingerprint256);
  const pool = [...anchors.intermediates, ...extra.filter((c) => c.ca && !isRoot(c))];
  let current = leaf;
  const path: X509Certificate[] = [];
  for (let depth = 0; depth < 6; depth++) {
    const root = anchors.roots.find((r) => issuedBy(current, r));
    if (root) return validAt(root, now) ? { ok: true, intermediates: path } : { ok: false, code: "untrusted" };
    const next = pool.find((c) => !path.includes(c) && c.fingerprint256 !== current.fingerprint256 && issuedBy(current, c) && validAt(c, now));
    if (!next) return { ok: false, code: "untrusted" };
    path.push(next);
    current = next;
  }
  return { ok: false, code: "untrusted" };
}

function issuedBy(child: X509Certificate, issuer: X509Certificate): boolean {
  try {
    return issuer.ca && child.checkIssued(issuer) && child.verify(issuer.publicKey);
  } catch {
    return false;
  }
}

/** PEM de la clave (PKCS#8) y del certificado seguido de sus subordinadas (sin la raíz), para TLS mutuo. */
export function toPems(p: ParsedPkcs12, intermediates: X509Certificate[]): { keyPem: string; certPem: string } {
  const keyPem = p.privateKey.export({ format: "pem", type: "pkcs8" }).toString();
  const chain = [p.leaf, ...intermediates];
  return { keyPem, certPem: chain.map((c) => c.toString().trim()).join("\n") + "\n" };
}

/** Huella SHA-256 en hexadecimal sin separadores, en mayúsculas. */
export const fingerprintHex = (c: X509Certificate) => c.fingerprint256.replace(/:/g, "").toUpperCase();

/** Emisor legible (CN o, si no hay, O / OU). */
export function issuerName(c: X509Certificate): string {
  const lines = c.issuer.split("\n");
  const pick = (k: string) => lines.find((l) => l.startsWith(k + "="))?.slice(k.length + 1);
  return (pick("CN") ?? pick("OU") ?? pick("O") ?? "Desconocido").slice(0, 200);
}
