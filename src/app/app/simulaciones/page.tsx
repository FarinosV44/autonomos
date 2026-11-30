import type { Metadata } from "next";
import Link from "next/link";
import { ENGINE_VERSION, explainResult, type CalculationResult } from "@cuadra/tax-engine";
import { ResultDetails } from "@/components/tools/ResultDetails";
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
    <div>
      <h1 className="text-3xl font-[750]">Simulaciones guardadas</h1>
      <p className="mt-1 max-w-2xl text-tinta-2">
        Las simulaciones que guardas desde cualquier calculadora. Se guarda el resultado tal como salió, con la versión del motor fiscal que lo calculó.
      </p>
      {error && <p role="alert" className="mt-4 rounded-md border border-aviso bg-aviso-claro p-3 text-aviso">No se han podido cargar tus simulaciones.</p>}
      {!error && rows.length === 0 && (
        <div className="mt-6 rounded-lg border border-linea bg-blanco p-5">
          <p className="font-semibold">Todavía no has guardado ninguna</p>
          <p className="mt-1 text-tinta-2">Haz una simulación en cualquier calculadora y pulsa «Guardar esta simulación».</p>
          <Link href="/herramientas/" className="btn btn-primario mt-4">Ver calculadoras</Link>
        </div>
      )}
      <ul className="mt-6 space-y-4">
        {rows.map((r) => {
          const tool = getTool(r.tool_id);
          const primary = tool?.highlights.find((h) => h.primary) ?? tool?.highlights[0];
          const stale = r.result?.engineVersion !== ENGINE_VERSION;
          return (
            <li key={r.id} className="rounded-lg border border-linea bg-blanco" data-testid="saved-simulation">
              <div className="flex flex-wrap items-start justify-between gap-3 p-4 sm:px-6">
                <div>
                  <h2 className="font-semibold">{r.title ?? tool?.title ?? "Simulación"}</h2>
                  <p className="text-sm text-tinta-3">
                    Guardada el {formatDate(r.created_at.slice(0, 10))}
                    {stale && ` · motor fiscal ${r.result?.engineVersion}, hoy ${ENGINE_VERSION}: vuelve a simular para ver la cifra actual`}
                  </p>
                  {tool && primary && r.result?.result && (
                    <p className="mt-1">
                      {primary.label}: <strong className="cifra">{formatValue(getPath(r.result.result, primary.path), primary.format)}</strong>
                    </p>
                  )}
                  {tool && <Link href={toolPath(tool.slug)} className="mt-1 inline-block text-sm underline underline-offset-2">Abrir la calculadora</Link>}
                </div>
                <form action={deleteSimulation}>
                  <input type="hidden" name="id" value={r.id} />
                  <button className="btn btn-secundario min-h-[40px] px-3 py-1 text-sm" aria-label={`Borrar la simulación ${r.title ?? tool?.title ?? ""}`}>Borrar</button>
                </form>
              </div>
              {r.result?.breakdown && (
                <details className="border-t border-linea-suave">
                  <summary className="cursor-pointer p-4 font-semibold sm:px-6">Ver el desglose y las fuentes</summary>
                  <ResultDetails result={r.result} explanations={why ? explainResult(r.result) : undefined} />
                </details>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
