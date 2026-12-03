/**
 * Certificado VERI*FACTU del titular: cifrado AES-256-GCM (y que cualquier manipulación falla), lectura de PKCS#12 generados
 * aquí (NUNCA certificados reales), NIF de persona física y de representante, cadena de confianza y la instalación completa con
 * un almacén doble.
 */
import { randomBytes } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { certAad, certKeyFromEnv, openSecret, sealSecret } from "@/server/verifactu/cert-crypto";
import { installCertificate, type CertificateStore, type SaveCertificateArgs } from "@/server/verifactu/certificate";
import { identityOf, inspectPkcs12Cost, MAX_KDF_ITERATIONS, MAX_KDF_OPERATIONS, nifFromIdentifier, openPkcs12InWorker, parsePkcs12, subjectOf, verifyChain } from "@/server/verifactu/pkcs12";
import { fnmtTrustAnchors, FNMT_ROOT_SHA256, type TrustAnchors } from "@/server/verifactu/trust";
import {
  makeCert,
  makePkcs12,
  personSubject,
  representativeSubject,
  rsaKey,
  subCa,
  syntheticPfx,
  testCa,
  testHierarchy,
  toX509,
  withIndefiniteOuterLength,
  withMacIterations,
  type TestKey,
} from "./verifactu-test-certs";

const OWNER = "aaaaaaaa-0000-0000-0000-0000000000a1";
const NIF = "12345678Z";
const ENTITY = "B12345674";
const PASS = "contraseña de prueba";
const env = (e: Record<string, string>) => e as NodeJS.ProcessEnv;
// Cada apertura arranca un hilo y carga node-forge: con la suite entera en paralelo puede pasar de los 5 s por defecto de vitest.
const WORKER_TEST_TIMEOUT = 30_000;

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

describe("PKCS#12 y cadena de confianza (certificados generados en la prueba)", { timeout: WORKER_TEST_TIMEOUT }, () => {
  let h: ReturnType<typeof testHierarchy>;
  let personKey: TestKey;
  let person: ReturnType<typeof makeCert>;

  beforeAll(() => {
    h = testHierarchy();
    personKey = rsaKey();
    person = makeCert({ subject: personSubject(NIF), key: personKey, issuer: h.usuarios });
  });

  it("abre el .p12, empareja clave y certificado y lee el sujeto (con ñ)", async () => {
    for (const alg of ["aes256", "3des"] as const) {
      const parsed = await parsePkcs12(makePkcs12(personKey, [person, h.usuarios.cert], PASS, alg), PASS);
      expect(parsed.ok).toBe(true);
      if (!parsed.ok) return;
      expect(parsed.value.leaf.subject).toContain("12345678Z");
      expect(parsed.value.extra).toHaveLength(1);
      const s = subjectOf(parsed.value.leaf);
      expect(s).toMatchObject({ serialNumber: "IDCES-12345678Z", commonName: "ESPAÑOL ESPAÑOL JUAN - 12345678Z", surname: "ESPAÑOL ESPAÑOL", givenName: "JUAN" });
      expect(verifyChain(parsed.value.leaf, h.anchors, new Date())).toMatchObject({ ok: true, kind: "persona_fisica" });
    }
  });

  it("contraseña incorrecta, archivo basura, sin clave", async () => {
    expect(await parsePkcs12(makePkcs12(personKey, [person], PASS), "otra")).toEqual({ ok: false, code: "bad_password" });
    expect(await parsePkcs12(Buffer.from("esto no es un p12"), PASS)).toEqual({ ok: false, code: "invalid_file" });
    expect(await parsePkcs12(Buffer.alloc(0), PASS)).toEqual({ ok: false, code: "invalid_file" });
    expect(await parsePkcs12(Buffer.alloc(60_000, 1), PASS)).toEqual({ ok: false, code: "invalid_file" });
  });

  it("la clave debe ser la del certificado", async () => {
    expect(await parsePkcs12(makePkcs12(rsaKey(), [person], PASS), PASS)).toEqual({ ok: false, code: "no_matching_cert" });
  });

  it("autofirmado con un NIF cualquiera: NO es de confianza (no prueba el NIF)", async () => {
    const self = makeCert({ subject: personSubject(NIF), key: personKey });
    const parsed = await parsePkcs12(makePkcs12(personKey, [self], PASS), PASS);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(verifyChain(parsed.value.leaf, h.anchors, new Date())).toEqual({ ok: false, code: "untrusted" });
  });

  it("caducado, aún no vigente, sin uso de cliente, sin uso extendido legible, o que sea una autoridad", () => {
    const now = new Date();
    const mk = (o: Partial<Parameters<typeof makeCert>[0]>) => toX509(makeCert({ subject: personSubject(NIF), key: personKey, issuer: h.usuarios, ...o }));
    expect(verifyChain(mk({ notBefore: new Date(now.getTime() - 400 * 86_400_000), notAfter: new Date(now.getTime() - 86_400_000) }), h.anchors, now)).toEqual({ ok: false, code: "expired" });
    expect(verifyChain(mk({ notBefore: new Date(now.getTime() + 86_400_000) }), h.anchors, now)).toEqual({ ok: false, code: "not_yet_valid" });
    expect(verifyChain(mk({ eku: "serverAuthOnly" }), h.anchors, now)).toEqual({ ok: false, code: "not_client_auth" });
    // BAJO (d): sin extensión de uso extendido no se puede comprobar que sirva para TLS de cliente: se rechaza.
    expect(verifyChain(mk({ eku: "none" }), h.anchors, now)).toEqual({ ok: false, code: "not_client_auth" });
    expect(verifyChain(h.usuarios.x509, h.anchors, now)).toEqual({ ok: false, code: "is_ca" });
  });

  it("MEDIO: solo cuentan las subordinadas de las anclas; una subordinada de la raíz incluida en el .p12 no vale", async () => {
    // Emitido directamente por la raíz: no es una emisora admitida.
    const direct = toX509(makeCert({ subject: personSubject(NIF), key: personKey, issuer: h.root }));
    expect(verifyChain(direct, h.anchors, new Date())).toEqual({ ok: false, code: "untrusted" });
    // Otra subordinada de la misma raíz (p. ej. de componentes o de sede), metida en el .p12: tampoco.
    const other = subCa(h.root, "AC COMPONENTES PRUEBAS");
    const leaf = makeCert({ subject: personSubject(NIF), key: personKey, issuer: other });
    const parsed = await parsePkcs12(makePkcs12(personKey, [leaf, other.cert, h.root.cert], PASS), PASS);
    expect(parsed.ok && verifyChain(parsed.value.leaf, h.anchors, new Date())).toEqual({ ok: false, code: "untrusted" });
    // La cadena sale de las anclas aunque el .p12 no la traiga, y el tipo lo fija la emisora.
    const ok = verifyChain(toX509(person), h.anchors, new Date());
    expect(ok.ok && ok.intermediates.map((c) => c.subject.split("\n").pop())).toEqual(["CN=AC USUARIOS PRUEBAS"]);
    const rep = verifyChain(toX509(makeCert({ subject: representativeSubject(NIF, ENTITY), key: personKey, issuer: h.representacion })), h.anchors, new Date());
    expect(rep).toMatchObject({ ok: true, kind: "representante" });
  });

  it("una emisora caducada o que no cuelga de la raíz no vale", () => {
    const stray = testCa("AC SUELTA");
    const anchors: TrustAnchors = { roots: h.anchors.roots, issuers: [{ cert: stray.x509, kind: "persona_fisica" }] };
    const leaf = toX509(makeCert({ subject: personSubject(NIF), key: personKey, issuer: stray }));
    expect(verifyChain(leaf, anchors, new Date())).toEqual({ ok: false, code: "untrusted" });
  });

  it("las anclas FNMT cargan (huella de la raíz fijada, subordinadas firmadas por ella y con su tipo) y no aceptan la autoridad de pruebas", () => {
    const fnmt = fnmtTrustAnchors();
    expect(fnmt.roots[0].fingerprint256).toBe(FNMT_ROOT_SHA256);
    expect(fnmt.issuers.map((i) => [/CN=([^\n]+)/.exec(i.cert.subject)?.[1], i.kind])).toEqual([
      ["AC FNMT Usuarios", "persona_fisica"],
      ["AC Representación", "representante"],
    ]);
    expect(verifyChain(toX509(person), fnmt, new Date())).toEqual({ ok: false, code: "untrusted" });
  });
});

describe("ALTO: coste del PKCS#12 acotado antes de abrirlo y apertura aislada con plazo", { timeout: WORKER_TEST_TIMEOUT }, () => {
  let key: TestKey;
  let leafCert: ReturnType<typeof makeCert>;
  beforeAll(() => {
    key = rsaKey();
    leafCert = makeCert({ subject: personSubject(NIF), key });
  });

  it("mide las iteraciones del MAC, de PBES2/PBKDF2 y del PBE de PKCS#12, también en BER (longitud indefinida y datos troceados)", () => {
    const real = makePkcs12(key, [leafCert], PASS);
    const cost = inspectPkcs12Cost(real);
    expect(cost).toEqual({ ok: true, maxIterations: 2048, operations: 2 }); // MAC + clave (forge no cifra los certificados)
    expect(inspectPkcs12Cost(withIndefiniteOuterLength(real))).toEqual(cost);
    expect(inspectPkcs12Cost(syntheticPfx({ kdf: "pbes2", iterations: 5_000_000 }))).toEqual({ ok: true, maxIterations: 5_000_000, operations: 1 });
    expect(inspectPkcs12Cost(syntheticPfx({ kdf: "pkcs12pbe", iterations: 70_000, chunked: true, macIterations: 9 }))).toEqual({ ok: true, maxIterations: 70_000, operations: 2 });
    expect(inspectPkcs12Cost(Buffer.from("basura"))).toEqual({ ok: false });
  });

  it("rechaza sin colgarse un MAC con 2^31-1 iteraciones, una clave con millones o demasiadas operaciones", async () => {
    const t0 = Date.now();
    expect(await parsePkcs12(withMacIterations(makePkcs12(key, [leafCert], PASS), 2 ** 31 - 1), PASS)).toEqual({ ok: false, code: "too_costly" });
    expect(await parsePkcs12(syntheticPfx({ kdf: "pbes2", iterations: MAX_KDF_ITERATIONS + 1 }), PASS)).toEqual({ ok: false, code: "too_costly" });
    expect(await parsePkcs12(syntheticPfx({ kdf: "pkcs12pbe", iterations: 2048, bags: MAX_KDF_OPERATIONS + 1 }), PASS)).toEqual({ ok: false, code: "too_costly" });
    expect(Date.now() - t0).toBeLessThan(2_000);
  });

  it("el tope admite lo que exportan OpenSSL (2048), Windows (2000), Java (10 000) y Firefox/NSS (hasta 1 000 000)", () => {
    expect(MAX_KDF_ITERATIONS).toBeGreaterThanOrEqual(1_000_000);
    expect(MAX_KDF_OPERATIONS).toBeGreaterThanOrEqual(3);
  });

  it("dentro del hilo aparte: las derivaciones también tienen tope y el plazo corta la apertura", async () => {
    const file = makePkcs12(key, [leafCert], PASS);
    expect(await openPkcs12InWorker(file, PASS, { maxIterations: 1000, timeoutMs: 10_000 })).toEqual({ ok: false, code: "too_costly" });
    expect(await openPkcs12InWorker(file, PASS, { maxIterations: MAX_KDF_ITERATIONS, timeoutMs: 1 })).toEqual({ ok: false, code: "timeout" });
    const ok = await openPkcs12InWorker(file, PASS, { maxIterations: MAX_KDF_ITERATIONS, timeoutMs: 10_000 });
    expect(ok.ok && [ok.keys.length, ok.certs.length]).toEqual([1, 1]);
  });

  it("el bucle de eventos sigue libre mientras se abre", async () => {
    let ticks = 0;
    const timer = setInterval(() => ticks++, 5);
    try {
      await parsePkcs12(makePkcs12(key, [leafCert], PASS, "3des"), PASS);
    } finally {
      clearInterval(timer);
    }
    expect(ticks).toBeGreaterThan(0);
  });
});

describe("instalación del certificado", { timeout: WORKER_TEST_TIMEOUT }, () => {
  let h: ReturnType<typeof testHierarchy>;
  let personKey: TestKey;
  const key = randomBytes(32);

  beforeAll(() => {
    h = testHierarchy();
    personKey = rsaKey();
  });

  function memStore(taxId: string | null, reply: Awaited<ReturnType<CertificateStore["save"]>> = { ok: true }) {
    const saved: SaveCertificateArgs[] = [];
    const store: CertificateStore = { loadTaxId: async () => taxId, save: async (a) => (saved.push(a), reply) };
    return { store, saved };
  }
  const deps = (store: CertificateStore, k: Buffer | null = key) => ({ store, key: k, anchors: h.anchors, now: () => new Date() });
  const personCert = (nif = NIF) => makeCert({ subject: personSubject(nif), key: personKey, issuer: h.usuarios });

  it("persona física con su NIF: se guarda cifrado (sin contraseña), con la cadena de las anclas, y se puede descifrar para el envío", async () => {
    const { store, saved } = memStore(NIF);
    const r = await installCertificate(deps(store), { ownerId: OWNER, file: makePkcs12(personKey, [personCert()], PASS), password: PASS });
    expect(r).toMatchObject({ ok: true, status: { state: "valid", nif: NIF } });
    expect(saved).toHaveLength(1);
    const a = saved[0];
    expect(a).toMatchObject({ p_owner: OWNER, p_nif: NIF, p_kind: "persona_fisica", p_issuer_name: "AC USUARIOS PRUEBAS" });
    expect(a.p_fingerprint).toMatch(/^[0-9A-F]{64}$/);
    expect(JSON.stringify(a)).not.toContain(PASS);
    expect(a.p_key_enc).not.toContain("PRIVATE KEY");
    const keyPem = openSecret(key, a.p_key_enc, certAad(OWNER, "key"));
    expect(keyPem).toContain("-----BEGIN PRIVATE KEY-----");
    expect(openSecret(key, a.p_cert_enc, certAad(OWNER, "cert")).match(/BEGIN CERTIFICATE/g)).toHaveLength(2);
  });

  it("representante de una sociedad: vale si el perfil es la entidad; si el perfil es la persona, no coincide", async () => {
    const rep = makeCert({ subject: representativeSubject(NIF, ENTITY), key: personKey, issuer: h.representacion });
    const file = makePkcs12(personKey, [rep], PASS);
    const ok = memStore(ENTITY);
    expect(await installCertificate(deps(ok.store), { ownerId: OWNER, file, password: PASS })).toMatchObject({ ok: true, status: { nif: ENTITY } });
    expect(ok.saved[0].p_kind).toBe("representante");
    const person = memStore(NIF);
    expect(await installCertificate(deps(person.store), { ownerId: OWNER, file, password: PASS })).toEqual({ ok: false, code: "mismatch", certNif: ENTITY, profileNif: NIF });
    expect(person.saved).toHaveLength(0);
  });

  it("MEDIO: el tipo lo fija la emisora (representante solo de la de representación; persona física solo de la de usuarios)", async () => {
    const repFromUsers = makeCert({ subject: representativeSubject(NIF, ENTITY), key: personKey, issuer: h.usuarios });
    const m = memStore(ENTITY);
    expect(await installCertificate(deps(m.store), { ownerId: OWNER, file: makePkcs12(personKey, [repFromUsers], PASS), password: PASS })).toEqual({ ok: false, code: "untrusted" });
    const personFromRep = makeCert({ subject: personSubject(NIF), key: personKey, issuer: h.representacion });
    const p = memStore(NIF);
    expect(await installCertificate(deps(p.store), { ownerId: OWNER, file: makePkcs12(personKey, [personFromRep], PASS), password: PASS })).toEqual({ ok: false, code: "untrusted" });
    expect([...m.saved, ...p.saved]).toHaveLength(0);
  });

  it("NIF distinto del perfil: mismatch y NO se guarda; perfil sin NIF: se pide primero", async () => {
    const file = makePkcs12(personKey, [personCert("87654321X")], PASS);
    const m = memStore(NIF);
    expect(await installCertificate(deps(m.store), { ownerId: OWNER, file, password: PASS })).toEqual({ ok: false, code: "mismatch", certNif: "87654321X", profileNif: NIF });
    expect(m.saved).toHaveLength(0);
    const none = memStore(null);
    expect(await installCertificate(deps(none.store), { ownerId: OWNER, file, password: PASS })).toMatchObject({ ok: false, code: "tax_id_missing" });
  });

  it("sin VERIFACTU_CERT_KEY falla cerrado antes de abrir nada; caducado, autofirmado, sin contraseña o demasiado costoso tampoco se guardan", async () => {
    const m = memStore(NIF);
    const file = makePkcs12(personKey, [personCert()], PASS);
    expect(await installCertificate(deps(m.store, null), { ownerId: OWNER, file, password: PASS })).toEqual({ ok: false, code: "not_configured" });
    expect(await installCertificate(deps(m.store), { ownerId: OWNER, file, password: "" })).toEqual({ ok: false, code: "password_missing" });
    const old = makeCert({ subject: personSubject(NIF), key: personKey, issuer: h.usuarios, notBefore: new Date(Date.now() - 400 * 86_400_000), notAfter: new Date(Date.now() - 1000) });
    expect(await installCertificate(deps(m.store), { ownerId: OWNER, file: makePkcs12(personKey, [old], PASS), password: PASS })).toEqual({ ok: false, code: "expired" });
    const self = makeCert({ subject: personSubject(NIF), key: personKey });
    expect(await installCertificate(deps(m.store), { ownerId: OWNER, file: makePkcs12(personKey, [self], PASS), password: PASS })).toEqual({ ok: false, code: "untrusted" });
    expect(await installCertificate(deps(m.store), { ownerId: OWNER, file: withMacIterations(file, 2 ** 31 - 1), password: PASS })).toEqual({ ok: false, code: "too_costly" });
    expect(m.saved).toHaveLength(0);
  });

  it("traduce los rechazos de la base de datos (NIF de otra cuenta, NIF cambiado entretanto)", async () => {
    const file = makePkcs12(personKey, [personCert()], PASS);
    expect(await installCertificate(deps(memStore(NIF, { ok: false, reason: "issuer_taken" }).store), { ownerId: OWNER, file, password: PASS })).toMatchObject({ ok: false, code: "issuer_taken" });
    expect(await installCertificate(deps(memStore(NIF, { ok: false, reason: "nif_mismatch" }).store), { ownerId: OWNER, file, password: PASS })).toMatchObject({ ok: false, code: "mismatch" });
    expect(await installCertificate(deps(memStore(NIF, { ok: false, reason: "failed" }).store), { ownerId: OWNER, file, password: PASS })).toEqual({ ok: false, code: "store_failed" });
  });
});
