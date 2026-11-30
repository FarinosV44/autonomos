import type { Metadata } from "next";
import { ImportWizard } from "@/components/app/ImportWizard";
import { IMPORT_LIMITS } from "@/lib/import";

export const metadata: Metadata = { title: "Importar facturas", robots: { index: false, follow: false } };

export default function Page() {
  return (
    <div>
      <h1 className="text-3xl font-[750]">Importar facturas</h1>
      <p className="mt-1 max-w-3xl text-tinta-2">
        Trae tus ingresos y gastos desde otro programa o desde una hoja de cálculo. Antes de guardar nada ves una vista previa fila a fila, con los errores y los duplicados.
      </p>
      <ul className="mt-4 max-w-3xl list-disc space-y-1 pl-5 text-tinta-2">
        <li>Formato CSV (separado por «;», «,» o tabulador). En Excel: Guardar como → CSV.</li>
        <li>Necesitamos como mínimo la fecha, la base imponible (o el total) y el tipo de IVA (o la cuota). El resto es opcional.</li>
        <li>Importamos ingresos o gastos en cada archivo. Los gastos quedan pendientes de revisar: no se deducen hasta que los confirmes.</li>
        <li>El archivo se lee en nuestro servidor y no se conserva; solo se guardan las facturas que confirmes.</li>
      </ul>
      <div className="mt-8">
        <ImportWizard maxKb={Math.round(IMPORT_LIMITS.maxBytes / 1000)} maxRows={IMPORT_LIMITS.maxRows} />
      </div>
    </div>
  );
}
