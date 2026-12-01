import type { Metadata } from "next";
import { deleteRule, updateRule } from "@/app/app/documentos/actions";
import { Alert, Card, EmptyState, PageHeader } from "@/components/app/ui";
import { EXPENSE_CATEGORIES, categoryLabel } from "@/lib/expense-categories";
import { requireSessionUser } from "@/server/session";

export const metadata: Metadata = { title: "Reglas de clasificación", robots: { index: false, follow: false } };

const AVISOS: Record<string, { tone: "success" | "info" | "error"; text: string }> = {
  guardada: { tone: "success", text: "Regla guardada." },
  borrada: { tone: "info", text: "Regla borrada: las próximas facturas de ese proveedor se clasificarán con lo que lea la IA." },
  error: { tone: "error", text: "No se ha podido guardar el cambio. Inténtalo de nuevo." },
};

/** Reglas «clasificar las facturas de este proveedor como …» (RLS por titular): ver, cambiar y borrar. */
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { supabase, user } = await requireSessionUser("/app/ajustes/reglas/");
  const sp = await searchParams;
  const aviso = AVISOS[String(sp.aviso ?? "")];
  const { data } = await supabase
    .from("document_rules")
    .select("id,issuer_tax_id,issuer_name,category,updated_at")
    .eq("owner_id", user.id)
    .order("updated_at", { ascending: false })
    .limit(500)
    .returns<Array<{ id: string; issuer_tax_id: string; issuer_name: string | null; category: string; updated_at: string }>>();
  const rules = data ?? [];
  return (
    <div className="space-y-6">
      <PageHeader
        back={{ href: "/app/ajustes/", label: "Ajustes" }}
        title="Reglas de clasificación"
        description="Cuando escaneas una factura de uno de estos proveedores, usamos tu categoría en lugar de la que proponga la IA. La deducibilidad siempre la revisas tú."
      />
      {aviso && <Alert tone={aviso.tone} testId="aviso-accion">{aviso.text}</Alert>}
      {rules.length === 0 ? (
        <EmptyState icon="filter" title="Aún no tienes reglas">
          Te propondremos una cuando corrijas dos veces la categoría de las facturas de un mismo proveedor.
        </EmptyState>
      ) : (
        <Card title={rules.length === 1 ? "1 regla" : rules.length + " reglas"}>
          <ul className="divide-y divide-linea">
            {rules.map((r) => (
              <li key={r.id} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-end sm:justify-between">
                <div className="min-w-0">
                  <p className="romper font-semibold">{r.issuer_name ?? r.issuer_tax_id}</p>
                  <p className="text-sm text-tinta-2">NIF {r.issuer_tax_id} · ahora: {categoryLabel(r.category)}</p>
                </div>
                <div className="flex flex-wrap items-end gap-2">
                  <form action={updateRule} className="flex flex-wrap items-end gap-2">
                    <input type="hidden" name="id" value={r.id} />
                    <div>
                      <label htmlFor={"cat-" + r.id} className="campo-etiqueta">Categoría</label>
                      <select id={"cat-" + r.id} name="category" defaultValue={r.category} className="campo">
                        {EXPENSE_CATEGORIES.map(([value, label]) => (
                          <option key={value} value={value}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <button className="btn btn-secundario">Guardar</button>
                  </form>
                  <form action={deleteRule}>
                    <input type="hidden" name="id" value={r.id} />
                    <button className="btn btn-secundario" aria-label={"Borrar la regla de " + (r.issuer_name ?? r.issuer_tax_id)}>
                      Borrar
                    </button>
                  </form>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
