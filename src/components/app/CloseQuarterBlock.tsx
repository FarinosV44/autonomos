import { AppLink } from "@/components/app/ui/AppLink";
import { Card } from "./ui/Card";
import { AppIcon } from "./ui/icons";
import { Pill } from "./ui/Pill";

export interface PendingItem {
  id: string;
  title: string;
  text: string;
  action: { href: string; label: string };
  second?: { href: string; label: string };
}

/**
 * Lo que queda por hacer para que los modelos del trimestre salgan completos. Una sola lista, con una acción por
 * renglón; las cifras de plazos e importes viven en el panel de dinero, no aquí.
 */
export function closeQuarterItems(input: { hasAnyInvoices?: boolean; quarterInvoiceCount: number; pendingReview: number; alertsAvailable: boolean; alertsConfigured: boolean }): PendingItem[] {
  const items: PendingItem[] = [];
  if (input.pendingReview > 0) {
    const n = input.pendingReview;
    items.push({
      id: "revisar",
      title: n === 1 ? "Tienes 1 gasto por revisar" : `Tienes ${n} gastos por revisar`,
      text: "Mientras no los confirmes como deducibles o no, no restan de tu beneficio y tu IRPF sale más alto de lo real.",
      action: { href: "/app/facturas/?filtro=revisar", label: "Revisar ahora" },
    });
  }
  if (input.quarterInvoiceCount === 0) {
    items.push({
      id: "vacio",
      title: input.hasAnyInvoices === false ? "Empieza registrando tu primer ingreso o gasto" : "Este trimestre aún no tiene movimientos",
      text: input.hasAnyInvoices === false ? "Con cada factura recalculamos tu beneficio, tu IVA y lo que debes reservar. Puedes añadirlas una a una o importarlas desde una hoja de cálculo." : "Sin tus facturas del trimestre, el 303 y el 130 salen a cero. Añádelas una a una o impórtalas desde una hoja de cálculo.",
      action: { href: "/app/facturas/?nueva=1#nueva-factura", label: "Añadir factura" },
      second: { href: "/app/importar/", label: "Importar archivo" },
    });
  }
  if (input.alertsAvailable && !input.alertsConfigured) {
    items.push({
      id: "avisos",
      title: "Activa los avisos de plazos",
      text: "Te recordaremos cada modelo con la antelación que elijas, en tu resumen y en tu calendario.",
      action: { href: "/app/alertas/", label: "Configurar avisos" },
    });
  }
  return items;
}

export function CloseQuarterBlock({ quarter, year, items }: { quarter: number; year: number; items: readonly PendingItem[] }) {
  return (
    <Card id="pendiente" testId="close-quarter" title="Qué te falta para cerrar el trimestre" description={`${quarter}.º trimestre de ${year}`} surface={items.length ? "default" : "tint"}>
      {items.length === 0 ? (
        <p className="flex items-start gap-3 text-tinta-2">
          <span aria-hidden className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-cuadra text-white">
            <AppIcon name="check" className="size-4" strokeWidth={2.6} />
          </span>
          <span>
            <strong className="text-tinta">Estás al día.</strong> No hay gastos por revisar y el trimestre tiene movimientos. Cuando llegue una factura nueva, regístrala y las cifras se recalculan solas.
          </span>
        </p>
      ) : (
        <ul className="divide-y divide-linea-suave">
          {items.map((it) => (
            <li key={it.id} className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2 font-semibold">
                  {it.title}
                  {it.id === "revisar" && <Pill tone="warn">Pendiente</Pill>}
                </p>
                <p className="mt-0.5 max-w-2xl text-tinta-2">{it.text}</p>
              </div>
              <div className="flex shrink-0 flex-wrap gap-2">
                <AppLink href={it.action.href} className="btn btn-primario">
                  {it.action.label}
                  <AppIcon name="arrowRight" className="size-4" />
                </AppLink>
                {it.second && (
                  <AppLink href={it.second.href} className="btn btn-secundario">
                    {it.second.label}
                  </AppLink>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
