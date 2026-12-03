/**
 * Certificado VERI*FACTU del titular: cifrado AES-256-GCM (y que cualquier manipulación falla), lectura de PKCS#12 generados
 * aquí (NUNCA certificados reales), NIF de persona física y de representante, cadena de confianza y la instalación completa con
 * un almacén doble.
 */
import { randomBytes } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { certAad, certKeyFromEnv, openSecret, sealSecret } from "@/server/verifactu/cert-crypto";
import { installCertificate, type CertificateStore, type SaveCertificateArgs } from "@/server/verifactu/certificate";
import { identityOf, nifFromIdentifier, parsePkcs12, subjectOf, verifyChain } from "@/server/verifactu/pkcs12";
import { fnmtTrustAnchors, FNMT_ROOT_SHA256, type TrustAnchors } from "@/server/verifactu/trust";
import { makeCert, makePkcs12, personSubject, representativeSubject, rsaKey, testCa, toX509, type TestKey } from "./verifactu-test-certs";

const OWNER = "aaaaaaaa-0000-0000-0000-0000000000a1";
const NIF = "12345678Z";
const ENTITY = "B12345674";
const PASS = "contraseña de prueba";
const env = (e: Record<string, string>) => e as NodeJS.ProcessEnv;

describe("cifrado del certificado (AES-256-GCM)", () => {
  const key = randomBytes(32);
  const aad = certAad(OWNER, "key");

  it("cifra y descifra; cada cifrado es distinto (IV aleatorio) y nunca contiene el texto", () => {
    const pem = "-----BEGIN PRIVATE KEY-----\nAAAA\n-----END PRIVATE KEY-----\n";
    const a = sealSecret(key, pem, aad);
    const b = sealSecret(key, pem, aad);
    expect(a).toMatch(/^v1\.[A-Za-z0-9+/=]+$/);
    expect(a).not.toBe(b);
    expect(a).not.toContain("PRIVATE");
    expect(openSecret(key, a, aad)).toBe(pem);
  });

  it("falla si se toca un solo byte, con otra clave, con otro titular u otro campo (AAD), o con un formato extraño", () => {
    const sealed = sealSecret(key, "secreto", aad);
    const raw = Buffer.from(sealed.slice(3), "base64");
    for (const pos of [0, 12, 20, raw.length - 1]) {
      const t = Buffer.from(raw);
      t[pos] ^= 0x01;
      expect(() => openSecret(key, "v1." + t.toString("base64"), aad)).toThrow();
    }
    expect(() => openSecret(randomBytes(32), sealed, aad)).toThrow();
    expect(() => openSecret(key, sealed, certAad("bbbbbbbb-0000-0000-0000-0000000000b1", "key"))).toThrow();
    expect(() => openSecret(key, sealed, certAad(OWNER, "cert"))).toThrow();
    expect(() => openSecret(key, "v2." + sealed.slice(3), aad)).toThrow();
    expect(() => openSecret(key, "v1.AAAA", aad)).toThrow();
  });

  it("la clave de entorno: 32 bytes en base64 o nada (falla cerrado)", () => {
    expect(certKeyFromEnv(env({}))).toBeNull();
    expect(certKeyFromEnv(env({ VERIFACTU_CERT_KEY: "" }))).toBeNull();
    expect(certKeyFromEnv(env({ VERIFACTU_CERT_KEY: randomBytes(16).toString("base64") }))).toBeNull();
    expect(certKeyFromEnv(env({ VERIFACTU_CERT_KEY: "no es base64 ***" }))).toBeNull();
    const k = randomBytes(32);
    expect(certKeyFromEnv(env({ VERIFACTU_CERT_KEY: k.toString("base64") }))?.equals(k)).toBe(true);
  });
});

describe("NIF del certificado", () => {
  it("lee el serialNumber con y sin prefijo ETSI y exige un NIF válido", () => {
    expect(nifFromIdentifier("IDCES-12345678Z")).toBe("12345678Z");
    expect(nifFromIdentifier("12345678Z")).toBe("12345678Z");
    expect(nifFromIdentifier("TINES-12345678Z")).toBe("12345678Z");
    expect(nifFromIdentifier("VATES-B12345674")).toBe("B12345674");
    expect(nifFromIdentifier("idces-12345678z")).toBe("12345678Z");
    expect(nifFromIdentifier("IDCES-12345678A")).toBeNull(); // letra de control incorrecta
    expect(nifFromIdentifier("PASES-AB1234567")).toBeNull();
    expect(nifFromIdentifier(undefined)).toBeNull();
  });

  it("persona física: el serialNumber; representante: SOLO el NIF de la entidad (organizationIdentifier)", () => {
    expect(identityOf({ serialNumber: "IDCES-12345678Z", commonName: "ESPAÑOL JUAN - 12345678Z" })).toEqual({ kind: "persona_fisica", nif: "12345678Z", holder: "ESPAÑOL JUAN - 12345678Z" });
    expect(identityOf({ serialNumber: "IDCES-12345678Z", organizationIdentifier: "VATES-B12345674", commonName: "12345678Z JUAN (R: B12345674)" })).toMatchObject({ kind: "representante", nif: "B12345674" });
    // Con organizationIdentifier no válido no se cae al NIF personal: no hay identidad.
    expect(identityOf({ serialNumber: "IDCES-12345678Z", organizationIdentifier: "VATES-B99999999" })).toBeNull();
    expect(identityOf({ commonName: "sin NIF" })).toBeNull();
  });
});

describe("PKCS#12 y cadena de confianza (certificados generados en la prueba)", () => {
  let ca: ReturnType<typeof testCa>;
  let anchors: TrustAnchors;
  let personKey: TestKey;

  beforeAll(() => {
    ca = testCa();
    anchors = { roots: [ca.x509], intermediates: [] };
    personKey = rsaKey();
  });

  it("abre el .p12, empareja clave y certificado y lee el sujeto (con ñ)", () => {
    const leaf = makeCert({ subject: personSubject(NIF), key: personKey, issuer: ca });
    for (const alg of ["aes256", "3des"] as const) {
      const parsed = parsePkcs12(makePkcs12(personKey, [leaf, ca.cert], PASS, alg), PASS);
      expect(parsed.ok).toBe(true);
      if (!parsed.ok) return;
      expect(parsed.value.leaf.subject).toContain("12345678Z");
      expect(parsed.value.extra).toHaveLength(1);
      const s = subjectOf(parsed.value.leaf);
      expect(s).toMatchObject({ serialNumber: "IDCES-12345678Z", commonName: "ESPAÑOL ESPAÑOL JUAN - 12345678Z", surname: "ESPAÑOL ESPAÑOL", givenName: "JUAN" });
      expect(verifyChain(parsed.value.leaf, parsed.value.extra, anchors, new Date())).toMatchObject({ ok: true });
    }
  });

  it("contraseña incorrecta, archivo basura, sin clave", () => {
    const leaf = makeCert({ subject: personSubject(NIF), key: personKey, issuer: ca });
    expect(parsePkcs12(makePkcs12(personKey, [leaf], PASS), "otra")).toEqual({ ok: false, code: "bad_password" });
    expect(parsePkcs12(Buffer.from("esto no es un p12"), PASS)).toEqual({ ok: false, code: "invalid_file" });
    expect(parsePkcs12(Buffer.alloc(0), PASS)).toEqual({ ok: false, code: "invalid_file" });
    expect(parsePkcs12(Buffer.alloc(60_000, 1), PASS)).toEqual({ ok: false, code: "invalid_file" });
  });

  it("la clave debe ser la del certificado", () => {
    const leaf = makeCert({ subject: personSubject(NIF), key: personKey, issuer: ca });
    expect(parsePkcs12(makePkcs12(rsaKey(), [leaf], PASS), PASS)).toEqual({ ok: false, code: "no_matching_cert" });
  });

  it("autofirmado con un NIF cualquiera: NO es de confianza (no prueba el NIF)", () => {
    const leaf = makeCert({ subject: personSubject(NIF), key: personKey });
    const parsed = parsePkcs12(makePkcs12(personKey, [leaf], PASS), PASS);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(verifyChain(parsed.value.leaf, parsed.value.extra, anchors, new Date())).toEqual({ ok: false, code: "untrusted" });
    // Ni metiendo en el .p12 una «autoridad» propia.
    const fake = testCa("AC FALSA");
    const leaf2 = makeCert({ subject: personSubject(NIF), key: personKey, issuer: fake });
    const p2 = parsePkcs12(makePkcs12(personKey, [leaf2, fake.cert], PASS), PASS);
    expect(p2.ok && verifyChain(p2.value.leaf, p2.value.extra, anchors, new Date())).toEqual({ ok: false, code: "untrusted" });
  });

  it("caducado, aún no vigente, sin uso de cliente, o que sea una autoridad", () => {
    const now = new Date();
    const expired = toX509(makeCert({ subject: personSubject(NIF), key: personKey, issuer: ca, notBefore: new Date(now.getTime() - 400 * 86_400_000), notAfter: new Date(now.getTime() - 86_400_000) }));
    expect(verifyChain(expired, [], anchors, now)).toEqual({ ok: false, code: "expired" });
    const future = toX509(makeCert({ subject: personSubject(NIF), key: personKey, issuer: ca, notBefore: new Date(now.getTime() + 86_400_000) }));
    expect(verifyChain(future, [], anchors, now)).toEqual({ ok: false, code: "not_yet_valid" });
    const server = toX509(makeCert({ subject: personSubject(NIF), key: personKey, issuer: ca, eku: "serverAuthOnly" }));
    expect(verifyChain(server, [], anchors, now)).toEqual({ ok: false, code: "not_client_auth" });
    expect(verifyChain(ca.x509, [], anchors, now)).toEqual({ ok: false, code: "is_ca" });
  });

  it("con una subordinada: la cadena se completa con las conocidas aunque el .p12 no la traiga", () => {
    const subKey = rsaKey();
    const sub = makeCert({ subject: [{ shortName: "CN", value: "AC SUBORDINADA" }], key: subKey, issuer: ca, ca: true });
    const leaf = toX509(makeCert({ subject: personSubject(NIF), key: personKey, issuer: { cert: sub, key: subKey } }));
    expect(verifyChain(leaf, [], anchors, new Date())).toEqual({ ok: false, code: "untrusted" });
    const r = verifyChain(leaf, [], { roots: [ca.x509], intermediates: [toX509(sub)] }, new Date());
    expect(r.ok && r.intermediates.map((c) => c.subject)).toEqual(["CN=AC SUBORDINADA"]);
  });

  it("las anclas FNMT cargan (huella de la raíz fijada y subordinadas firmadas por ella) y no aceptan la autoridad de pruebas", () => {
    const fnmt = fnmtTrustAnchors();
    expect(fnmt.roots[0].fingerprint256).toBe(FNMT_ROOT_SHA256);
    expect(fnmt.intermediates.map((c) => /CN=([^\n]+)/.exec(c.subject)?.[1])).toEqual(["AC FNMT Usuarios", "AC Representación"]);
    const leaf = toX509(makeCert({ subject: personSubject(NIF), key: personKey, issuer: ca }));
    expect(verifyChain(leaf, [ca.x509], fnmt, new Date())).toEqual({ ok: false, code: "untrusted" });
  });
});

describe("instalación del certificado", () => {
  let ca: ReturnType<typeof testCa>;
  let personKey: TestKey;
  const key = randomBytes(32);

  beforeAll(() => {
    ca = testCa();
    personKey = rsaKey();
  });

  function memStore(taxId: string | null, reply: Awaited<ReturnType<CertificateStore["save"]>> = { ok: true }) {
    const saved: SaveCertificateArgs[] = [];
    const store: CertificateStore = { loadTaxId: async () => taxId, save: async (a) => (saved.push(a), reply) };
    return { store, saved };
  }
  const deps = (store: CertificateStore, k: Buffer | null = key) => ({ store, key: k, anchors: { roots: [ca.x509], intermediates: [] }, now: () => new Date() });

  it("persona física con su NIF: se guarda cifrado (sin contraseña) y se puede descifrar para el envío", async () => {
    const leaf = makeCert({ subject: personSubject(NIF), key: personKey, issuer: ca });
    const { store, saved } = memStore(NIF);
    const r = await installCertificate(deps(store), { ownerId: OWNER, file: makePkcs12(personKey, [leaf, ca.cert], PASS), password: PASS });
    expect(r).toMatchObject({ ok: true, status: { state: "valid", nif: NIF } });
    expect(saved).toHaveLength(1);
    const a = saved[0];
    expect(a).toMatchObject({ p_owner: OWNER, p_nif: NIF, p_kind: "persona_fisica", p_issuer_name: "AC DE PRUEBAS" });
    expect(a.p_fingerprint).toMatch(/^[0-9A-F]{64}$/);
    expect(JSON.stringify(a)).not.toContain(PASS);
    expect(a.p_key_enc).not.toContain("PRIVATE KEY");
    const keyPem = openSecret(key, a.p_key_enc, certAad(OWNER, "key"));
    expect(keyPem).toContain("-----BEGIN PRIVATE KEY-----");
    expect(openSecret(key, a.p_cert_enc, certAad(OWNER, "cert"))).toContain("-----BEGIN CERTIFICATE-----");
  });

  it("representante de una sociedad: vale si el perfil es la entidad; si el perfil es la persona, no coincide", async () => {
    const rep = makeCert({ subject: representativeSubject(NIF, ENTITY), key: personKey, issuer: ca });
    const file = makePkcs12(personKey, [rep], PASS);
    const ok = memStore(ENTITY);
    expect(await installCertificate(deps(ok.store), { ownerId: OWNER, file, password: PASS })).toMatchObject({ ok: true, status: { nif: ENTITY } });
    expect(ok.saved[0].p_kind).toBe("representante");
    const person = memStore(NIF);
    expect(await installCertificate(deps(person.store), { ownerId: OWNER, file, password: PASS })).toEqual({ ok: false, code: "mismatch", certNif: ENTITY, profileNif: NIF });
    expect(person.saved).toHaveLength(0);
  });

  it("NIF distinto del perfil: mismatch y NO se guarda; perfil sin NIF: se pide primero", async () => {
    const leaf = makeCert({ subject: personSubject("87654321X"), key: personKey, issuer: ca });
    const file = makePkcs12(personKey, [leaf], PASS);
    const m = memStore(NIF);
    expect(await installCertificate(deps(m.store), { ownerId: OWNER, file, password: PASS })).toEqual({ ok: false, code: "mismatch", certNif: "87654321X", profileNif: NIF });
    expect(m.saved).toHaveLength(0);
    const none = memStore(null);
    expect(await installCertificate(deps(none.store), { ownerId: OWNER, file, password: PASS })).toMatchObject({ ok: false, code: "tax_id_missing" });
  });

  it("sin VERIFACTU_CERT_KEY falla cerrado antes de abrir nada; caducado, autofirmado y sin contraseña tampoco se guardan", async () => {
    const leaf = makeCert({ subject: personSubject(NIF), key: personKey, issuer: ca });
    const m = memStore(NIF);
    expect(await installCertificate(deps(m.store, null), { ownerId: OWNER, file: makePkcs12(personKey, [leaf], PASS), password: PASS })).toEqual({ ok: false, code: "not_configured" });
    expect(await installCertificate(deps(m.store), { ownerId: OWNER, file: makePkcs12(personKey, [leaf], PASS), password: "" })).toEqual({ ok: false, code: "password_missing" });
    const old = makeCert({ subject: personSubject(NIF), key: personKey, issuer: ca, notBefore: new Date(Date.now() - 400 * 86_400_000), notAfter: new Date(Date.now() - 1000) });
    expect(await installCertificate(deps(m.store), { ownerId: OWNER, file: makePkcs12(personKey, [old], PASS), password: PASS })).toEqual({ ok: false, code: "expired" });
    const self = makeCert({ subject: personSubject(NIF), key: personKey });
    expect(await installCertificate(deps(m.store), { ownerId: OWNER, file: makePkcs12(personKey, [self], PASS), password: PASS })).toEqual({ ok: false, code: "untrusted" });
    expect(m.saved).toHaveLength(0);
  });

  it("traduce los rechazos de la base de datos (NIF de otra cuenta, NIF cambiado entretanto)", async () => {
    const leaf = makeCert({ subject: personSubject(NIF), key: personKey, issuer: ca });
    const file = makePkcs12(personKey, [leaf], PASS);
    expect(await installCertificate(deps(memStore(NIF, { ok: false, reason: "issuer_taken" }).store), { ownerId: OWNER, file, password: PASS })).toMatchObject({ ok: false, code: "issuer_taken" });
    expect(await installCertificate(deps(memStore(NIF, { ok: false, reason: "nif_mismatch" }).store), { ownerId: OWNER, file, password: PASS })).toMatchObject({ ok: false, code: "mismatch" });
    expect(await installCertificate(deps(memStore(NIF, { ok: false, reason: "failed" }).store), { ownerId: OWNER, file, password: PASS })).toEqual({ ok: false, code: "store_failed" });
  });
});
