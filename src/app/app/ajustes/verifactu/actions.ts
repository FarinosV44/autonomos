"use server";

import { revalidatePath } from "next/cache";
import { createServiceClient } from "@/lib/supabase/server";
import { limiters } from "@/server/http";
import { queueCertificateEmail } from "@/server/email/account-emails";
import { reauthMethod, verifyReauth } from "@/server/privacy/reauth";
import { requireSessionUser } from "@/server/session";
import type { User } from "@supabase/supabase-js";
import { certKeyFromEnv } from "@/server/verifactu/cert-crypto";
import { deleteCertificate, installCertificate, supabaseCertificateStore, type InstallFailure } from "@/server/verifactu/certificate";
import { MAX_PKCS12_BYTES } from "@/server/verifactu/pkcs12";
import { fnmtTrustAnchors } from "@/server/verifactu/trust";

/**
 * Certificado electrónico para VERI*FACTU (Ajustes → VERI*FACTU). Server actions: Next comprueba el origen (CSRF). Orden:
 * sesión y segundo factor (requireSessionUser) → límite por minuto → código TOTP NUEVO de un factor anterior a esta sesión
 * (verifyReauth; sin verificación en dos pasos no se admite) → acción con service_role. El titular sale de la sesión: el
 * formulario no lleva ningún identificador. La contraseña del .p12 solo se usa para abrirlo; no se guarda ni se registra.
 */
export type CertificateActionState = { ok: boolean; message?: string; errors?: Record<string, string> };

const PATH = "/app/ajustes/verifactu/";

const MESSAGES: Record<InstallFailure, string> = {
  not_configured: "La subida de certificados no está disponible ahora mismo. Inténtalo más tarde o escríbenos desde Contacto.",
  password_missing: "Escribe la contraseña del certificado.",
  invalid_file: "El archivo no es un certificado .p12 o .pfx válido.",
  bad_password: "La contraseña no abre este certificado.",
  no_key: "El archivo no incluye la clave privada. Exporta el certificado «con la clave privada».",
  multiple_keys: "El archivo incluye varias claves privadas. Exporta solo tu certificado.",
  no_matching_cert: "El archivo no incluye el certificado de su clave privada.",
  too_costly: "El archivo usa una protección desmesurada que no podemos abrir. Expórtalo de nuevo con las opciones por defecto (navegador, Windows u OpenSSL).",
  timeout: "El certificado ha tardado demasiado en abrirse. Expórtalo de nuevo con las opciones por defecto e inténtalo otra vez.",
  unavailable: "Ahora mismo no podemos procesar el certificado. Inténtalo de nuevo en unos minutos.",
  untrusted: "El certificado no lo ha emitido una autoridad admitida. Por ahora solo admitimos certificados de la FNMT: de persona física (AC FNMT Usuarios) o de representante (AC Representación).",
  expired: "El certificado está caducado. Renuévalo y súbelo de nuevo.",
  not_yet_valid: "El certificado aún no está en vigor.",
  is_ca: "Ese archivo es el certificado de una autoridad, no el tuyo.",
  not_client_auth: "Ese certificado no sirve para identificarse ante la Agencia Tributaria.",
  no_nif: "No encontramos un NIF válido en el certificado.",
  tax_id_missing: "Primero indica tu NIF en Ajustes: el certificado debe ser de ese NIF.",
  mismatch: "El NIF del certificado no coincide con el de tu perfil. No lo hemos guardado.",
  issuer_taken: "Ese NIF ya lo usa otra cuenta para VERI*FACTU. Escríbenos desde Contacto.",
  store_failed: "No hemos podido guardar el certificado. Inténtalo de nuevo en unos minutos.",
};

async function guard(form: FormData): Promise<{ ok: true; userId: string; user: User } | { ok: false; state: CertificateActionState }> {
  const { supabase, user, amr } = await requireSessionUser(PATH);
  const rate = limiters.verifactuCertificate.check("verifactu-cert:" + user.id);
  if (!rate.ok) return { ok: false, state: { ok: false, message: "Demasiados intentos seguidos. Espera un minuto." } };
  if (reauthMethod(user, amr) !== "totp") {
    // Solo vale un segundo factor activado ANTES de iniciar esta sesión (así, quien robe una sesión no puede activar el suyo y
    // subir un certificado). Si ya lo tiene pero lo activó en esta sesión, basta con salir y volver a entrar.
    const hasTotp = (user.factors ?? []).some((f) => f.factor_type === "totp" && f.status === "verified");
    const message = hasTotp
      ? "Por seguridad, cierra sesión y vuelve a entrar (con el código de tu aplicación de autenticación): has activado la verificación en dos pasos en esta misma sesión."
      : "Activa la verificación en dos pasos (Ajustes → Seguridad) y vuelve a entrar: es obligatoria para gestionar el certificado.";
    return { ok: false, state: { ok: false, message } };
  }
  const re = await verifyReauth({ mfa: supabase.auth.mfa, checkPassword: async () => null, now: () => new Date() }, user, { code: form.get("codigo") }, amr);
  if (!re.ok) return { ok: false, state: { ok: false, errors: { codigo: re.message } } };
  return { ok: true, userId: user.id, user };
}

export async function uploadCertificate(_prev: CertificateActionState, form: FormData): Promise<CertificateActionState> {
  const file = form.get("certificado");
  const password = form.get("contrasena");
  if (!(file instanceof File) || file.size === 0) return { ok: false, errors: { certificado: "Elige el archivo .p12 o .pfx de tu certificado." } };
  if (file.size > MAX_PKCS12_BYTES) return { ok: false, errors: { certificado: "El archivo es demasiado grande para ser un certificado." } };
  if (typeof password !== "string" || !password) return { ok: false, errors: { contrasena: MESSAGES.password_missing } };
  const key = certKeyFromEnv();
  if (!key) return { ok: false, message: MESSAGES.not_configured };

  const g = await guard(form);
  if (!g.ok) return g.state;
  const db = createServiceClient();
  if (!db) return { ok: false, message: MESSAGES.not_configured };

  const result = await installCertificate(
    { store: supabaseCertificateStore(db), key, anchors: fnmtTrustAnchors(), now: () => new Date() },
    { ownerId: g.userId, file: Buffer.from(await file.arrayBuffer()), password },
  );
  if (!result.ok) {
    const detail = result.code === "mismatch" && result.certNif ? ` (certificado: ${result.certNif}; perfil: ${result.profileNif ?? "sin NIF"})` : "";
    const field = result.code === "bad_password" || result.code === "password_missing" ? "contrasena" : result.code === "invalid_file" ? "certificado" : null;
    return field ? { ok: false, errors: { [field]: MESSAGES[result.code] } } : { ok: false, message: MESSAGES[result.code] + detail };
  }
  revalidatePath(PATH);
  queueCertificateEmail(g.user, { kind: "saved", validUntil: result.status.notAfter ?? null });
  return { ok: true, message: "Certificado guardado. Tus registros de facturación se enviarán a la Agencia Tributaria con él." };
}

export async function removeCertificate(_prev: CertificateActionState, form: FormData): Promise<CertificateActionState> {
  const g = await guard(form);
  if (!g.ok) return g.state;
  const db = createServiceClient();
  if (!db) return { ok: false, message: "No está disponible ahora mismo. Inténtalo más tarde." };
  try {
    const removed = await deleteCertificate(db, g.userId);
    revalidatePath(PATH);
    if (removed) queueCertificateEmail(g.user, { kind: "removed" });
    return removed
      ? { ok: true, message: "Certificado borrado. Tus facturas se siguen registrando, pero no se enviarán a la Agencia Tributaria hasta que subas otro." }
      : { ok: true, message: "No tenías ningún certificado guardado." };
  } catch {
    return { ok: false, message: "No hemos podido borrar el certificado. Inténtalo de nuevo en unos minutos." };
  }
}
