import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { normalizeTaxId } from "@/lib/tax-id";
import { certAad, openSecret, sealSecret } from "./cert-crypto";
import { fingerprintHex, identityOf, issuerName, parsePkcs12, subjectOf, toPems, verifyChain, MAX_PASSWORD_CHARS, MAX_PKCS12_BYTES, type ChainFailure, type Pkcs12Failure } from "./pkcs12";
import type { TrustAnchors } from "./trust";

/**
 * Certificado electrónico de cada titular para remitir sus registros a la AEAT (decisión del dueño: firma con el certificado de
 * cada cliente). Aquí: estado (sin datos sensibles), instalación comprobada, borrado y lectura para el envío.
 *
 * Al instalar se comprueba, en este orden: que el .p12 se abre con la contraseña y trae una clave con su certificado; que la
 * cadena llega a una raíz de confianza (FNMT, src/server/verifactu/trust.ts) y que está vigente; que el sujeto trae un NIF
 * válido; y que ese NIF es el del perfil. Solo entonces se cifran clave y certificado (AES-256-GCM, cert-crypto.ts) y se
 * guardan con verifactu_certificate_save, que repite en SQL la comprobación del NIF y la vigencia y marca la cadena verificada.
 * La contraseña no se guarda ni se registra en ningún sitio.
 */

export type CertificateState = "none" | "valid" | "expired" | "mismatch";

export interface CertificateStatus {
  state: CertificateState;
  nif?: string;
  holder?: string;
  /** ISO 8601. */
  notAfter?: string;
}

interface CertificateMetaRow {
  nif: string;
  holder_name: string;
  not_after: string;
}

/**
 * Estado del certificado del titular, sin nada sensible. Vale con el cliente de sesión (RLS: el titular solo ve sus metadatos)
 * o con el de service_role. «mismatch»: el NIF del perfil ya no es el del certificado (no se remite nada).
 * Si no se puede leer (p. ej., la migración aún no está aplicada), responde «none»: sin certificado no se envía.
 */
export async function getCertificateStatus(supabase: SupabaseClient, userId: string, now: Date = new Date()): Promise<CertificateStatus> {
  const [cert, profile] = await Promise.all([
    supabase.from("verifactu_certificates").select("nif,holder_name,not_after").eq("owner_id", userId).maybeSingle<CertificateMetaRow>(),
    supabase.from("profiles").select("tax_id").eq("id", userId).maybeSingle<{ tax_id: string | null }>(),
  ]);
  if (cert.error) {
    console.error("[verifactu] no se ha podido leer el estado del certificado", { code: cert.error.code ?? "desconocido" });
    return { state: "none" };
  }
  if (!cert.data) return { state: "none" };
  const meta = { nif: cert.data.nif, holder: cert.data.holder_name, notAfter: new Date(cert.data.not_after).toISOString() };
  if (normalizeTaxId(profile.data?.tax_id) !== cert.data.nif) return { state: "mismatch", ...meta };
  if (Date.parse(cert.data.not_after) <= now.getTime()) return { state: "expired", ...meta };
  return { state: "valid", ...meta };
}

export type InstallFailure =
  | "not_configured"
  | "password_missing"
  | Pkcs12Failure
  | ChainFailure
  | "no_nif"
  | "tax_id_missing"
  | "mismatch"
  | "issuer_taken"
  | "store_failed";

export type InstallResult = { ok: true; status: CertificateStatus } | { ok: false; code: InstallFailure; certNif?: string; profileNif?: string };

export interface SaveCertificateArgs {
  p_owner: string;
  p_nif: string;
  p_kind: "persona_fisica" | "representante";
  p_holder_name: string;
  p_issuer_name: string;
  p_fingerprint: string;
  p_not_before: string;
  p_not_after: string;
  p_key_enc: string;
  p_cert_enc: string;
}

export interface CertificateStore {
  loadTaxId(ownerId: string): Promise<string | null>;
  save(args: SaveCertificateArgs): Promise<{ ok: true } | { ok: false; reason: "nif_mismatch" | "issuer_taken" | "not_valid_now" | "failed" }>;
}

export interface InstallDeps {
  store: CertificateStore;
  /** Clave de cifrado (certKeyFromEnv). null: no se instala nada. */
  key: Buffer | null;
  anchors: TrustAnchors;
  now: () => Date;
}

export async function installCertificate(deps: InstallDeps, input: { ownerId: string; file: Buffer; password: string }): Promise<InstallResult> {
  if (!deps.key) return { ok: false, code: "not_configured" };
  if (!input.password || input.password.length > MAX_PASSWORD_CHARS) return { ok: false, code: "password_missing" };
  if (input.file.length === 0 || input.file.length > MAX_PKCS12_BYTES) return { ok: false, code: "invalid_file" };

  const parsed = await parsePkcs12(input.file, input.password);
  if (!parsed.ok) return { ok: false, code: parsed.code };
  const now = deps.now();
  const chain = verifyChain(parsed.value.leaf, deps.anchors, now);
  if (!chain.ok) return { ok: false, code: chain.code };

  const identity = identityOf(subjectOf(parsed.value.leaf));
  if (!identity) return { ok: false, code: "no_nif" };
  // El tipo lo fija la emisora: un «representante» solo de AC Representación, una persona física solo de AC FNMT Usuarios.
  if (identity.kind !== chain.kind) return { ok: false, code: "untrusted" };
  const rawTaxId = await deps.store.loadTaxId(input.ownerId);
  if (!rawTaxId?.trim()) return { ok: false, code: "tax_id_missing", certNif: identity.nif };
  const profileNif = normalizeTaxId(rawTaxId);
  if (profileNif !== identity.nif) return { ok: false, code: "mismatch", certNif: identity.nif, profileNif };

  const { keyPem, certPem } = toPems(parsed.value, chain.intermediates);
  const leaf = parsed.value.leaf;
  const notAfter = new Date(leaf.validTo).toISOString();
  const saved = await deps.store.save({
    p_owner: input.ownerId,
    p_nif: identity.nif,
    p_kind: identity.kind,
    p_holder_name: identity.holder,
    p_issuer_name: issuerName(leaf),
    p_fingerprint: fingerprintHex(leaf),
    p_not_before: new Date(leaf.validFrom).toISOString(),
    p_not_after: notAfter,
    p_key_enc: sealSecret(deps.key, keyPem, certAad(input.ownerId, "key")),
    p_cert_enc: sealSecret(deps.key, certPem, certAad(input.ownerId, "cert")),
  });
  if (!saved.ok) {
    if (saved.reason === "nif_mismatch") return { ok: false, code: "mismatch", certNif: identity.nif, profileNif };
    if (saved.reason === "issuer_taken") return { ok: false, code: "issuer_taken", certNif: identity.nif };
    if (saved.reason === "not_valid_now") return { ok: false, code: "expired" };
    return { ok: false, code: "store_failed" };
  }
  return { ok: true, status: { state: "valid", nif: identity.nif, holder: identity.holder, notAfter } };
}

/** Almacén con el cliente de service_role. Errores: solo el código corto, nunca datos del certificado. */
export function supabaseCertificateStore(db: SupabaseClient): CertificateStore {
  return {
    async loadTaxId(ownerId) {
      const { data, error } = await db.from("profiles").select("tax_id").eq("id", ownerId).maybeSingle<{ tax_id: string | null }>();
      if (error) throw new Error("verifactu: no se ha podido leer el perfil");
      return data?.tax_id ?? null;
    },
    async save(args) {
      const { error } = await db.rpc("verifactu_certificate_save", args);
      if (!error) return { ok: true };
      const m = error.message ?? "";
      if (m.includes("nif_mismatch")) return { ok: false, reason: "nif_mismatch" };
      if (m.includes("issuer_taken")) return { ok: false, reason: "issuer_taken" };
      if (m.includes("certificate_not_valid_now")) return { ok: false, reason: "not_valid_now" };
      console.error("[verifactu] no se ha podido guardar el certificado", { code: error.code ?? "desconocido" });
      return { ok: false, reason: "failed" };
    },
  };
}

/** Borra el certificado del titular (service_role). La cadena sigue; sin certificado no se remite. */
export async function deleteCertificate(db: SupabaseClient, ownerId: string): Promise<boolean> {
  const { data, error } = await db.rpc("verifactu_certificate_delete", { p_owner: ownerId });
  if (error) throw new Error("verifactu: no se ha podido borrar el certificado");
  return data === true;
}

export interface SigningCredentials {
  nif: string;
  keyPem: string;
  certPem: string;
}

/**
 * Clave y certificado descifrados para el TLS mutuo (service_role). null si no hay certificado, si está caducado o si no se
 * puede descifrar (clave de entorno distinta o datos alterados: GCM lo detecta). Nunca se registran.
 */
export async function loadSigningCredentials(db: SupabaseClient, ownerId: string, key: Buffer | null, now: Date): Promise<SigningCredentials | null> {
  if (!key) return null;
  const { data, error } = await db
    .from("verifactu_certificates")
    .select("nif,not_after,key_enc,cert_enc")
    .eq("owner_id", ownerId)
    .maybeSingle<{ nif: string; not_after: string; key_enc: string; cert_enc: string }>();
  if (error) throw new Error("verifactu: no se ha podido leer el certificado");
  if (!data || Date.parse(data.not_after) <= now.getTime()) return null;
  try {
    return { nif: data.nif, keyPem: openSecret(key, data.key_enc, certAad(ownerId, "key")), certPem: openSecret(key, data.cert_enc, certAad(ownerId, "cert")) };
  } catch {
    console.error("[verifactu] el certificado no se puede descifrar", { code: "cert_decrypt_failed" });
    return null;
  }
}
