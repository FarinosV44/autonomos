import { REMISSION_LABEL, type IssueState } from "@/lib/issue-invoice";
import type { RemissionView, VerifactuInvoiceView } from "@/server/verifactu/invoice-view";
import { VoidRegisteredForm } from "./VoidRegisteredForm";
import { Alert, AppIcon, Card, Pill, shortDate } from "./ui";

const PILL_TONE = { info: "info", warn: "warn", error: "stop", success: "ok" } as const;

function Remission({ title, r, testId }: { title: string; r: RemissionView; testId: string }) {
  const s = REMISSION_LABEL[r.status] ?? { label: "Estado desconocido", tone: "info" as const, help: "" };
  return (
    <div className="space-y-2" data-testid={testId}>
      <p className="flex flex-wrap items-center gap-2">
        <span className="font-semibold">{title}:</span>
        <Pill tone={PILL_TONE[s.tone]}>{s.label}</Pill>
        {r.updatedAt && <span className="text-sm text-tinta-2">{shortDate(r.updatedAt.slice(0, 10))}</span>}
      </p>
      {s.help && <p className="text-[0.95rem] text-tinta-2">{s.help}</p>}
      {r.csv && (
        <p className="text-[0.95rem]">
          Código seguro de verificación (CSV) de la AEAT: <span className="cifra romper font-semibold">{r.csv}</span>
        </p>
      )}
      {r.error && (
        <Alert tone={r.status === "rejected" ? "error" : "warn"} title="Respuesta de la AEAT" live={false}>
          <span className="romper">{r.error}</span>
        </Alert>
      )}
    </div>
  );
}

/** Bloque VERI*FACTU de la ficha de una factura registrada: remisión, PDF con QR y anulación con confirmación en la página. */
export function VerifactuPanel({ invoiceId, view, voidAction, pdfHref }: { invoiceId: string; view: VerifactuInvoiceView; voidAction: (prev: IssueState, form: FormData) => Promise<IssueState>; pdfHref: string }) {
  const voided = Boolean(view.anulacion);
  return (
    <Card title="Registro VERI*FACTU" description={`Factura ${view.numSerie} · registro nº ${view.chainSeq} de tu cadena`} testId="verifactu-panel">
      <div className="space-y-5">
        <Remission title="Alta" r={view.alta} testId="remision-alta" />
        {view.anulacion && <Remission title="Anulación" r={view.anulacion} testId="remision-anulacion" />}
        <p className="text-sm text-tinta-2">
          Huella del registro: <span className="cifra romper">{view.hash}</span>
        </p>
        <div className="flex flex-wrap gap-3">
          {/* Descarga de fichero: enlace normal (no navegación del cliente). */}
          <a href={pdfHref} className="btn btn-secundario" download data-testid="pdf-link">
            <AppIcon name="download" className="size-5" />
            Descargar PDF
          </a>
        </div>
        {!voided && (
          <div className="border-t border-linea-suave pt-4">
            <h3 className="font-semibold">Anular esta factura</h3>
            <p className="mb-3 mt-1 text-[0.95rem] text-tinta-2">Si la emitiste por error. Para corregir un importe o un dato del cliente, más adelante podrás emitir una factura rectificativa.</p>
            <VoidRegisteredForm invoiceId={invoiceId} numSerie={view.numSerie} action={voidAction} />
          </div>
        )}
      </div>
    </Card>
  );
}
