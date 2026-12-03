import type { Metadata } from "next";
import { ProfileForm } from "@/components/app/ProfileForm";
import { Alert, AppIcon, Card, PageHeader, Pill } from "@/components/app/ui";
import { AppLink } from "@/components/app/ui/AppLink";
import { createSessionClient } from "@/lib/supabase/server";
import { loadAccount } from "@/server/account";
import { getPlan, type PlanId } from "@/content/pricing";
import { formatDate } from "@/lib/format";
import { billingEnabled } from "@/server/billing/stripe";
import { loadEntitlements } from "@/server/billing/entitlements";
import { openPortal } from "../billing-actions";
import { DataExport, DeleteAccountForm } from "@/components/app/DataRights";
import { createServiceClient } from "@/lib/supabase/server";
import { reauthMethod } from "@/server/privacy/reauth";
import { sessionMfaState } from "@/lib/supabase/mfa-session";

export const metadata: Metadata = { title: "Ajustes", robots: { index: false, follow: false } };

const JUMPS = [
  ["situacion", "Situación fiscal"],
  ["plan", "Plan"],
  ["seguridad", "Seguridad"],
  ["conexiones", "Conexiones"],
  ["datos", "Tus datos"],
] as const;

export default async function Page() {
  const supabase = (await createSessionClient())!;
  const { data } = await supabase.auth.getUser();
  const amr = (await sessionMfaState(supabase))?.amr; // marca de tiempo de la autenticación de ESTA sesión (JWT verificado)
  const { profile } = await loadAccount(supabase, data.user!.id);
  const { data: sub } = await supabase
    .from("subscriptions")
    .select("plan,status,current_period_end,cancel_at_period_end,stripe_customer_id")
    .eq("user_id", data.user!.id)
    .maybeSingle<{ plan: PlanId; status: string; current_period_end: string | null; cancel_at_period_end: boolean; stripe_customer_id: string | null }>();
  const plan = getPlan((await loadEntitlements(supabase, data.user!.id, true)).plan);
  // ¿Hay un borrado de cuenta interrumpido? (tabla solo legible con service_role)
  const erasure = await createServiceClient()
    ?.from("account_erasures")
    .select("id,last_error")
    .eq("user_id", data.user!.id)
    .eq("status", "pending")
    .maybeSingle();
  return (
    <div className="space-y-6">
      <PageHeader title="Ajustes" description="Tu situación fiscal, tu plan y la seguridad de tu cuenta. Cambiar tus datos recalcula tus impuestos al momento." />
      <nav aria-label="En esta página">
        <ul className="flex flex-wrap gap-2">
          {JUMPS.map(([id, label]) => (
            <li key={id}>
              <a href={`#${id}`} className="inline-flex min-h-10 items-center rounded-full border border-linea bg-blanco px-4 text-sm font-semibold text-tinta-2 hover:border-tinta-3 hover:text-tinta">{label}</a>
            </li>
          ))}
        </ul>
      </nav>

      <Card
        id="situacion"
        title="Tu situación fiscal"
        description="Con estos datos calculamos tu IVA, tu IRPF y tu calendario de plazos."
        actions={<AppLink href="/app/ano-fiscal/" className="btn btn-secundario">Ver tu año fiscal</AppLink>}
      >
        <ProfileForm profile={profile ?? {}} submitLabel="Guardar cambios" />
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <section id="plan" aria-labelledby="plan-h" className="scroll-mt-24 rounded-2xl border border-linea bg-blanco p-5 shadow-[0_1px_2px_rgba(20,35,31,0.05)] sm:p-6">
          <h2 id="plan-h" className="text-xl font-[700]">Tu plan</h2>
          <p className="mt-3 flex flex-wrap items-center gap-2">
            <strong className="text-lg">{plan.name}</strong>
            {sub?.current_period_end && plan.id !== "free" && (
              <Pill tone={sub.cancel_at_period_end ? "warn" : "ok"}>{sub.cancel_at_period_end ? "Se cancela" : "Se renueva"} el {formatDate(sub.current_period_end.slice(0, 10))}</Pill>
            )}
          </p>
          {sub?.status === "past_due" && <Alert tone="error" className="mt-3">El último cobro no se ha podido hacer. Actualiza tu método de pago para no perder el plan.</Alert>}
          <div className="mt-4 flex flex-wrap gap-3">
            <AppLink href="/app/plan/" className="btn btn-primario" data-testid="ajustes-plan-link">Plan y suscripción</AppLink>
            {sub?.stripe_customer_id && (
              <form action={openPortal}>
                <button className="btn btn-secundario">Facturas y método de pago</button>
              </form>
            )}
          </div>
          {!sub?.stripe_customer_id && <p className="mt-3 text-tinta-2">{billingEnabled() ? "Compara los planes, mira lo que llevas usado y cambia cuando quieras." : "Tu cuenta incluye todo lo que hay disponible hoy, sin coste."}</p>}
        </section>

        <section id="seguridad" aria-labelledby="seguridad-h" className="scroll-mt-24 rounded-2xl border border-linea bg-blanco p-5 shadow-[0_1px_2px_rgba(20,35,31,0.05)] sm:p-6">
          <h2 id="seguridad-h" className="text-xl font-[700]">Seguridad</h2>
          <p className="mt-3 text-tinta-2">Protege tu cuenta con un segundo paso al entrar: un código de tu aplicación de autenticación.</p>
          <AppLink href="/app/ajustes/seguridad/" className="btn btn-secundario mt-4">
            <AppIcon name="shield" className="size-4" />
            Verificación en dos pasos
          </AppLink>
        </section>
      </div>

      <Card id="conexiones" title="Conexiones con asistentes de IA" description="Conecta Claude, ChatGPT o Cursor a nuestras calculadoras públicas y consulta las aplicaciones con acceso a tu cuenta.">
        <AppLink href="/app/integraciones/" className="btn btn-secundario">
          <AppIcon name="plug" className="size-4" />
          Ver conexiones
        </AppLink>
      </Card>

      <Card id="documentos" title="Documentos escaneados" description="Reglas para clasificar las facturas de un proveedor siempre igual cuando las escaneas.">
        <AppLink href="/app/ajustes/reglas/" className="btn btn-secundario">
          <AppIcon name="filter" className="size-4" />
          Reglas de clasificación
        </AppLink>
      </Card>

      <Card id="verifactu" title="VERI*FACTU" description="Tu certificado electrónico para enviar los registros de tus facturas a la Agencia Tributaria.">
        <AppLink href="/app/ajustes/verifactu/" className="btn btn-secundario" data-testid="ajustes-verifactu-link">
          <AppIcon name="shield" className="size-4" />
          Certificado electrónico
        </AppLink>
      </Card>

      <Card id="datos" title="Tus datos" description="Son tuyos: descarga una copia completa o borra tu cuenta cuando quieras.">
        <div className="space-y-8">
          <section aria-labelledby="descargar-h">
            <h3 id="descargar-h" className="mb-2 text-base font-[700]">Descargar mis datos</h3>
            <DataExport />
          </section>
          <section aria-labelledby="borrar-h" className="border-t border-linea-suave pt-6">
            <h3 id="borrar-h" className="mb-2 text-base font-[700]">Borrar mi cuenta</h3>
            <DeleteAccountForm method={reauthMethod(data.user!, amr)} pendingErasure={erasure?.data ? { blockedByCases: erasure.data.last_error === "open_cases" } : null} />
          </section>
        </div>
      </Card>
    </div>
  );
}
