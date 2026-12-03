import type { Metadata } from "next";
import { Alert, Card, PageHeader, Pill, type PillTone } from "@/components/app/ui";
import { AppLink } from "@/components/app/ui/AppLink";
import { reauthMethod } from "@/server/privacy/reauth";
import { requireSessionUser } from "@/server/session";
import { certKeyFromEnv } from "@/server/verifactu/cert-crypto";
import { getCertificateStatus, type CertificateState } from "@/server/verifactu/certificate";
import { DeleteCertificateForm, UploadCertificateForm } from "./CertificateForms";

export const metadata: Metadata = { title: "VERI*FACTU: certificado electrónico", robots: { index: false, follow: false } };

const STATE: Record<CertificateState, { tone: PillTone; label: string; text: string }> = {
  none: { tone: "neutral", label: "Sin certificado", text: "Tus registros de facturación se generan y se guardan, pero no se envían a la Agencia Tributaria hasta que subas tu certificado." },
  valid: { tone: "ok", label: "Válido", text: "Tus registros de facturación se envían a la Agencia Tributaria con este certificado." },
  expired: { tone: "stop", label: "Caducado", text: "No se envía nada a la Agencia Tributaria. Renueva el certificado y súbelo de nuevo." },
  mismatch: { tone: "stop", label: "No coincide", text: "El NIF de tu perfil ya no es el del certificado. No se envía nada hasta que lo corrijas o subas el certificado de tu NIF." },
};

const dateEs = (iso: string) => new Date(iso).toLocaleDateString("es-ES", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Europe/Madrid" });

/** Certificado electrónico del titular para la remisión VERI*FACTU: estado, titular, NIF, caducidad, subir y borrar. */
export default async function Page() {
  const { supabase, user, amr } = await requireSessionUser("/app/ajustes/verifactu/");
  const status = await getCertificateStatus(supabase, user.id);
  const hasTotp = reauthMethod(user, amr) === "totp";
  // Tiene el segundo factor, pero lo activó en esta misma sesión: solo cuenta uno anterior al inicio de sesión.
  const totpThisSession = !hasTotp && (user.factors ?? []).some((f) => f.factor_type === "totp" && f.status === "verified");
  const configured = certKeyFromEnv() !== null;
  const s = STATE[status.state];
  return (
    <div className="space-y-6">
      <PageHeader
        back={{ href: "/app/ajustes/", label: "Ajustes" }}
        title="VERI*FACTU: tu certificado"
        description="Para enviar tus registros de facturación a la Agencia Tributaria necesitamos tu certificado electrónico. Cada envío va firmado con él, a tu nombre."
      />

      <Card title="Estado" testId="verifactu-cert-estado" actions={<Pill tone={s.tone}>{s.label}</Pill>}>
        <p className="max-w-3xl text-tinta-2">{s.text}</p>
        {status.state !== "none" && (
          <dl className="mt-4 grid gap-x-6 gap-y-3 sm:grid-cols-3">
            <div>
              <dt className="text-sm text-tinta-2">Titular</dt>
              <dd className="romper font-semibold">{status.holder}</dd>
            </div>
            <div>
              <dt className="text-sm text-tinta-2">NIF</dt>
              <dd className="font-semibold cifra-tab">{status.nif}</dd>
            </div>
            <div>
              <dt className="text-sm text-tinta-2">Caduca</dt>
              <dd className="font-semibold cifra-tab">{status.notAfter ? dateEs(status.notAfter) : "—"}</dd>
            </div>
          </dl>
        )}
      </Card>

      <Card title={status.state === "none" ? "Subir tu certificado" : "Sustituir el certificado"} description="Archivo .p12 o .pfx exportado con la clave privada. Por ahora admitimos certificados de la FNMT: de persona física o de representante de una sociedad.">
        {!configured ? (
          <Alert tone="warn">La subida de certificados no está disponible ahora mismo. Inténtalo más tarde.</Alert>
        ) : totpThisSession ? (
          <Alert tone="warn" title="Cierra sesión y vuelve a entrar">
            Has activado la verificación en dos pasos en esta misma sesión. Por seguridad, el certificado solo se puede gestionar desde una sesión iniciada con ella: cierra sesión, entra de nuevo con el código de tu aplicación y vuelve aquí.
          </Alert>
        ) : !hasTotp ? (
          <Alert tone="warn" title="Necesitas la verificación en dos pasos">
            Por seguridad, solo puedes gestionar tu certificado con un código de tu aplicación de autenticación.{" "}
            <AppLink href="/app/ajustes/seguridad/" className="font-semibold underline">Actívala en Seguridad</AppLink> y vuelve a entrar.
          </Alert>
        ) : (
          <UploadCertificateForm replacing={status.state !== "none"} />
        )}
      </Card>

      {status.state !== "none" && hasTotp && (
        <Card title="Borrar el certificado" description="Dejaremos de enviar tus registros a la Agencia Tributaria. Tus facturas se siguen registrando y encadenando; se enviarán cuando subas otro certificado.">
          <DeleteCertificateForm />
        </Card>
      )}

      <Card title="Cómo lo protegemos" surface="muted">
        <ul className="max-w-3xl list-disc space-y-1.5 pl-5 text-tinta-2">
          <li>Comprobamos que el certificado está en vigor, que lo ha emitido la FNMT y que su NIF es el de tu perfil. Si no, no se guarda.</li>
          <li>Guardamos la clave y el certificado cifrados (AES-256-GCM) con una clave que no está en la base de datos. La contraseña no la guardamos.</li>
          <li>Solo se usa para enviar a la Agencia Tributaria tus registros de facturación. Puedes borrarlo cuando quieras.</li>
        </ul>
      </Card>
    </div>
  );
}
