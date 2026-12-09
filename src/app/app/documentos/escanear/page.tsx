import type { Metadata } from "next";
import { BulkDocumentUploader } from "@/components/app/BulkDocumentUploader";
import { DocumentUploader } from "@/components/app/DocumentUploader";
import { PageHeader } from "@/components/app/ui";
import { DOCUMENT_AI_UNAVAILABLE } from "@/server/documents/config";
import { documentAiAvailable, loadQuota } from "@/server/documents/inbox";
import { documentConsents } from "@/server/documents/store";
import { DocumentAiNotice } from "@/components/app/DocumentAiNotice";
import { UpgradeNotice } from "@/components/app/UpgradeNotice";
import { FEATURE_NAME, featureAccess } from "@/server/billing/features";
import { requireSessionUser } from "@/server/session";

export const metadata: Metadata = { title: "Escanear factura o ticket", robots: { index: false, follow: false } };

/** Pantalla de captura (acceso directo de la app instalada y botón «Escanear factura o ticket»). */
export default async function Page() {
  const { supabase, user } = await requireSessionUser("/app/documentos/escanear/");
  const [quota, consents, bulk] = await Promise.all([loadQuota(supabase, user.id), documentConsents(supabase, user.id), featureAccess(supabase, user.id, "masiva")]);
  const enabled = documentAiAvailable();
  const left = quota ? Math.max(0, quota.limit - quota.used) + (quota.credits ?? 0) : null;
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader title="Escanear factura o ticket" back={{ href: "/app/documentos/", label: "Documentos" }} />
      {enabled && !consents.notice && <DocumentAiNotice back="escanear" />}
      <DocumentUploader enabled={enabled && consents.notice && consents.privacy} disabledReason={!enabled ? DOCUMENT_AI_UNAVAILABLE : !consents.privacy ? "Acepta la política de privacidad para subir documentos." : "Acepta el aviso de arriba para empezar a escanear."} />
      {left !== null && (
        <p className="text-sm text-tinta-2" data-testid="quota">
          {quota?.kind === "trial" ? "Te quedan " + left + " documentos de la prueba gratuita." : "Te quedan " + left + " lecturas este mes."} Cuenta cada lectura en la que la IA llega a leer el documento; si el servicio falla sin leerlo, no se descuenta.
        </p>
      )}
      {bulk.allowed ? (
        <BulkDocumentUploader
          enabled={enabled && consents.notice && consents.privacy}
          disabledReason={!enabled ? DOCUMENT_AI_UNAVAILABLE : !consents.privacy ? "Acepta la política de privacidad para subir documentos." : "Acepta el aviso de arriba para empezar a escanear."}
          quotaLeft={left}
          dailyLeft={quota?.dailyCallsLeft ?? null}
          quotaKind={quota?.kind ?? null}
        />
      ) : (
        <UpgradeNotice name={FEATURE_NAME.masiva} plan={bulk.requiredPlan} />
      )}
      <section aria-labelledby="consejos-h" className="rounded-2xl border border-linea bg-blanco p-5">
        <h2 id="consejos-h" className="font-[700]">Para que se lea bien</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-[0.95rem] text-tinta-2">
          <li>Pon el ticket sobre una superficie lisa y con buena luz, sin sombras ni reflejos.</li>
          <li>Que se vea entero, de borde a borde, y la cámara recta encima.</li>
          <li>Una foto por documento. Si es un PDF, sube solo las páginas de la factura (hasta 10).</li>
          <li>Si la foto sale borrosa te avisaremos para que compares los datos antes de confirmar.</li>
        </ul>
      </section>
    </div>
  );
}
