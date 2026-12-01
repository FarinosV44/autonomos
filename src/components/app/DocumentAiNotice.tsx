import { acceptDocumentAiNotice } from "@/app/app/documentos/actions";
import { AppLink } from "./ui/AppLink";

/**
 * Aviso de la lectura de documentos con IA. Se reconoce UNA vez y queda guardado en el servidor
 * (profiles.document_ai_notice_accepted_at): sin él, la subida y la lectura se rechazan en el servidor.
 */
export function DocumentAiNotice({ back }: { back: "bandeja" | "escanear" }) {
  return (
    <section aria-labelledby="aviso-ia-h" className="rounded-2xl border border-hacienda/40 bg-hacienda-claro p-5 sm:p-6" data-testid="document-ai-notice">
      <h2 id="aviso-ia-h" className="text-lg font-[700]">Antes de escanear: cómo leemos tus documentos</h2>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-[0.95rem] text-tinta">
        <li>Para leer el ticket o la factura enviamos la foto o el PDF a Anthropic, el proveedor del modelo de IA, que actúa como encargado del tratamiento. No enviamos tu nombre ni tu NIF.</li>
        <li>El documento original se guarda en tu cuenta, en un almacenamiento privado al que solo accedes tú.</li>
        <li>La IA puede equivocarse: comprobamos las cuentas de forma automática y nada se registra hasta que lo revises y lo confirmes. La deducibilidad la decides tú.</li>
        <li>Si prefieres no usarla, puedes registrar tus gastos a mano en «Ingresos y gastos».</li>
      </ul>
      <p className="mt-2 text-sm text-tinta-2">
        Más detalle en la <AppLink href="/legal/privacidad/" className="font-semibold underline underline-offset-2">política de privacidad</AppLink>.
      </p>
      <form action={acceptDocumentAiNotice} className="mt-4">
        <input type="hidden" name="volver" value={back} />
        <button className="btn btn-primario">Entendido, quiero escanear</button>
      </form>
    </section>
  );
}
