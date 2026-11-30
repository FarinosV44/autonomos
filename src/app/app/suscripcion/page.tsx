import Link from "next/link";
import { getPlan, type PlanId } from "@/content/pricing";
import { formatEur } from "@/lib/format";
import { billingEnabled } from "@/server/billing/stripe";
import { SELF_SERVE_PLANS } from "@/server/billing/plans";
import { startCheckout } from "../billing-actions";

export default async function Page({ searchParams }: { searchParams: Promise<{ plan?: string; error?: string }> }) {
  const sp = await searchParams;
  const planId = (SELF_SERVE_PLANS as string[]).includes(sp.plan ?? "") ? (sp.plan as PlanId) : "digital";
  const plan = getPlan(planId);
  if (!billingEnabled()) {
    return (
      <div className="max-w-xl">
        <h1 className="text-3xl font-[750]">Suscripción</h1>
        <p className="mt-4 text-tinta-2">Todavía no aceptamos pagos. Tu cuenta gratuita incluye todo lo disponible hoy.</p>
        <Link href="/app/" className="btn btn-secundario mt-6">Volver al resumen</Link>
      </div>
    );
  }
  return (
    <div className="max-w-xl">
      <h1 className="text-3xl font-[750]">Contratar el plan {plan.name}</h1>
      <p className="mt-2 text-tinta-2">{plan.description}</p>
      {sp.error && <p role="alert" className="mt-4 rounded-md border border-aviso bg-aviso-claro p-3 text-aviso">No hemos podido abrir el pago. Inténtalo de nuevo en unos minutos.</p>}
      <form action={startCheckout} className="mt-6 space-y-4 rounded-lg border border-linea bg-blanco p-5">
        <input type="hidden" name="plan" value={plan.id} />
        <fieldset className="space-y-2">
          <legend className="font-medium">Forma de pago</legend>
          <label className="flex min-h-[44px] items-center gap-3">
            <input type="radio" name="interval" value="monthly" defaultChecked className="size-5" />
            <span>Mensual: <strong className="cifra">{formatEur(plan.monthly)}</strong> + IVA al mes</span>
          </label>
          <label className="flex min-h-[44px] items-center gap-3">
            <input type="radio" name="interval" value="yearly" className="size-5" />
            <span>Anual: <strong className="cifra">{formatEur(plan.yearly)}</strong> + IVA al año</span>
          </label>
        </fieldset>
        <p className="text-sm text-tinta-3">
          Factura PRAETORIA TECNOLÓGICA SL. Sin permanencia: cancelas desde tu cuenta y el plan sigue activo hasta el final del periodo pagado. Consulta las <Link href="/legal/condiciones/" className="underline">condiciones de contratación</Link>.
        </p>
        <button className="btn btn-primario w-full">Continuar al pago seguro</button>
      </form>
    </div>
  );
}
