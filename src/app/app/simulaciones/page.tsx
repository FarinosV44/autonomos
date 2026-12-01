import type { Metadata } from "next";
import { ENGINE_VERSION, explainResult, type CalculationResult } from "@cuadra/tax-engine";
import { ResultDetails } from "@/components/tools/ResultDetails";
import { Alert, AppIcon, EmptyState, LIBROS_TABS, PageHeader, Pill, RouteTabs } from "@/components/app/ui";
import { AppLink } from "@/components/app/ui/AppLink";
import { getTool, toolPath } from "@/content/tools";
import { formatDate, formatValue, getPath } from "@/lib/format";
import { createSessionClient } from "@/lib/supabase/server";
import { featureAccess } from "@/server/billing/features";
import { deleteSimulation } from "./actions";

export const metadata: Metadata = { title: "Simulaciones guardadas", robots: { index: false, follow: false } };

interface Row {
  id: string;
  tool_id: string;
  title: string | null;
  created_at: string;
  result: CalculationResult<Record<string, unknown>>;
}

export default async function Page() {
  const supabase = (await createSessionClient())!;
  const { data: auth } = await supabase.auth.getUser();
  const why = (await featureAccess(supabase, auth.user!.id, "explicaciones")).allowed;
  const { data, error } = await supabase
    .from("simulations")
    .select("id,tool_id,title,created_at,result")
    .eq("owner_id", auth.user!.id)
    .order("created_at", { ascending: false })
    .limit(100)
    .returns<Row[]>();
  const rows = data ?? [];
  return (
    <div className="space-y-6">
      <PageHeader
        title="Libros e informes"
        description="Las simulaciones que guardas desde cualquier calculadora, tal como salieron y con la versión del motor fiscal que las calculó."
        actions={
          <AppLink href="/herramientas/" className="btn btn-secundario">
            <AppIcon name="calculator" className="size-5" />
            Ver calculadoras
          </AppLink>
        }
      />
      <RouteTabs label="Libros e informes" items={LIBROS_TABS} current="simulaciones" />
      {error && <Alert tone="error">No hemos podido cargar tus simulaciones. Inténtalo de nuevo en unos minutos.</Alert>}
      {!error && rows.length === 0 && (
        <div className="rounded-2xl border border-linea bg-blanco">
          <EmptyState icon="calculator" title="Todavía no has guardado ninguna simulación" action={<AppLink href="/herramientas/" className="btn btn-primario">Ir a las calculadoras</AppLink>}>
            Haz una simulación en cualquier calculadora y pulsa «Guardar esta simulación» para encontrarla aquí.
          </EmptyState>
        </div>
      )}
      <ul className="space-y-4">
        {rows.map((r) => {
          const tool = getTool(r.tool_id);
          const primary = tool?.highlights.find((h) => h.primary) ?? tool?.highlights[0];
          const stale = r.result?.engineVersion !== ENGINE_VERSION;
          const name = r.title ?? tool?.title ?? "Simulación";
          return (
            <li key={r.id} className="overflow-hidden rounded-2xl border border-linea bg-blanco shadow-[0_1px_2px_rgba(20,35,31,0.05)]" data-testid="saved-simulation">
              <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 p-5 sm:p-6">
                <div className="min-w-0">
                  <h2 className="romper text-lg font-[700]">{name}</h2>
                  <p className="mt-0.5 flex flex-wrap items-center gap-2 text-sm text-tinta-3">
                    Guardada el {formatDate(r.created_at.slice(0, 10))}
                    {stale && <Pill tone="warn">Motor fiscal {r.result?.engineVersion}, hoy {ENGINE_VERSION}: vuelve a simular</Pill>}
                  </p>
                  {tool && primary && r.result?.result && (
                    <p className="mt-2 text-tinta-2">
                      {primary.label}: <strong className="cifra text-tinta">{formatValue(getPath(r.result.result, primary.path), primary.format)}</strong>
                    </p>
                  )}
                  {tool && (
                    <AppLink href={toolPath(tool.slug)} className="mt-2 inline-flex items-center gap-1 text-sm font-medium text-cuadra underline underline-offset-2">
                      Abrir la calculadora
                      <AppIcon name="arrowRight" className="size-4" />
                    </AppLink>
                  )}
                </div>
                <form action={deleteSimulation}>
                  <input type="hidden" name="id" value={r.id} />
                  <button className="btn btn-secundario min-h-11 px-3 text-sm" aria-label={`Borrar la simulación ${name}`}>Borrar</button>
                </form>
              </div>
              {r.result?.breakdown && (
                <details className="group border-t border-linea-suave">
                  <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-5 py-3 font-semibold sm:px-6 [&::-webkit-details-marker]:hidden">
                    Ver el desglose y las fuentes
                    <AppIcon name="chevronDown" className="size-5 text-tinta-3 transition-transform group-open:rotate-180 motion-reduce:transition-none" />
                  </summary>
                  <ResultDetails grouped result={r.result} explanations={why ? explainResult(r.result) : undefined} />
                </details>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
