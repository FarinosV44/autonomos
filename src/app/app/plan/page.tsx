import type { Metadata } from "next";
import { CancelSubscriptionFlow } from "@/components/app/plan/CancelSubscriptionFlow";
import { FreePlanStrip, UsageMeters } from "@/components/app/plan/PlanParts";
import { Alert, Card, PageHeader, Pill } from "@/components/app/ui";
import { AppLink } from "@/components/app/ui/AppLink";
import { PlanPrice } from "@/components/pricing/PlanPrice";
import { createServiceClient } from "@/lib/supabase/server";
import { IVA_PERCENT, PRICING_APPROVED, priceBreakdown, type Plan, type PlanId } from "@/content/pricing";
import { formatDate, formatEur } from "@/lib/format";
import { loadAddonCredits, loadAddonPacks, validityText } from "@/server/billing/addons";
import { loadEntitlements, loadPlans, PLAN_ORDER } from "@/server/billing/entitlements";
import { hadSubscriptionRow, resolveSelfServePrice } from "@/server/billing/founder";
import { ourInterval, SELF_SERVE_PLANS } from "@/server/billing/plans";
import { confirmCheckoutReturn, type ConfirmOutcome } from "@/server/billing/confirm";
import { billingEnabled, stripe } from "@/server/billing/stripe";
import { CANCEL_REASON_LABEL, CANCEL_REASONS, loadNextCharge, loadStripePrice, loadSubscriptionRow, loadUsage } from "@/server/billing/subscription";
import { requireSessionUser } from "@/server/session";
import { buyAddon, cancelScheduledChange, cancelSubscription, changePlan, openPortal, reactivateSubscription, startCheckout } from "../billing-actions";

export const metadata: Metadata = { title: "Plan y suscripción", robots: { index: false, follow: false } };

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const day = (iso: string | null) => (iso ? formatDate(iso.slice(0, 10)) : null);

const ERRORS: Record<string, string> = {
  "1": "No hemos podido abrir el pago. Inténtalo de nuevo en unos minutos.",
  portal: "No hemos podido abrir el portal de Stripe. Inténtalo de nuevo en unos minutos.",
  cancelar: "No hemos podido cancelar la suscripción. Inténtalo de nuevo o escríbenos.",
  reactivar: "No hemos podido reactivar la suscripción. Inténtalo de nuevo o escríbenos.",
  motivo: "Elige un motivo para cancelar.",
  suscrito: "Ya tienes una suscripción activa: para cambiar de plan o de periodo usa «Cambiar a…» en los planes de abajo.",
  precio: "El precio de este plan se está actualizando y no podemos cobrarlo ahora. Inténtalo más tarde o escríbenos.",
  pack: "No hemos podido abrir la compra del paquete. Inténtalo de nuevo en unos minutos.",
  "cambio-unavailable": "No hemos podido hacer el cambio de plan. Comprueba tu plan y tus facturas antes de repetirlo: si no ha cambiado, inténtalo de nuevo en unos minutos o escríbenos.",
  "cambio-sync_failed": "El cambio de plan se ha hecho en Stripe, pero tu cuenta tarda en reflejarlo. No lo repitas: en unos minutos aparecerá; si no, escríbenos.",
  "cambio-price": "El precio de este plan se está actualizando y no podemos cobrarlo ahora. Inténtalo más tarde o escríbenos.",
  "cambio-cancelling": "Tu suscripción está programada para cancelarse: reactívala antes de cambiar de plan.",
  "cambio-not_subscribed": "No tienes una suscripción activa que cambiar.",
};

/** Precios que de verdad se cobran a este usuario (el de fundador si le corresponde), en euros sin IVA. */
interface ShownPrices {
  monthly: { net: number; founder: boolean };
  yearly: { net: number; founder: boolean };
}

function IntervalChoice({ plan, prices }: { plan: Plan; prices: ShownPrices }) {
  const m = priceBreakdown(prices.monthly.net);
  const y = priceBreakdown(prices.yearly.net);
  return (
    <fieldset className="mt-3 grid gap-2">
      <legend className="sr-only">Periodo de pago del plan {plan.name}</legend>
      <label className="flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border border-linea px-3 py-2 hover:border-tinta-3 has-[:checked]:border-cuadra has-[:checked]:bg-cuadra-claro/40">
        <input type="radio" name="interval" value="monthly" defaultChecked className="size-5 accent-[var(--color-cuadra)]" />
        <span className="text-sm">
          Mensual: <strong className="cifra">{formatEur(m.net)}</strong> + IVA ({formatEur(m.total)} en total){prices.monthly.founder ? " · precio de fundador" : ""}
        </span>
      </label>
      <label className="flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border border-linea px-3 py-2 hover:border-tinta-3 has-[:checked]:border-cuadra has-[:checked]:bg-cuadra-claro/40">
        <input type="radio" name="interval" value="yearly" className="size-5 accent-[var(--color-cuadra)]" />
        <span className="text-sm">
          Anual: <strong className="cifra">{formatEur(y.net)}</strong> + IVA ({formatEur(y.total)} en total){prices.yearly.founder ? " · precio de fundador" : ""}
        </span>
      </label>
    </fieldset>
  );
}

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const { supabase, user } = await requireSessionUser("/app/plan/");
  const live = billingEnabled();

  // Al volver del Checkout se confirma el pago leyendo la sesión en Stripe, sin esperar al webhook (confirm.ts; idempotente).
  let confirmed: ConfirmOutcome | null = null;
  const sessionId = first(sp.session_id);
  if (live && first(sp.pago) === "ok" && sessionId) {
    const s = stripe();
    const db = createServiceClient();
    if (s && db) confirmed = await confirmCheckoutReturn({ stripe: s, db }, user.id, sessionId);
  }

  // Los límites se muestran SIEMPRE con el plan real de la cuenta (con el cobro cerrado hoy se aplican a nadie, y se avisa).
  const [plans, ent, row] = await Promise.all([loadPlans(), loadEntitlements(supabase, user.id, true), loadSubscriptionRow(supabase, user.id)]);
  const plan = plans.find((p) => p.id === ent.plan)!;
  const paidRow = row && ent.subscriptionPlan !== "free" ? row : null;
  const stripePrice = await loadStripePrice(paidRow);
  const [meters, nextCharge, credits, packs] = await Promise.all([
    loadUsage(supabase, user.id, ent),
    loadNextCharge(paidRow, stripePrice),
    loadAddonCredits(supabase, user.id),
    live ? loadAddonPacks(createServiceClient(), { onlyActive: true }) : Promise.resolve([]),
  ]);
  // Lo que se muestra es lo que se cobra: el precio de fundador solo si le corresponde a este usuario (founder.ts).
  const shownPrices = new Map<string, ShownPrices>();
  if (live) {
    for (const id of SELF_SERVE_PLANS) {
      try {
        const [m, y] = await Promise.all([resolveSelfServePrice(supabase, user.id, id, "monthly", new Date(), { firstPurchase: !hadSubscriptionRow(row) }), resolveSelfServePrice(supabase, user.id, id, "yearly", new Date(), { firstPurchase: !hadSubscriptionRow(row) })]);
        shownPrices.set(id, { monthly: { net: m.shownCents / 100, founder: m.founder }, yearly: { net: y.shownCents / 100, founder: y.founder } });
      } catch {
        /* sin precio resuelto: se usa el del plan */
      }
    }
  }
  const pricesOf = (pl: Plan): ShownPrices => shownPrices.get(pl.id) ?? { monthly: { net: pl.monthly, founder: false }, yearly: { net: pl.yearly, founder: false } };
  const pending = row?.pending_plan && row.pending_change_at ? { plan: plans.find((x) => x.id === row.pending_plan), interval: row.pending_interval ? ourInterval(row.pending_interval) : null, at: row.pending_change_at } : null;
  // La condición de fundador solo se promete si el Price real de su suscripción en Stripe es el precio fijado.
  const founderHonoured = Boolean(
    ent.founder &&
      stripePrice &&
      ((stripePrice.interval === "month" && ent.founder.lockedMonthly === stripePrice.unitAmount) || (stripePrice.interval === "year" && ent.founder.lockedYearly === stripePrice.unitAmount)),
  );

  const liveSub = Boolean(row?.stripe_subscription_id && (row.status === "active" || row.status === "trialing" || row.status === "past_due"));
  const cancelling = Boolean(row?.cancel_at_period_end && liveSub);
  const periodEnd = day(row?.current_period_end ?? null);
  const lowerPlan = PLAN_ORDER.indexOf(ent.subscriptionPlan) > PLAN_ORDER.indexOf("digital");
  const ops = meters.find((m) => m.id === "operations");
  const wanted = first(sp.plan);
  const error = ERRORS[first(sp.error) ?? ""];
  const pago = first(sp.pago);
  const result = first(sp.r);

  return (
    <div className="space-y-6">
      <PageHeader back={{ href: "/app/ajustes/", label: "Ajustes" }} title="Plan y suscripción" description="Tu plan, lo que llevas usado, el próximo cobro y cómo cambiar o cancelar. Sin permanencia." />

      {error && <Alert tone="error">{error}</Alert>}
      {pago === "ok" && confirmed === "activated" && (
        <Alert tone="success" title="Gracias: tu plan ya está activo" testId="checkout-return-activated">
          Hemos confirmado el pago con Stripe. Ya puedes usar todo lo que incluye tu plan.
        </Alert>
      )}
      {pago === "ok" && confirmed !== "activated" && (
        <Alert tone="success" title="Gracias: estamos confirmando tu pago" testId="checkout-return-ok">
          Tu plan se actualiza en cuanto Stripe nos lo confirma (suele tardar unos segundos). Si no ves el cambio, recarga la página en un minuto.
        </Alert>
      )}
      {pago === "cancelado" && <Alert tone="info" testId="checkout-return-cancel">Has cancelado el pago: no se ha cobrado nada y tu plan sigue igual.</Alert>}
      {first(sp.cambio) === "ok" && <Alert tone="success" testId="plan-change-ok">Cambio de plan hecho. Stripe nos lo confirma en unos segundos; recarga si no lo ves reflejado.</Alert>}
      {first(sp.cambio) === "programado" && <Alert tone="success" testId="plan-change-scheduled">Cambio programado: seguirás con tu plan actual hasta el final del periodo pagado y no se cobra nada ahora.</Alert>}
      {first(sp.cambio) === "retirado" && <Alert tone="success">Cambio programado retirado: sigues con tu plan actual.</Alert>}
      {first(sp.pack) === "ok" && <Alert tone="success" title="Gracias: estamos confirmando tu pago" testId="pack-return-ok">Tus lecturas extra aparecen aquí en cuanto Stripe nos confirma el pago (suele tardar unos segundos).</Alert>}
      {first(sp.pack) === "cancelado" && <Alert tone="info">Has cancelado el pago del paquete: no se ha cobrado nada.</Alert>}
      {result === "cancelada" && <Alert tone="success" title="Suscripción cancelada">Tu plan sigue activo hasta el {periodEnd ?? "final del periodo pagado"}. Puedes reactivarlo antes de esa fecha.</Alert>}
      {result === "cancelada" && first(sp.pend) === "retirado" && (
        <Alert tone="info" title="Cambio de plan programado retirado" testId="pending-dropped">
          Tenías un cambio de plan programado y se ha retirado al cancelar. Si reactivas la suscripción antes de esa fecha, lo volvemos a programar.
        </Alert>
      )}
      {result === "reactivada" && <Alert tone="success" title="Suscripción reactivada">Seguirá renovándose con normalidad.</Alert>}
      {result === "reactivada" && first(sp.pend) === "restored" && <Alert tone="success" testId="pending-restored">Hemos vuelto a programar el cambio de plan que tenías.</Alert>}
      {result === "reactivada" && first(sp.pend) === "lost" && (
        <Alert tone="warn" testId="pending-lost">
          No hemos podido volver a programar el cambio de plan que tenías: sigues con tu plan actual. Puedes programarlo de nuevo desde «Cambiar de plan».
        </Alert>
      )}
      {!live && (
        <Alert tone="info" title="Todavía no aceptamos pagos">
          Tu cuenta gratuita incluye todo lo que hay disponible hoy. Los límites que ves abajo son los de cada plan y se aplicarán cuando abramos la contratación.
        </Alert>
      )}
      {row?.status === "past_due" && <Alert tone="error" title="No hemos podido cobrar tu última cuota">Actualiza tu método de pago desde «Método de pago y facturas» para no perder el plan.</Alert>}

      {pending && pending.plan && (
        <Alert tone="info" title="Cambio de plan programado" testId="plan-pending-change">
          El {day(pending.at)} pasarás a {pending.plan.name}{pending.interval ? ` (${pending.interval === "monthly" ? "mensual" : "anual"})` : ""}. Hasta entonces conservas tu plan actual.
          <form action={cancelScheduledChange} className="mt-2">
            <button className="btn btn-secundario" data-testid="cancel-scheduled-change">Retirar el cambio</button>
          </form>
        </Alert>
      )}

      {ent.plan === "free" && <FreePlanStrip opsUsed={ops?.used ?? null} opsLimit={ops?.limit ?? null} />}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card id="tu-plan" title="Tu plan" testId="plan-card">
          <p className="flex flex-wrap items-center gap-2">
            <strong className="text-2xl font-[750]" data-testid="plan-name">{plan.name}</strong>
            {ent.granted && <Pill tone="info">Cortesía</Pill>}
            {founderHonoured && <Pill tone="ok">Cliente fundador</Pill>}
            {liveSub && row && <Pill tone={cancelling ? "warn" : "ok"}>{cancelling ? "Se cancela" : "Activo"}</Pill>}
          </p>
          <p className="mt-1 text-tinta-2">{plan.tagline}</p>
          {plan.monthly > 0 && !ent.granted && (
            <p className="cifra mt-3" data-testid="plan-price">
              {formatEur(priceBreakdown(plan.monthly).net)} al mes + IVA {IVA_PERCENT} % ({formatEur(priceBreakdown(plan.monthly).vat)}) ={" "}
              <strong>{formatEur(priceBreakdown(plan.monthly).total)}</strong>
            </p>
          )}
          {ent.granted && (
            <p className="mt-3 text-tinta-2" data-testid="plan-courtesy">
              Tienes el plan {plan.name} <strong>por cortesía</strong>{ent.overrideExpiresAt ? <>, hasta el <strong>{day(ent.overrideExpiresAt)}</strong></> : ", sin fecha de fin"}. No es una suscripción de pago: no se te cobra nada por él{ent.overrideExpiresAt ? " y, cuando termine, tu cuenta vuelve a lo que tengas contratado" : ""}.
            </p>
          )}
          {founderHonoured && ent.founder && stripePrice && (
            <p className="mt-2 text-tinta-2" data-testid="founder-price">
              Tu precio de fundador: {formatEur(stripePrice.unitAmount / 100)} {stripePrice.interval === "year" ? "al año" : "al mes"} + IVA, el que tiene tu suscripción en Stripe.
            </p>
          )}
          {liveSub && periodEnd && (
            <p className="mt-3" data-testid="plan-period">
              {cancelling ? <>Tu plan sigue activo hasta el <strong>{periodEnd}</strong> y después vuelve al plan gratuito.</> : <>Se renueva el <strong>{periodEnd}</strong>.</>}
            </p>
          )}
          {cancelling && (
            <form action={reactivateSubscription} className="mt-3">
              <button className="btn btn-primario" data-testid="reactivate">Reactivar suscripción</button>
            </form>
          )}
          {nextCharge && (
            <div className="mt-4 border-t border-linea-suave pt-4" data-testid="plan-next-charge" data-estimated={nextCharge.estimated ? "1" : "0"}>
              <p className="font-semibold">
                Próximo cobro{nextCharge.at ? <span className="font-normal"> · {day(nextCharge.at)}</span> : null}
              </p>
              {nextCharge.estimated && <p className="mt-1 text-sm font-medium text-hacienda-fuerte">Estimado con el precio del plan: Stripe confirma el importe final al cobrar.</p>}
              <dl className="cifra mt-2 grid grid-cols-[1fr_auto] gap-x-4 gap-y-0.5">
                <dt className="text-tinta-2">Base</dt>
                <dd className="text-right">{formatEur(nextCharge.base)}</dd>
                <dt className="text-tinta-2">IVA{nextCharge.taxPercent !== null ? ` (${new Intl.NumberFormat("es-ES").format(nextCharge.taxPercent)} %)` : ""}</dt>
                <dd className="text-right">{formatEur(nextCharge.tax)}</dd>
                <dt className="font-bold">Total</dt>
                <dd className="text-right font-bold" data-testid="plan-next-charge-total">{formatEur(nextCharge.total)}</dd>
              </dl>
            </div>
          )}
          {plan.id === "free" && !ent.granted && <p className="mt-3 text-tinta-2">Sin coste y sin tarjeta. Pasa a un plan de pago cuando quieras, sin permanencia.</p>}
        </Card>

        <Card id="uso" title="Uso" description={PRICING_APPROVED && live ? "Lo que llevas usado de lo que incluye tu plan." : "Lo que llevas usado de lo que incluirá tu plan cuando abramos los pagos."}>
          <UsageMeters meters={meters} enforced={live && PRICING_APPROVED} />
          <p className="mt-4 text-sm text-tinta-3">La lectura de documentos con IA aparecerá aquí cuando esté disponible.</p>
        </Card>
      </div>

      <Card id="planes" title="Planes disponibles" description="Precios sin IVA; el IVA y el total se muestran antes de pagar.">
        <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-4" data-testid="available-plans">
          {plans.map((p) => {
            const current = p.id === ent.plan;
            const selfServe = SELF_SERVE_PLANS.includes(p.id);
            const asked = wanted === p.id;
            return (
              <li key={p.id} data-testid={`available-plan-${p.id}`} className={`flex flex-col rounded-xl border p-4 ${current ? "border-cuadra bg-cuadra-claro/40" : asked ? "border-tinta-3" : "border-linea"}`}>
                <h3 className="text-lg font-[700]">{p.name}</h3>
                <p className="text-sm text-tinta-2">{p.tagline}</p>
                <PlanPrice plan={p} size="md" />
                <p className="mt-2 text-xs text-tinta-3">
                  {new Intl.NumberFormat("es-ES").format(p.limits.assistantMessagesPerMonth)} consultas al asistente al mes · {p.limits.storageMb >= 1024 ? `${p.limits.storageMb / 1024} GB` : `${p.limits.storageMb} MB`} de almacenamiento
                </p>
                <AppLink href="/precios/#comparar" className="mt-2 text-sm font-medium text-cuadra underline underline-offset-4">
                  Ver todo lo que incluye
                </AppLink>
                <div className="mt-auto pt-4">
                  {current ? (
                    <p className="font-semibold text-cuadra-oscuro" data-testid={`current-${p.id}`}>Tu plan actual</p>
                  ) : p.id === "free" ? null : ent.granted && PLAN_ORDER.indexOf(p.id) < PLAN_ORDER.indexOf(ent.plan) ? (
                    // No se ofrece pagar lo que ya incluye su cortesía (los planes por encima sí se pueden contratar).
                    <p className="text-sm text-tinta-2" data-testid={`included-${p.id}`}>Ya lo incluye tu cortesía{ent.overrideExpiresAt ? ` hasta el ${day(ent.overrideExpiresAt)}` : ""}.</p>
                  ) : p.id === "profesional" ? (
                    <div>
                      <span className="etiqueta-estado mb-2 block w-fit">Bajo encargo</span>
                      {/* Página pública con su propio layout: documento nuevo, no navegación de cliente. */}
                      <a href="/con-asesor/#solicitud" className="btn btn-secundario w-full">Solicitar Con asesor</a>
                      <p className="mt-1 text-xs text-tinta-3">Lo presta Praetoria Abogados con hoja de encargo; el pago, por enlace.</p>
                    </div>
                  ) : !live ? (
                    <p className="text-sm text-tinta-2">Disponible cuando abramos los pagos.</p>
                  ) : !selfServe ? null : liveSub ? (
                    cancelling ? (
                      <p className="text-sm text-tinta-2">Reactiva tu suscripción para poder cambiar de plan.</p>
                    ) : (
                      <form action={changePlan}>
                        <input type="hidden" name="plan" value={p.id} />
                        <IntervalChoice plan={p} prices={pricesOf(p)} />
                        <button className="btn btn-secundario mt-3 w-full" data-testid={`change-plan-${p.id}`}>
                          Cambiar a {p.name}
                        </button>
                        <p className="mt-1 text-xs text-tinta-3">Verás el importe con IVA y la fecha antes de confirmar.</p>
                      </form>
                    )
                  ) : (
                    <form action={startCheckout}>
                      <input type="hidden" name="plan" value={p.id} />
                      <IntervalChoice plan={p} prices={pricesOf(p)} />
                      <button className={`btn mt-3 w-full ${p.highlighted ? "btn-primario" : "btn-secundario"}`} data-testid={`checkout-${p.id}`}>
                        Contratar {p.name}
                      </button>
                    </form>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </Card>

      {(packs.length > 0 || credits.remaining > 0) && (
        <Card id="paquetes" title="Paquetes adicionales" description="Compras sueltas que suman cuota a tu plan, sin cambiar de plan ni suscribirte a nada.">
          {credits.remaining > 0 && (
            <p className="cifra mb-3" data-testid="addon-credits">
              Te quedan <strong>{new Intl.NumberFormat("es-ES").format(credits.remaining)}</strong> lecturas de documentos con IA de paquetes{credits.nextExpiry ? <>; las primeras caducan el {day(credits.nextExpiry)}</> : null}.
            </p>
          )}
          <ul className="grid gap-3 md:grid-cols-2" data-testid="addon-packs">
            {packs.map((pk) => {
              const b = priceBreakdown(pk.priceCents / 100);
              return (
                <li key={pk.id} data-testid={`addon-pack-${pk.id}`} className="flex flex-col rounded-xl border border-linea p-4">
                  <h3 className="font-[700]">{pk.label}</h3>
                  <p className="cifra mt-1 text-sm">
                    {formatEur(b.net)} + IVA ({formatEur(b.vat)}) = <strong>{formatEur(b.total)}</strong>
                  </p>
                  <p className="mt-1 text-xs text-tinta-3">Pago único. Se gastan cuando se agota la cuota de tu plan; {validityText(pk.validityDays)}.</p>
                  <form action={buyAddon} className="mt-auto pt-3">
                    <input type="hidden" name="pack" value={pk.id} />
                    <button className="btn btn-secundario w-full" data-testid={`buy-addon-${pk.id}`}>Comprar</button>
                  </form>
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      {row?.stripe_customer_id && (
        <Card id="pagos" title="Método de pago y facturas" description="Cambia la tarjeta, descarga tus facturas y revisa tus datos de facturación en el portal seguro de Stripe.">
          <form action={openPortal}>
            <button className="btn btn-secundario" data-testid="open-portal">Abrir el portal de pagos</button>
          </form>
        </Card>
      )}

      {liveSub && !cancelling && row?.status !== "past_due" && (
        <div className="pt-2">
          <CancelSubscriptionFlow action={cancelSubscription} reasons={CANCEL_REASONS.map((r) => ({ value: r, label: CANCEL_REASON_LABEL[r] }))} periodEnd={periodEnd} hasLowerPlan={lowerPlan} />
        </div>
      )}
    </div>
  );
}
