import type { IssueState } from "@/lib/issue-invoice";
import { CERTIFICATE_SETTINGS_PATH } from "@/lib/issue-invoice";
import { IssueInvoiceForm } from "./IssueInvoiceForm";
import { Alert, Card, PageHeader } from "./ui";
import { AppLink } from "./ui/AppLink";

export type IssueBlocker = "certificate_none" | "certificate_expired" | "certificate_mismatch" | "sif_not_configured" | "profile_incomplete" | "cash_basis";

const BLOCKER: Record<IssueBlocker, { title: string; body: string; href?: string; link?: string }> = {
  certificate_none: {
    title: "Antes de emitir, sube tu certificado electrónico",
    body: "Con VERI*FACTU cada factura se registra y se envía a la AEAT a tu nombre, firmada con tu certificado. Sin él no podemos emitir.",
    href: CERTIFICATE_SETTINGS_PATH,
    link: "Ir a Ajustes → Certificado y VeriFactu",
  },
  certificate_expired: {
    title: "Tu certificado electrónico ha caducado",
    body: "Sube un certificado vigente para seguir emitiendo facturas.",
    href: CERTIFICATE_SETTINGS_PATH,
    link: "Ir a Ajustes → Certificado y VeriFactu",
  },
  certificate_mismatch: {
    title: "El NIF de tu certificado no coincide con el de tu perfil",
    body: "Las facturas se emiten con el NIF de tu perfil y se firman con tu certificado: tienen que ser el mismo.",
    href: CERTIFICATE_SETTINGS_PATH,
    link: "Ir a Ajustes → Certificado y VeriFactu",
  },
  sif_not_configured: {
    title: "La emisión con VERI*FACTU todavía no está activada",
    body: "Estamos terminando de prepararla. Mientras tanto puedes seguir registrando tus ingresos en «Ingresos y gastos».",
  },
  cash_basis: {
    title: "Aplicas el régimen especial del criterio de caja",
    body: "Tus facturas tienen que llevar la mención «Régimen especial del criterio de caja» y la emisión desde aquí todavía no la incluye. Si ya no lo aplicas, cámbialo en Ajustes.",
    href: "/app/ajustes/",
    link: "Ir a Ajustes",
  },
  profile_incomplete: {
    title: "Completa tu nombre y tu NIF",
    body: "Salen en cada factura que emites y en su registro.",
    href: "/app/ajustes/",
    link: "Ir a Ajustes",
  },
};

/** Pantalla de emisión (la usan /app/facturas/emitir/ y su vista previa): avisos que bloquean arriba y el formulario. */
export function IssueInvoiceScreen({
  blockers,
  action,
  today,
  requestId,
  issuerAddress,
}: {
  blockers: IssueBlocker[];
  action: (prev: IssueState, form: FormData) => Promise<IssueState>;
  today: string;
  requestId: string;
  issuerAddress?: string;
}) {
  return (
    <div className="space-y-6">
      <PageHeader
        back={{ href: "/app/facturas/", label: "Volver a ingresos y gastos" }}
        eyebrow="VERI*FACTU"
        title="Emitir factura"
        description="La factura se numera sola, se registra con su huella encadenada y lleva el código QR tributario. Podrás descargarla en PDF."
      />
      {blockers.map((b) => {
        const t = BLOCKER[b];
        return (
          <Alert key={b} tone="warn" title={t.title} testId={`blocker-${b}`}>
            {t.body}
            {t.href && (
              <>
                {" "}
                <AppLink href={t.href} className="font-semibold underline underline-offset-2">{t.link}</AppLink>
              </>
            )}
          </Alert>
        );
      })}
      <Card>
        <IssueInvoiceForm action={action} today={today} requestId={requestId} issuerAddress={issuerAddress} blocked={blockers.length > 0} />
      </Card>
    </div>
  );
}
