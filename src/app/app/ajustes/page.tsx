import { ProfileForm } from "@/components/app/ProfileForm";
import { createSessionClient } from "@/lib/supabase/server";
import { loadAccount } from "@/server/account";
import Link from "next/link";
import { getPlan, type PlanId } from "@/content/pricing";
import { formatDate } from "@/lib/format";
import { billingEnabled } from "@/server/billing/stripe";
import { effectivePlan } from "@/server/billing/plans";
import { openPortal } from "../billing-actions";

export default async function Page() {
  const supabase = (await createSessionClient())!;
  const { data } = await supabase.auth.getUser();
  const { profile } = await loadAccount(supabase, data.user!.id);
  const { data: sub } = await supabase
    .from("subscriptions")
    .select("plan,status,current_period_end,cancel_at_period_end,stripe_customer_id")
    .eq("user_id", data.user!.id)
    .maybeSingle<{ plan: PlanId; status: string; current_period_end: string | null; cancel_at_period_end: boolean; stripe_customer_id: string | null }>();
  const plan = getPlan(effectivePlan(sub?.plan ?? "free", sub?.status ?? "active"));
  return (
    <div>
      <h1 className="text-3xl font-[750]">Ajustes</h1>
      <section className="mt-8">
        <h2 className="text-xl font-semibold">Tu situación fiscal</h2>
        <div className="mt-4"><ProfileForm profile={profile ?? {}} submitLabel="Guardar cambios" /></div>
      </section>
      <section className="mt-12 max-w-xl" aria-labelledby="plan-h">
        <h2 id="plan-h" className="text-xl font-semibold">Tu plan</h2>
        <p className="mt-2">
          <strong>{plan.name}</strong>
          {sub?.current_period_end && plan.id !== "free" && (
            <span className="text-tinta-2"> · {sub.cancel_at_period_end ? "se cancela el" : "se renueva el"} {formatDate(sub.current_period_end.slice(0, 10))}</span>
          )}
        </p>
        {sub?.status === "past_due" && <p role="alert" className="mt-2 text-aviso">El último cobro no se ha podido hacer. Actualiza tu método de pago para no perder el plan.</p>}
        <div className="mt-4 flex flex-wrap gap-3">
          {sub?.stripe_customer_id && (
            <form action={openPortal}>
              <button className="btn btn-secundario">Gestionar suscripción y facturas</button>
            </form>
          )}
          {billingEnabled() && plan.id === "free" && <Link href="/precios/" className="btn btn-primario">Ver planes</Link>}
        </div>
      </section>
      <section className="mt-12 max-w-xl" aria-labelledby="seguridad-h">
        <h2 id="seguridad-h" className="text-xl font-semibold">Seguridad</h2>
        <p className="mt-2 text-tinta-2">Protege tu cuenta con un segundo paso al entrar: un código de tu aplicación de autenticación.</p>
        <Link href="/app/ajustes/seguridad/" className="btn btn-secundario mt-4">Verificación en dos pasos</Link>
      </section>
      <section className="mt-12 max-w-xl">
        <h2 className="text-xl font-semibold">Tus datos</h2>
        <p className="mt-2 text-tinta-2">
          Pronto podrás descargar todos tus datos y documentos en un archivo o solicitar el borrado de tu cuenta desde aquí. Mientras tanto, escríbenos y lo gestionamos en un máximo de 30 días.
        </p>
      </section>
    </div>
  );
}
