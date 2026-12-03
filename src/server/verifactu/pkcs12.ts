import { createPrivateKey, X509Certificate, type KeyObject } from "node:crypto";
import forge from "node-forge";
import { checkSpanishTaxId, normalizeTaxId } from "@/lib/tax-id";
import { openPkcs12InWorker } from "./pkcs12-worker";
import type { CertificateKind, TrustAnchors } from "./trust";

/**
 * Lectura de un certificado electrónico en PKCS#12 (.p12 / .pfx) y comprobaciones antes de aceptarlo como prueba del NIF.
 *
 * node:crypto no lee PKCS#12, así que el contenedor se abre con node-forge (BSD-3-Clause, sin dependencias; ver
 * docs/VERIFACTU.md). En cuanto se extraen, la clave y los certificados pasan a objetos de node:crypto (KeyObject y
 * X509Certificate), que hacen el resto: emparejar clave y certificado, vigencia, cadena de confianza y huellas.
 * El sujeto se lee del DER con el lector ASN.1 de forge (vale para claves RSA y EC).
 */

export type Pkcs12Failure = "invalid_file" | "bad_password" | "no_key" | "multiple_keys" | "no_matching_cert" | "too_costly" | "timeout" | "unavailable";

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

/**
 * Topes de coste al abrir un PKCS#12 (cada derivación de clave repite un hash `iteraciones` veces, en JavaScript puro en forge).
 * Valores por defecto de quien exporta (fuentes en docs/VERIFACTU.md): OpenSSL 3, 2048; Windows, 2000; Java (JDK 12+), 10 000;
 * Firefox/NSS, 600 000 (antes 1 000 000). El tope admite todos; por encima, el archivo se rechaza sin calcular nada.
 */
export const MAX_KDF_ITERATIONS = 1_000_000;
/** Derivaciones como mucho: MAC + clave + certificados es lo habitual (3). */
export const MAX_KDF_OPERATIONS = 6;
/** Plazo total para abrir el archivo en el hilo aparte. */
export const PARSE_TIMEOUT_MS = 5_000;

export { openPkcs12InWorker } from "./pkcs12-worker";

/** Abre el PKCS#12 con su contraseña. Exige exactamente una clave privada y el certificado que le corresponde. */
export async function parsePkcs12(data: Buffer, password: string, opts: { timeoutMs?: number } = {}): Promise<{ ok: true; value: ParsedPkcs12 } | { ok: false; code: Pkcs12Failure }> {
  if (data.length === 0 || data.length > MAX_PKCS12_BYTES) return { ok: false, code: "invalid_file" };
  // ALTO (DoS): medir el coste ANTES de que forge derive ninguna clave.
  const cost = inspectPkcs12Cost(data);
  if (!cost.ok) return { ok: false, code: "invalid_file" };
  if (cost.maxIterations > MAX_KDF_ITERATIONS || cost.operations > MAX_KDF_OPERATIONS) return { ok: false, code: "too_costly" };

  const opened = await openPkcs12InWorker(data, password, { maxIterations: MAX_KDF_ITERATIONS, timeoutMs: opts.timeoutMs ?? PARSE_TIMEOUT_MS });
  if (!opened.ok) return opened;

  const keys: KeyObject[] = [];
  const certs: X509Certificate[] = [];
  try {
    for (const der of opened.keys) keys.push(createPrivateKey({ key: der, format: "der", type: "pkcs8" }));
    for (const der of opened.certs) certs.push(new X509Certificate(der));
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

// ---------------------------------------------------------------------------------------------------------------------------
// Coste del PKCS#12 sin abrirlo: lector DER/BER mínimo propio (no deriva nada)
// ---------------------------------------------------------------------------------------------------------------------------

interface Tlv {
  cls: number;
  tag: number;
  constructed: boolean;
  content: Buffer;
  children?: Tlv[];
}

const MAX_TLV_NODES = 20_000;
const MAX_TLV_DEPTH = 40;
interface ScanBudget {
  nodes: number;
  exhausted: boolean;
}

/** Un TLV en `pos`. Admite longitud indefinida (BER, como exportan algunos programas); no admite etiquetas de varios bytes. */
function readTlv(buf: Buffer, pos: number, budget: ScanBudget, depth: number): { node: Tlv; next: number } | null {
  if (depth > MAX_TLV_DEPTH || ++budget.nodes > MAX_TLV_NODES) {
    budget.exhausted = true;
    return null;
  }
  if (pos + 2 > buf.length) return null;
  const id = buf[pos];
  if ((id & 0x1f) === 0x1f) return null;
  const node: Tlv = { cls: id >> 6, tag: id & 0x1f, constructed: (id & 0x20) !== 0, content: buf.subarray(0, 0) };
  let p = pos + 1;
  const lb = buf[p++];
  if (lb === 0x80) {
    if (!node.constructed) return null;
    const children: Tlv[] = [];
    for (;;) {
      if (p + 2 > buf.length) return null;
      if (buf[p] === 0 && buf[p + 1] === 0) {
        p += 2;
        break;
      }
      const r = readTlv(buf, p, budget, depth + 1);
      if (!r) return null;
      children.push(r.node);
      p = r.next;
    }
    node.children = children;
    return { node, next: p };
  }
  let len = lb;
  if (lb > 0x80) {
    const n = lb & 0x7f;
    if (n > 4 || p + n > buf.length) return null;
    len = 0;
    for (let i = 0; i < n; i++) len = len * 256 + buf[p++];
  }
  if (p + len > buf.length) return null;
  node.content = buf.subarray(p, p + len);
  if (node.constructed) {
    const children = readAll(node.content, budget, depth + 1);
    if (!children) return null;
    node.children = children;
  }
  return { node, next: p + len };
}

function readAll(buf: Buffer, budget: ScanBudget, depth: number): Tlv[] | null {
  const out: Tlv[] = [];
  for (let pos = 0; pos < buf.length; ) {
    const r = readTlv(buf, pos, budget, depth);
    if (!r) return null;
    out.push(r.node);
    pos = r.next;
  }
  return out;
}

const isUniversal = (n: Tlv | undefined, tag: number) => n !== undefined && n.cls === 0 && n.tag === tag;

/** Bytes de una OCTET STRING, también troceada (construida, BER). */
function octets(n: Tlv): Buffer | null {
  if (!n.constructed) return n.content;
  const parts: Buffer[] = [];
  for (const c of n.children ?? []) {
    if (!isUniversal(c, 4)) return null;
    const b = octets(c);
    if (!b) return null;
    parts.push(b);
  }
  return Buffer.concat(parts);
}

function oidOf(n: Tlv): string {
  const b = n.content;
  if (b.length === 0) return "";
  const parts = [Math.floor(b[0] / 40), b[0] % 40];
  let v = 0;
  for (let i = 1; i < b.length; i++) {
    v = v * 128 + (b[i] & 0x7f);
    if (!(b[i] & 0x80)) {
      parts.push(v);
      v = 0;
    }
  }
  return parts.join(".");
}

/** Entero positivo; los que no caben en 48 bits cuentan como infinito y los negativos o vacíos como 0 (inválidos). */
function iterationsOf(n: Tlv | undefined): number {
  if (!isUniversal(n, 2) || n!.constructed) return 0;
  const b = n!.content;
  if (b.length === 0 || b[0] & 0x80) return 0;
  let i = 0;
  while (i < b.length - 1 && b[i] === 0) i++;
  if (b.length - i > 6) return Number.POSITIVE_INFINITY;
  return b.subarray(i).readUIntBE(0, b.length - i);
}

/** Algoritmos con derivación de clave por contraseña y número de iteraciones en sus parámetros (salt, iteraciones, …). */
const KDF_OIDS = new Set([
  // PBE de PKCS#12 (RFC 7292, anexo C): pbeWithSHAAnd128BitRC4 … pbeWithSHAAnd40BitRC2-CBC
  ...[1, 2, 3, 4, 5, 6].map((i) => `1.2.840.113549.1.12.1.${i}`),
  // PBES1 (RFC 8018): pbeWithMD2/MD5/SHA1 y DES/RC2
  ...[1, 3, 4, 6, 10, 11].map((i) => `1.2.840.113549.1.5.${i}`),
  // PBKDF2 (dentro de PBES2 o PBMAC1)
  "1.2.840.113549.1.5.12",
]);

function collectKdf(n: Tlv, budget: ScanBudget, depth: number, found: number[]): boolean {
  if (depth > MAX_TLV_DEPTH) {
    budget.exhausted = true;
    return false;
  }
  if (isUniversal(n, 16) && n.constructed && isUniversal(n.children?.[0], 6) && KDF_OIDS.has(oidOf(n.children![0]))) {
    const params = n.children![1];
    if (!isUniversal(params, 16) || !params.constructed) return false;
    found.push(iterationsOf(params.children?.[1]));
  }
  // Los datos de PKCS#7 y las bolsas llevan DER dentro de OCTET STRING: se miran también.
  if (isUniversal(n, 4)) {
    const inner = octets(n);
    if (inner && inner.length >= 2) {
      const nested = readAll(inner, budget, depth + 1);
      if (budget.exhausted) return false;
      for (const c of nested ?? []) if (!collectKdf(c, budget, depth + 1, found)) return false;
    }
  }
  for (const c of n.children ?? []) if (!collectKdf(c, budget, depth + 1, found)) return false;
  return true;
}

/**
 * Cuántas derivaciones de clave pide el PKCS#12 y con cuántas iteraciones como máximo, leyendo solo su estructura: MAC del PFX
 * (MacData.iterations, 1 si falta), PBE de PKCS#12 y PBES1 de cada bolsa o contenido cifrado, y PBKDF2 de PBES2. Si la
 * estructura no se puede leer entera (o es desmesurada), { ok: false }: no se abre.
 */
export function inspectPkcs12Cost(data: Buffer): { ok: true; maxIterations: number; operations: number } | { ok: false } {
  const budget: ScanBudget = { nodes: 0, exhausted: false };
  const top = readTlv(data, 0, budget, 0);
  if (!top || !isUniversal(top.node, 16) || !top.node.constructed) return { ok: false };
  const pfx = top.node.children ?? [];
  if (pfx.length < 2) return { ok: false };
  const found: number[] = [];
  if (!collectKdf(pfx[1], budget, 1, found) || budget.exhausted) return { ok: false };
  const mac = pfx[2];
  if (mac) {
    if (!isUniversal(mac, 16) || !mac.constructed) return { ok: false };
    found.push(mac.children?.[2] ? iterationsOf(mac.children[2]) : 1);
  }
  if (found.some((n) => !(n >= 1))) return { ok: false };
  return { ok: true, maxIterations: found.length ? Math.max(...found) : 0, operations: found.length };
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
  kind: CertificateKind;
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
 * Cadena fija de dos eslabones: el certificado lo firma DIRECTAMENTE una de las emisoras admitidas (anchors.issuers) y esta una
 * raíz, todos vigentes. Las subordinadas que traiga el .p12 no se usan nunca (una subordinada cualquiera de la misma raíz no
 * vale). Devuelve el tipo que la emisora puede probar (persona física o representante). Sin revocación (OCSP/CRL): pendiente.
 */
export function verifyChain(leaf: X509Certificate, anchors: TrustAnchors, now: Date): { ok: true; intermediates: X509Certificate[]; kind: CertificateKind } | { ok: false; code: ChainFailure } {
  if (leaf.ca) return { ok: false, code: "is_ca" };
  if (now.getTime() < Date.parse(leaf.validFrom)) return { ok: false, code: "not_yet_valid" };
  if (now.getTime() >= Date.parse(leaf.validTo)) return { ok: false, code: "expired" };
  // Node llama keyUsage al uso extendido (EKU). Debe estar y servir para autenticación de cliente (TLS mutuo): si no se puede
  // leer o no lo declara, no se acepta (los certificados de la FNMT lo declaran).
  let eku: string[] | undefined;
  try {
    eku = leaf.keyUsage;
  } catch {
    eku = undefined;
  }
  if (!Array.isArray(eku) || !eku.includes(CLIENT_AUTH)) return { ok: false, code: "not_client_auth" };

  for (const issuer of anchors.issuers) {
    if (!issuedBy(leaf, issuer.cert) || !validAt(issuer.cert, now)) continue;
    const root = anchors.roots.find((r) => issuedBy(issuer.cert, r) && validAt(r, now));
    if (root) return { ok: true, intermediates: [issuer.cert], kind: issuer.kind };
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
