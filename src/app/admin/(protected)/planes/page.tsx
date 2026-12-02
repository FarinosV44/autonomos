import { Badge, Cell, DataTable, Empty, FilterField, inputClass, Kpi, KpiGrid, Notice, PageHeader, Row, Section } from "@/components/admin/ui";
import { SiteLink } from "@/components/layout/SiteLink";
import { LIMIT_KEYS, PLANS, PRICING_APPROVED, priceBreakdown, type LimitKey, type Plan } from "@/content/pricing";
import { formatEur } from "@/lib/format";
import { logAdmin } from "@/server/admin/audit";
import { getOverview } from "@/server/admin/data";
import { fmtDate } from "@/server/admin/format";
import { adminMetadata, requireAdmin } from "@/server/admin/guard";
import { getEnforcement, listAddonPackRows, listAddonPurchases, listOverrides, listPlanConfig, type AddonPackView, type OverrideView, type PlanConfigView } from "@/server/admin/plans";
import { LIMIT_LABEL, NOT_APPLIED_LIMITS } from "@/server/admin/plans-form";
import { estimateMrr } from "@/server/admin/query";
import { validityText } from "@/server/billing/addons";
import { applyPlanConfig } from "@/server/billing/entitlements";
import { billingEnabled } from "@/server/billing/stripe";
import { deleteOverrideAction, enforcementAction, resetPlanAction, saveFounderAction, saveOverrideAction, savePackAction, savePlanAction } from "./actions";

export const dynamic = "force-dynamic";
export const generateMetadata = adminMetadata("Planes y precios");

const MESSAGES: Record<string, { tone: "info" | "warn" | "fail"; text: string }> = {
  "limites-on": { tone: "info", text: "Límites activados en la base de datos." },
  "limites-off": { tone: "info", text: "Límites apagados: nada se limita." },
  guardado: { tone: "info", text: "Plan guardado. Los precios mostrados y los límites ya se aplican." },
  restablecido: { tone: "info", text: "Plan restablecido a los valores del código." },
  excepcion: { tone: "info", text: "Excepción guardada." },
  fundador: { tone: "info", text: "Oferta de fundador guardada. Para cobrarla, su Price de Stripe tiene que existir con el mismo importe (scripts/stripe-setup.mjs)." },
  paquete: { tone: "info", text: "Paquete guardado. Para venderlo, su Price addon_<id> de Stripe tiene que tener el mismo importe." },
  "paquete-invalido": { tone: "fail", text: "El paquete no es válido: revisa identificador, cantidad, precio y validez." },
  "excepcion-borrada": { tone: "info", text: "Excepción eliminada." },
  precio: { tone: "fail", text: "El precio no es válido: escribe un importe en euros, p. ej. 9,90." },
  limite: { tone: "fail", text: "Algún límite no es válido: usa números enteros (o «sin» donde se admite)." },
  correo: { tone: "fail", text: "Escribe el correo de una cuenta existente." },
  fecha: { tone: "fail", text: "La fecha de caducidad no es válida." },
  usuario: { tone: "fail", text: "No hay ninguna cuenta con ese correo." },
  error: { tone: "fail", text: "No se ha podido guardar. Inténtalo de nuevo; si persiste, mira el estado del sistema." },
};

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const cents = (c: number | null) => (c === null ? "" : (c / 100).toFixed(2).replace(".", ","));
const limitInput = (v: number | null | undefined) => (v === undefined ? "" : v === null ? "sin" : String(v));
const dateInput = (iso: string | null | undefined) => (iso ? iso.slice(0, 10) : "");

function LimitFields({ prefix, limits, defaults }: { prefix: string; limits: Partial<Record<LimitKey, number | null>>; defaults?: Plan["limits"] }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {LIMIT_KEYS.map((k) => (
        <FilterField key={k} id={`${prefix}-${k}`} label={LIMIT_LABEL[k] + (NOT_APPLIED_LIMITS.includes(k) ? " (no aplicado aún)" : "")}>
          <input
            id={`${prefix}-${k}`}
            name={`limit_${k}`}
            defaultValue={limitInput(limits[k])}
            placeholder={defaults ? (defaults[k] === null ? "sin límite" : String(defaults[k])) : "el del plan"}
            inputMode="numeric"
            autoComplete="off"
            className={inputClass}
          />
        </FilterField>
      ))}
    </div>
  );
}

function McpField({ prefix, value }: { prefix: string; value: boolean | undefined }) {
  return (
    <FilterField id={`${prefix}-mcp`} label="MCP privado (tu cuenta desde tu IA)">
      <select id={`${prefix}-mcp`} name="mcpPrivate" defaultValue={value === undefined ? "" : value ? "on" : "off"} className={inputClass}>
        <option value="">El del plan</option>
        <option value="on">Incluido</option>
        <option value="off">No incluido</option>
      </select>
    </FilterField>
  );
}

function PlanCard({ plan, config }: { plan: Plan; config: PlanConfigView | undefined }) {
  const id = `plan-${plan.id}`;
  const shownMonthly = config?.monthly_cents != null ? config.monthly_cents / 100 : plan.monthly;
  const shownYearly = config?.yearly_cents != null ? config.yearly_cents / 100 : plan.yearly;
  const changedPrice = config?.monthly_cents != null || config?.yearly_cents != null;
  const b = priceBreakdown(shownMonthly);
  return (
    <section id={id} aria-labelledby={`${id}-h`} className="scroll-mt-6 rounded-lg border border-linea bg-blanco p-4 shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id={`${id}-h`} className="text-base font-bold">
          {plan.name} <span className="text-sm font-normal text-tinta-3">· {plan.tagline}</span>
        </h3>
        {config ? <Badge tone="warn">Valores propios (código: {formatEur(plan.monthly)} / {formatEur(plan.yearly)})</Badge> : <Badge tone="muted">Valores del código</Badge>}
      </div>
      <p className="mt-1 text-sm text-tinta-2">
        Se muestra {plan.fromPrice ? "desde " : ""}
        <strong>{formatEur(shownMonthly)}</strong> al mes ({formatEur(shownYearly)} al año) sin IVA; con IVA {formatEur(b.total)} al mes.
        {plan.stripeLookupKey ? ` Claves de Stripe: ${plan.stripeLookupKey.monthly}, ${plan.stripeLookupKey.yearly}.` : " Sin cobro en Stripe."}
      </p>
      {changedPrice && plan.stripeLookupKey && (
        <p className="mt-2 rounded-md border border-hacienda/40 bg-hacienda-claro p-2 text-sm text-hacienda-fuerte">
          El precio mostrado difiere del código. Stripe seguirá cobrando lo que diga su Price: actualiza <code>scripts/stripe-setup.mjs</code> y ejecútalo para crear el Price nuevo antes de abrir el cobro.
        </p>
      )}
      <form action={savePlanAction} className="mt-3 space-y-3">
        <input type="hidden" name="plan" value={plan.id} />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <FilterField id={`${id}-monthly`} label="Precio mensual mostrado (€, sin IVA)">
            <input id={`${id}-monthly`} name="monthly" defaultValue={cents(config?.monthly_cents ?? null)} placeholder={cents(Math.round(plan.monthly * 100))} inputMode="decimal" autoComplete="off" className={inputClass} />
          </FilterField>
          <FilterField id={`${id}-yearly`} label="Precio anual mostrado (€, sin IVA)">
            <input id={`${id}-yearly`} name="yearly" defaultValue={cents(config?.yearly_cents ?? null)} placeholder={cents(Math.round(plan.yearly * 100))} inputMode="decimal" autoComplete="off" className={inputClass} />
          </FilterField>
          <McpField prefix={id} value={config?.limits.mcpPrivate} />
        </div>
        <LimitFields prefix={id} limits={config?.limits ?? {}} defaults={plan.limits} />
        <p className="text-xs text-tinta-3">Deja un campo vacío para usar el valor del código (se ve como sugerencia en gris). Los límites se aplican en el servidor solo con el cobro abierto.</p>
        <div className="flex flex-wrap gap-2">
          <button type="submit" className="btn btn-primario min-h-10 px-4 py-1.5 text-sm">
            Guardar {plan.name}
          </button>
        </div>
      </form>
      {config && (
        <form action={resetPlanAction} className="mt-2">
          <input type="hidden" name="plan" value={plan.id} />
          <button type="submit" className="btn btn-secundario min-h-10 px-4 py-1.5 text-sm">
            Volver a los valores del código
          </button>
        </form>
      )}
    </section>
  );
}

function FounderCard({ plan, config, founders }: { plan: Plan; config: PlanConfigView | undefined; founders: number }) {
  const id = `founder-${plan.id}`;
  const m = config?.founder_monthly_cents ?? null;
  const y = config?.founder_yearly_cents ?? null;
  const open = config?.founder_until ? new Date(config.founder_until).getTime() > Date.now() : false;
  return (
    <section id={id} aria-labelledby={`${id}-h`} className="rounded-lg border border-linea bg-blanco p-4 shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id={`${id}-h`} className="text-base font-bold">
          {plan.name}
        </h3>
        {m === null && y === null ? (
          <Badge tone="muted">Sin oferta</Badge>
        ) : open ? (
          <Badge tone="ok">Oferta abierta hasta {fmtDate(config?.founder_until ?? null)}</Badge>
        ) : (
          <Badge tone="warn">Cerrada para nuevos: solo la conservan los fundadores</Badge>
        )}
      </div>
      <p className="mt-1 text-sm text-tinta-2">
        Precio normal: {formatEur(plan.monthly)} al mes / {formatEur(plan.yearly)} al año sin IVA. Claves de Stripe del precio de fundador: <code>{plan.stripeLookupKey?.monthly}_founder</code>, <code>{plan.stripeLookupKey?.yearly}_founder</code>.
      </p>
      <form action={saveFounderAction} className="mt-3 space-y-3">
        <input type="hidden" name="plan" value={plan.id} />
        <div className="grid gap-3 sm:grid-cols-3">
          <FilterField id={`${id}-m`} label="Fundador mensual (€, sin IVA)">
            <input id={`${id}-m`} name="founder_monthly" defaultValue={cents(m)} inputMode="decimal" autoComplete="off" className={inputClass} />
          </FilterField>
          <FilterField id={`${id}-y`} label="Fundador anual (€, sin IVA)">
            <input id={`${id}-y`} name="founder_yearly" defaultValue={cents(y)} inputMode="decimal" autoComplete="off" className={inputClass} />
          </FilterField>
          <FilterField id={`${id}-until`} label="Oferta abierta hasta (inclusive)">
            <input id={`${id}-until`} name="founder_until" type="date" defaultValue={dateInput(config?.founder_until)} className={inputClass} />
          </FilterField>
        </div>
        <p className="text-xs text-tinta-3">{founders} cuentas marcadas como fundador. Deja los precios vacíos para no ofrecer precio de fundador en ese periodo.</p>
        <button type="submit" className="btn btn-primario min-h-10 px-4 py-1.5 text-sm">
          Guardar oferta de {plan.name}
        </button>
      </form>
    </section>
  );
}

function PackCard({ pack }: { pack: AddonPackView | null }) {
  const id = `pack-${pack?.id ?? "nuevo"}`;
  return (
    <section id={id} aria-label={pack ? `Paquete ${pack.label}` : "Paquete nuevo"} className="rounded-lg border border-linea bg-blanco p-4 shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-bold">{pack ? pack.label : "Paquete nuevo"}</h3>
        {pack && (pack.active ? <Badge tone="ok">A la venta</Badge> : <Badge tone="muted">Inactivo</Badge>)}
      </div>
      {pack && (
        <p className="mt-1 text-sm text-tinta-2">
          {pack.quantity} lecturas de documentos con IA por {formatEur(pack.price_cents / 100)} + IVA (con IVA {formatEur(priceBreakdown(pack.price_cents / 100).total)}); {validityText(pack.validity_days)}. Clave de Stripe: <code>addon_{pack.id}</code>.
        </p>
      )}
      <form action={savePackAction} className="mt-3 space-y-3">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <FilterField id={`${id}-id`} label="Identificador">
            <input id={`${id}-id`} name="pack_id" defaultValue={pack?.id ?? ""} readOnly={Boolean(pack)} required autoComplete="off" className={inputClass} />
          </FilterField>
          <FilterField id={`${id}-label`} label="Texto que ve el cliente">
            <input id={`${id}-label`} name="label" defaultValue={pack?.label ?? ""} required maxLength={80} autoComplete="off" className={inputClass} />
          </FilterField>
          <FilterField id={`${id}-qty`} label="Lecturas que suma">
            <input id={`${id}-qty`} name="quantity" defaultValue={pack?.quantity ?? ""} required inputMode="numeric" autoComplete="off" className={inputClass} />
          </FilterField>
          <FilterField id={`${id}-price`} label="Precio (€, sin IVA)">
            <input id={`${id}-price`} name="price" defaultValue={pack ? cents(pack.price_cents) : ""} required inputMode="decimal" autoComplete="off" className={inputClass} />
          </FilterField>
          <FilterField id={`${id}-days`} label="Caduca a los (días; vacío = no caduca)">
            <input id={`${id}-days`} name="validity_days" defaultValue={pack?.validity_days ?? ""} inputMode="numeric" autoComplete="off" className={inputClass} />
          </FilterField>
        </div>
        <label className="flex min-h-10 items-center gap-2 text-sm">
          <input type="checkbox" name="active" defaultChecked={pack?.active ?? false} className="size-5" />
          A la venta (los clientes lo ven en «Plan y suscripción» con el cobro abierto)
        </label>
        <button type="submit" className="btn btn-primario min-h-10 px-4 py-1.5 text-sm">
          {pack ? "Guardar paquete" : "Crear paquete"}
        </button>
      </form>
    </section>
  );
}

export default async function AdminPlans({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const admin = await requireAdmin();
  const sp = await searchParams;
  await logAdmin(admin, "plans.view", "/admin/planes/");
  const [config, overrides, overview, enforced, packs, purchases] = await Promise.all([listPlanConfig(admin), listOverrides(admin), getOverview(admin), getEnforcement(admin), listAddonPackRows(admin), listAddonPurchases(admin)]);
  const effective = applyPlanConfig(config);
  const configById = new Map(config.map((c) => [c.plan_id, c]));
  const mrr = estimateMrr(overview.subscriptions_by_status, effective);
  const message = MESSAGES[first(sp.r) ?? ""];
  const editing = overrides.find((o) => o.email && o.email === (first(sp.usuario) ?? "").toLowerCase());
  const prefill: Partial<Omit<OverrideView, "email">> & { email: string } = editing ? { ...editing, email: editing.email ?? "" } : { email: (first(sp.usuario) ?? "").slice(0, 320) };
  const live = billingEnabled();

  return (
    <>
      <PageHeader title="Planes y precios" lead="Precios mostrados, límites por plan, excepciones por usuario y clientes fundadores. Se aplican sin desplegar." />

      {message && (
        <div className="mb-6">
          <Notice tone={message.tone} title={message.text} />
        </div>
      )}

      <div className="mb-6 grid gap-3 lg:grid-cols-2">
        <Notice tone={live ? "info" : "warn"} title={live ? "Cobro activado (BILLING_ENABLED=true)" : "Cobro desactivado: nadie paga todavía"}>
          {live ? "Los límites de cada plan se aplican en el servidor." : "Con el cobro cerrado todo el área privada está abierta para todos y los límites NO se aplican; los editas ya, para que estén listos."}
          {PRICING_APPROVED ? "" : " Los precios siguen pendientes de validación económica."}
        </Notice>
        <Notice tone="info" title="Qué cambia y qué no">
          Aquí cambias lo que se <strong>muestra</strong> (web, matriz, «Plan y suscripción») y los <strong>límites</strong> que cumple el servidor. Stripe cobra lo que dice su Price: para cambiar un cobro se actualiza <code>scripts/stripe-setup.mjs</code>. Nada de esto cobra importes a medida.
        </Notice>
      </div>

      <KpiGrid>
        <Kpi label="Suscripciones activas" value={mrr.byPlan.reduce((a, p) => a + p.n, 0)} />
        {mrr.byPlan.map((p) => (
          <Kpi key={p.plan} label={`Plan ${effective.find((e) => e.id === p.plan)?.name ?? p.plan}`} value={p.n} sub={formatEur(p.mrr) + " al mes"} />
        ))}
        <Kpi label="MRR estimado" value={formatEur(mrr.mrr)} sub="Activas × precio mostrado, sin IVA" />
        <Kpi label="Excepciones" value={overrides.length} sub={`${overrides.filter((o) => o.founder).length} fundadores`} />
      </KpiGrid>
      <p className="mt-2 text-sm">
        <SiteLink href="/admin/suscripciones/" className="font-medium text-cuadra-oscuro underline-offset-4 hover:underline">
          Ver el listado de suscripciones y cobros
        </SiteLink>
      </p>

      <Section title="Aplicación de los límites en la base de datos" hint="Operaciones manuales, simulaciones guardadas y almacenamiento se hacen cumplir con disparadores de la base de datos, también ante llamadas directas a la API.">
        <div className="rounded-lg border border-linea bg-blanco p-4">
          <p className="text-sm">
            Estado: {enforced ? <Badge tone="ok">Activado: los límites se aplican</Badge> : <Badge tone="muted">Apagado: nada se limita</Badge>}
          </p>
          <p className="mt-2 text-sm text-tinta-2">
            Se activa al abrir el cobro, junto con <code>BILLING_ENABLED=true</code> en el entorno. Con los dos apagados todo el área privada está abierta. «Documentos leídos con IA» y «Llamadas MCP por día» no los aplica ningún código todavía.
          </p>
          <form action={enforcementAction} className="mt-3">
            <input type="hidden" name="enabled" value={enforced ? "off" : "on"} />
            <button type="submit" className="btn btn-secundario min-h-10 px-4 py-1.5 text-sm">
              {enforced ? "Apagar la aplicación de límites" : "Activar la aplicación de límites"}
            </button>
          </form>
        </div>
      </Section>

      <Section title="Planes" hint="Un formulario por plan. El servicio «Con asesor» se contrata tras hablar con nosotros: su precio es de referencia y los niveles internos no se cobran en línea.">
        <div className="space-y-4">
          {PLANS.map((p) => (
            <PlanCard key={p.id} plan={p} config={configById.get(p.id)} />
          ))}
        </div>
        <div className="mt-4 rounded-lg border border-linea bg-blanco p-4">
          <h3 className="text-sm font-bold">Niveles internos de «Con asesor» (solo informativos)</h3>
          <ul className="mt-2 space-y-1 text-sm text-tinta-2">
            {PLANS.find((p) => p.tiers)!.tiers!.map((t) => (
              <li key={t.id}>
                <strong>{t.name}</strong>, desde {formatEur(t.monthly)} al mes sin IVA ({formatEur(priceBreakdown(t.monthly).total)} con IVA). {t.summary}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-tinta-3">Se editan en <code>src/content/pricing.ts</code>: ningún nivel se cobra en línea ni se puede contratar desde la web.</p>
        </div>
      </Section>

      <Section title="Clientes fundadores" hint="Precio de lanzamiento por plan, con fecha límite para nuevas contrataciones. Quien lo contrata queda marcado como fundador y conserva su precio mientras mantenga la suscripción.">
        <div id="fundadores" className="scroll-mt-6 space-y-4">
          {PLANS.filter((p) => p.id === "digital" || p.id === "pro").map((p) => (
            <FounderCard key={p.id} plan={p} config={configById.get(p.id)} founders={overrides.filter((o) => o.founder).length} />
          ))}
          <p className="text-xs text-tinta-3">
            El Price de fundador de Stripe tiene que existir con el mismo importe (scripts/stripe-setup.mjs, FOUNDER_PRICES); si no coincide, el checkout se niega en vez de cobrar otra cosa. Un Price de Stripe no cambia nunca: los fundadores actuales conservan el suyo aunque aquí cambies el de los nuevos.
          </p>
        </div>
      </Section>

      <Section title="Paquetes adicionales" hint="Compras sueltas de lecturas con IA que suman cuota y caducan según la regla de cada paquete. Se gastan cuando se agota la cuota del plan, primero los que antes caducan.">
        <div id="paquetes" className="scroll-mt-6 space-y-4">
          {packs.map((pk) => (
            <PackCard key={pk.id} pack={pk} />
          ))}
          <PackCard pack={null} />
          <h3 className="pt-2 text-base font-bold">Compras recientes</h3>
          {purchases.length === 0 ? (
            <Empty>Todavía no hay compras de paquetes.</Empty>
          ) : (
            <DataTable caption="Compras de paquetes" minWidth="44rem" head={[{ label: "Cuenta" }, { label: "Paquete" }, { label: "Quedan" }, { label: "Comprado" }, { label: "Caduca" }, { label: "Estado" }]}>
              {purchases.map((u) => (
                <Row key={u.id}>
                  <Cell>
                    <SiteLink href={`/admin/usuarios/${u.user_id}/`} className="font-medium text-cuadra-oscuro underline-offset-4 hover:underline [overflow-wrap:anywhere]">
                      {u.email ?? "sin correo"}
                    </SiteLink>
                  </Cell>
                  <Cell>{u.pack_id}</Cell>
                  <Cell>
                    {u.remaining} de {u.quantity}
                  </Cell>
                  <Cell nowrap>{fmtDate(u.purchased_at)}</Cell>
                  <Cell nowrap>{u.expires_at ? fmtDate(u.expires_at) : "No caduca"}</Cell>
                  <Cell>
                    {u.status === "refunded" ? (
                      <Badge tone="warn">Reembolsado</Badge>
                    ) : u.expires_at && new Date(u.expires_at).getTime() <= Date.now() ? (
                      <Badge tone="muted">Caducado</Badge>
                    ) : u.remaining === 0 ? (
                      <Badge tone="muted">Gastado</Badge>
                    ) : (
                      <Badge tone="ok">Vigente</Badge>
                    )}
                  </Cell>
                </Row>
              ))}
            </DataTable>
          )}
        </div>
      </Section>

      <Section title="Excepciones por usuario y fundadores" hint="Conceder un plan o límites propios a una cuenta, o marcarla como fundador con su precio fijado. No crea suscripción ni cobra nada.">
        <section id="excepciones" aria-label="Excepción de un usuario" className="scroll-mt-6 rounded-lg border border-linea bg-blanco p-4 shadow-card">
          <form action={saveOverrideAction} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <FilterField id="ov-email" label="Correo de la cuenta">
                <input id="ov-email" name="email" type="email" required defaultValue={prefill.email} autoComplete="off" className={inputClass} />
              </FilterField>
              <FilterField id="ov-plan" label="Plan concedido (sin suscripción)">
                <select id="ov-plan" name="plan_override" defaultValue={prefill.plan_override ?? ""} className={inputClass}>
                  <option value="">Ninguno: el de su suscripción</option>
                  {effective.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </FilterField>
              <FilterField id="ov-expires" label="Caduca el (opcional)">
                <input id="ov-expires" name="expires" type="date" defaultValue={dateInput(prefill.expires_at)} className={inputClass} />
              </FilterField>
            </div>
            <LimitFields prefix="ov" limits={prefill.limits ?? {}} />
            <McpField prefix="ov" value={prefill.limits?.mcpPrivate} />
            <fieldset className="rounded-md border border-linea-suave p-3">
              <legend className="px-1 text-sm font-semibold">Cliente fundador</legend>
              <label className="flex min-h-10 items-center gap-2 text-sm">
                <input type="checkbox" name="founder" defaultChecked={prefill.founder ?? false} className="size-5" />
                Marcar como fundador (se le muestra su precio fijado en «Plan y suscripción»)
              </label>
              <div className="mt-2 grid gap-3 sm:grid-cols-2">
                <FilterField id="ov-locked-m" label="Precio mensual fijado (€, sin IVA)">
                  <input id="ov-locked-m" name="locked_monthly" defaultValue={cents(prefill.locked_monthly_cents ?? null)} inputMode="decimal" autoComplete="off" className={inputClass} />
                </FilterField>
                <FilterField id="ov-locked-y" label="Precio anual fijado (€, sin IVA)">
                  <input id="ov-locked-y" name="locked_yearly" defaultValue={cents(prefill.locked_yearly_cents ?? null)} inputMode="decimal" autoComplete="off" className={inputClass} />
                </FilterField>
              </div>
              <p className="mt-2 text-xs text-tinta-3">El precio fijado solo se muestra. El cobro lo marca el Price de Stripe de su suscripción: no se cobra un importe a medida automáticamente.</p>
            </fieldset>
            <FilterField id="ov-note" label="Nota interna (el cliente no la ve)">
              <textarea id="ov-note" name="note" maxLength={500} rows={2} defaultValue={prefill.note ?? ""} className={`${inputClass} min-h-20`} />
            </FilterField>
            <button type="submit" className="btn btn-primario min-h-10 px-4 py-1.5 text-sm">
              Guardar excepción
            </button>
          </form>
        </section>

        <div className="mt-4">
          {overrides.length === 0 ? (
            <Empty>Todavía no hay excepciones.</Empty>
          ) : (
            <DataTable caption="Excepciones por usuario" minWidth="52rem" head={[{ label: "Cuenta" }, { label: "Plan concedido" }, { label: "Límites propios" }, { label: "Fundador" }, { label: "Caduca" }, { label: "Acciones" }]}>
              {overrides.map((o) => (
                <Row key={o.user_id}>
                  <Cell>
                    <SiteLink href={`/admin/usuarios/${o.user_id}/`} className="font-medium text-cuadra-oscuro underline-offset-4 hover:underline [overflow-wrap:anywhere]">
                      {o.email ?? "sin correo"}
                    </SiteLink>
                    {o.note && <div className="mt-0.5 text-xs text-tinta-3 [overflow-wrap:anywhere]">{o.note}</div>}
                  </Cell>
                  <Cell>{o.plan_override ? (effective.find((p) => p.id === o.plan_override)?.name ?? o.plan_override) : "—"}</Cell>
                  <Cell>
                    {Object.keys(o.limits).length === 0
                      ? "—"
                      : Object.entries(o.limits)
                          .map(([k, v]) => `${k in LIMIT_LABEL ? LIMIT_LABEL[k as LimitKey] : k === "mcpPrivate" ? "MCP privado" : k}: ${v === null ? "sin límite" : v === true ? "sí" : v === false ? "no" : v}`)
                          .join(" · ")}
                  </Cell>
                  <Cell>{o.founder ? <Badge tone="ok">Fundador{o.locked_monthly_cents != null ? ` · ${formatEur(o.locked_monthly_cents / 100)}/mes` : ""}</Badge> : "—"}</Cell>
                  <Cell nowrap>{fmtDate(o.expires_at)}</Cell>
                  <Cell>
                    <div className="flex flex-wrap gap-2">
                      <SiteLink href={`/admin/planes/?usuario=${encodeURIComponent(o.email ?? "")}#excepciones`} className="btn btn-secundario min-h-10 px-3 py-1.5 text-sm no-underline">
                        Editar<span className="sr-only"> {o.email}</span>
                      </SiteLink>
                      <form action={deleteOverrideAction}>
                        <input type="hidden" name="user_id" value={o.user_id} />
                        <button type="submit" className="btn btn-secundario min-h-10 px-3 py-1.5 text-sm">
                          Quitar<span className="sr-only"> excepción de {o.email}</span>
                        </button>
                      </form>
                    </div>
                  </Cell>
                </Row>
              ))}
            </DataTable>
          )}
        </div>
      </Section>
    </>
  );
}
