import type { Metadata } from "next";
import { Alert, Card, PageHeader } from "@/components/app/ui";
import { AppLink } from "@/components/app/ui/AppLink";
import { getPlan, type PlanId } from "@/content/pricing";
import { formatMoney } from "@/components/app/ui/money";
import { billingEnabled } from "@/server/billing/stripe";
import { SELF_SERVE_PLANS } from "@/server/billing/plans";
import { startCheckout } from "../billing-actions";

export const metadata: Metadata = { title: "Suscripción", robots: { index: false, follow: false } };

export default async function Page({ searchParams }: { searchParams: Promise<{ plan?: string; error?: string }> }) {
  const sp = await searchParams;
  const planId = (SELF_SERVE_PLANS as string[]).includes(sp.plan ?? "") ? (sp.plan as PlanId) : "digital";
  const plan = getPlan(planId);
  if (!billingEnabled()) {
    return (
      <div className="space-y-6">
        <PageHeader back={{ href: "/app/ajustes/", label: "Ajustes" }} title="Suscripción" />
        <Card className="max-w-xl" title="Todavía no aceptamos pagos" description="Tu cuenta gratuita incluye todo lo que hay disponible hoy. Cuando abramos los planes de pago te lo contaremos aquí.">
          <AppLink href="/app/" className="btn btn-secundario">Volver al resumen</AppLink>
        </Card>
      </div>
    );
  }
  return (
    <div className="space-y-6">
      <PageHeader back={{ href: "/app/ajustes/", label: "Ajustes" }} title={`Contratar el plan ${plan.name}`} description={plan.description} />
      {sp.error && <Alert tone="error">No hemos podido abrir el pago. Inténtalo de nuevo en unos minutos.</Alert>}
      <Card className="max-w-xl" title="Elige cómo pagar">
        <form action={startCheckout} className="space-y-4">
          <input type="hidden" name="plan" value={plan.id} />
          <fieldset className="grid gap-2">
            <legend className="sr-only">Forma de pago</legend>
            <label className="flex min-h-14 cursor-pointer items-center gap-3 rounded-xl border border-linea px-4 py-2 hover:border-tinta-3 has-[:checked]:border-cuadra has-[:checked]:bg-cuadra-claro/40">
              <input type="radio" name="interval" value="monthly" defaultChecked className="size-5 accent-[var(--color-cuadra)]" />
              <span>Mensual: <strong className="cifra">{formatMoney(plan.monthly)}</strong> + IVA al mes</span>
            </label>
            <label className="flex min-h-14 cursor-pointer items-center gap-3 rounded-xl border border-linea px-4 py-2 hover:border-tinta-3 has-[:checked]:border-cuadra has-[:checked]:bg-cuadra-claro/40">
              <input type="radio" name="interval" value="yearly" className="size-5 accent-[var(--color-cuadra)]" />
              <span>Anual: <strong className="cifra">{formatMoney(plan.yearly)}</strong> + IVA al año</span>
            </label>
          </fieldset>
          <p className="text-sm text-tinta-3">
            Factura PRAETORIA TECNOLÓGICA SL. Sin permanencia: cancelas desde tu cuenta y el plan sigue activo hasta el final del periodo pagado. Consulta las <AppLink href="/legal/condiciones/" className="underline">condiciones de contratación</AppLink>.
          </p>
          <button className="btn btn-primario w-full">Continuar al pago seguro</button>
        </form>
      </Card>
    </div>
  );
}
