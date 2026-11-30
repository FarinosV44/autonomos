import { AccountWarnings } from "@/components/app/AccountWarnings";
import { InvoiceForm } from "@/components/app/InvoiceForm";
import { createSessionClient } from "@/lib/supabase/server";
import { loadAccount } from "@/server/account";
import { formatEur } from "@/lib/format";

const DEDUCT: Record<string, { label: string; cls: string }> = {
  pending_review: { label: "Por revisar", cls: "bg-aviso-claro text-aviso" },
  deductible: { label: "Deducible", cls: "bg-cuadra-claro text-cuadra-oscuro" },
  partial: { label: "Deducible en parte", cls: "bg-cuadra-claro text-cuadra-oscuro" },
  not_deductible: { label: "No deducible", cls: "bg-linea-suave text-tinta-2" },
  not_applicable: { label: "Ingreso", cls: "bg-linea-suave text-tinta-2" },
};

export default async function Page() {
  const supabase = (await createSessionClient())!;
  const { data } = await supabase.auth.getUser();
  const { invoices, warnings } = await loadAccount(supabase, data.user!.id);
  return (
    <div>
      <h1 className="text-3xl font-[750]">Ingresos y gastos</h1>
      <p className="mt-1 max-w-2xl text-tinta-2">
        Registra tus facturas. La lectura automática de facturas a partir de una foto o un PDF llegará en la próxima fase; de momento, alta manual.
      </p>
      <AccountWarnings warnings={warnings} />
      <div className="mt-6">
        <InvoiceForm />
      </div>
      <section className="mt-10" aria-labelledby="listado">
        <h2 id="listado" className="text-xl font-semibold">Últimos movimientos</h2>
        {invoices.length === 0 ? (
          <p className="mt-3 text-tinta-2">Aún no hay movimientos. Añade tu primera factura con el formulario de arriba.</p>
        ) : (
          <div className="mt-3 overflow-x-auto rounded-lg border border-linea bg-blanco">
            <table className="w-full min-w-[40rem] text-left text-[0.95rem]">
              <thead className="border-b border-linea text-sm text-tinta-2">
                <tr>
                  <th className="p-3 font-medium">Fecha</th>
                  <th className="p-3 font-medium">Contraparte</th>
                  <th className="p-3 font-medium">Concepto</th>
                  <th className="p-3 text-right font-medium">Base</th>
                  <th className="p-3 text-right font-medium">IVA</th>
                  <th className="p-3 font-medium">Estado</th>
                </tr>
              </thead>
              <tbody>
                {invoices.slice(0, 100).map((i) => (
                  <tr key={i.id} className="border-b border-linea-suave last:border-0">
                    <td className="cifra p-3 whitespace-nowrap">{i.issue_date.split("-").reverse().join("/")}</td>
                    <td className="p-3">{i.counterparty_name ?? "—"}</td>
                    <td className="p-3 text-tinta-2">{i.concept ?? i.number ?? "—"}</td>
                    <td className={`cifra p-3 text-right ${i.direction === "issued" ? "text-cuadra" : ""}`}>{i.direction === "issued" ? "" : "−"}{formatEur(i.base_cents / 100)}</td>
                    <td className="cifra p-3 text-right">{formatEur(i.vat_cents / 100)}</td>
                    <td className="p-3"><span className={`rounded px-2 py-0.5 text-sm ${DEDUCT[i.deductibility]?.cls ?? ""}`}>{DEDUCT[i.deductibility]?.label ?? i.deductibility}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
