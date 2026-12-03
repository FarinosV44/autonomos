import type { ReactNode } from "react";
import { Badge, FilterField, inputClass, Notice, Section } from "@/components/admin/ui";
import { DURATION_LABEL, REASON_MAX, REASON_MIN, resolveExpiry, type CourtesyPlan, type CourtesyState, type Duration } from "@/server/admin/courtesy-form";
import { fmtDate, fmtDateTime } from "@/server/admin/format";

/**
 * Panel «Cortesía» de la ficha de usuario: plan gratis concedido por el equipo (columna `plan_override` de las excepciones) y paquetes de
 * operaciones regalados. Sin JavaScript de cliente: la confirmación es una casilla que el SERVIDOR exige, y las fechas de cada atajo se
 * calculan aquí en el servidor para que el admin las vea antes de concederlas. No toca Stripe. Las acciones llegan por props (la ficha pasa
 * las reales; la vista previa de pruebas, unas vacías).
 */
export interface CourtesyPanelProps {
  userId: string;
  now: Date;
  courtesy: CourtesyState;
  /** Quién la dio (correo del admin que editó la excepción por última vez), si se sabe. */
  givenBy: string | null;
  /** `updated_at` de la fila de excepción que se está viendo ("" si no hay fila). */
  seen: string;
  /** La excepción tiene límites propios o es de fundador (comparten la fecha de fin). */
  extras: { founder: boolean; limits: boolean } | null;
  plans: { id: CourtesyPlan; name: string }[];
  /** Suscripción de pago vigente (activa o en prueba), si la hay. */
  paying: { planName: string } | null;
  effective: { planName: string; originText: string };
  packs: { id: string; label: string; quantity: number; active: boolean }[];
  purchases: { id: string; label: string; quantity: number; remaining: number; purchasedAt: string; expiresAt: string | null; status: string; courtesy: boolean }[];
  /** Referencia de idempotencia del formulario de regalo (uuid nuevo en cada carga). */
  giftRef: string;
  result?: string;
  grantAction: (form: FormData) => void | Promise<void>;
  revokeAction: (form: FormData) => void | Promise<void>;
  giftAction: (form: FormData) => void | Promise<void>;
}

const MESSAGES: Record<string, { tone: "info" | "warn" | "fail"; text: string }> = {
  concedida: { tone: "info", text: "Cortesía concedida. El usuario ya la ve en «Plan y suscripción»." },
  ampliada: { tone: "info", text: "Cortesía ampliada desde su fecha de fin anterior." },
  "concedida-sin-detalle": { tone: "warn", text: "Cortesía guardada, pero no se pudo escribir el detalle en la auditoría (queda la fila básica «plan.override_set»). Avisa al equipo técnico." },
  retirada: { tone: "info", text: "Cortesía retirada. Si la excepción tenía límites propios o condición de fundador, se han conservado (ver el aviso del formulario si estaban caducados)." },
  "retirada-sin-detalle": { tone: "warn", text: "Cortesía retirada, pero no se pudo escribir el detalle en la auditoría (queda la fila básica «plan.override_set»). Avisa al equipo técnico." },
  "paquete-regalado": { tone: "info", text: "Paquete regalado. Aparece en sus paquetes como cortesía." },
  "paquete-repetido": { tone: "info", text: "Ese regalo ya estaba concedido (formulario reenviado): no se ha duplicado." },
  plan: { tone: "fail", text: "El plan no es válido: elige Digital, Pro o Profesional." },
  duracion: { tone: "fail", text: "Elige una duración." },
  fecha: { tone: "fail", text: `La fecha no es válida: tiene que ser futura y de menos de 10 años.` },
  motivo: { tone: "fail", text: `El motivo es obligatorio: entre ${REASON_MIN} y ${REASON_MAX} caracteres.` },
  confirmar: { tone: "fail", text: "Falta marcar la casilla de confirmación." },
  cambiada: { tone: "fail", text: "La excepción de este usuario ha cambiado mientras la revisabas. Revisa lo que ves ahora y repite la operación." },
  extras: { tone: "fail", text: "Esta cuenta tiene límites propios o es fundadora: marca la casilla que acepta que comparten la fecha de la cortesía." },
  nada: { tone: "fail", text: "Este usuario no tiene ninguna cortesía que retirar." },
  usuario: { tone: "fail", text: "No se ha encontrado la cuenta o no tiene correo (la excepción se identifica por correo)." },
  paquete: { tone: "fail", text: "Ese paquete no existe." },
  "paquete-motivo": { tone: "fail", text: `El motivo es obligatorio: entre ${REASON_MIN} y ${REASON_MAX} caracteres.` },
  "paquete-confirmar": { tone: "fail", text: "Falta marcar la casilla de confirmación del regalo." },
  "paquete-id": { tone: "fail", text: "El formulario no es válido. Recarga la ficha e inténtalo de nuevo." },
  "paquete-usuario": { tone: "fail", text: "No se ha encontrado la cuenta." },
  "paquete-error": { tone: "fail", text: "No se ha podido regalar el paquete. No se ha concedido nada: inténtalo de nuevo." },
  id: { tone: "fail", text: "El formulario no es válido. Recarga la ficha e inténtalo de nuevo." },
  error: { tone: "fail", text: "No se ha podido guardar. Inténtalo de nuevo; si persiste, mira el estado del sistema." },
};

const SHORTCUTS: Duration[] = ["1m", "3m", "6m", "1y"];

export function CourtesyPanel(p: CourtesyPanelProps) {
  const message = p.result && Object.hasOwn(MESSAGES, p.result) ? MESSAGES[p.result] : undefined;
  const active = p.courtesy.state === "active" ? p.courtesy : null;
  const activeEnd = active?.expiresAt ? new Date(active.expiresAt) : null;
  const planName = (id: string) => p.plans.find((x) => x.id === id)?.name ?? id;
  // Fecha a la que llevaría cada atajo (desde el fin vigente si se amplía, si no desde hoy).
  const preview = (d: Duration) => {
    const r = resolveExpiry({ duration: d, now: p.now, currentEnd: activeEnd });
    return r.ok && r.value.expiresAt ? fmtDate(r.value.expiresAt) : "";
  };

  return (
    <Section title="Cortesía" hint="Plan de pago gratis concedido por el equipo. Es una excepción de la cuenta: no crea suscripción, no cobra y nunca toca Stripe.">
      <div id="cortesia" className="scroll-mt-6 space-y-4">
        {message && <Notice tone={message.tone} title={message.text} />}

        <div className="rounded-lg border border-linea bg-blanco p-4 shadow-card" data-testid="courtesy-current">
          <h3 className="text-sm font-bold">Cortesía vigente</h3>
          {p.courtesy.state === "none" && <p className="mt-2 text-sm text-tinta-2">Sin cortesía. {p.paying ? `Paga ${p.paying.planName} por su cuenta.` : "Usa el plan gratuito."}</p>}
          {p.courtesy.state !== "none" && (
            <dl className="mt-2 grid gap-x-8 sm:grid-cols-2">
              <Item label="Estado">
                {p.courtesy.state === "active" ? <Badge tone="ok">Activa</Badge> : <Badge tone="warn">Caducada el {fmtDate(p.courtesy.expiresAt)}</Badge>}
              </Item>
              <Item label="Plan">{planName(p.courtesy.plan)}</Item>
              <Item label="Fin">{p.courtesy.expiresAt ? fmtDateTime(p.courtesy.expiresAt) : "Sin fecha"}</Item>
              <Item label="Última edición por">{p.givenBy ?? "—"}</Item>
              <Item label="Motivo (solo lo ves tú)">
                <span className="[overflow-wrap:anywhere]">{p.courtesy.reason ?? "—"}</span>
              </Item>
            </dl>
          )}
          <p className="mt-3 text-sm" data-testid="courtesy-effective">
            Plan efectivo para el usuario: <strong>{p.effective.planName}</strong> <span className="text-tinta-2">({p.effective.originText})</span>
          </p>
          {p.courtesy.state === "expired" && <p className="mt-2 text-sm text-tinta-2">La cortesía ha caducado: ya no da acceso{p.extras ? ", y como comparten su fecha, los límites propios y la condición de fundador de esta excepción también han caducado y no se aplican" : ""}. Puedes concederla de nuevo abajo o retirarla para limpiar la ficha.</p>}
        </div>

        {p.paying && (
          <Notice tone="warn" title={`Ya tiene una suscripción de pago activa (${p.paying.planName})`}>
            La cortesía se suma a lo que paga y no la sustituye ni la cambia. Para el acceso prevalece el plan más alto entre la suscripción y la cortesía
            (como en la app); si la cortesía es igual o inferior a su plan de pago, no cambia nada para él mientras pague.
          </Notice>
        )}

        <form action={p.grantAction} className="space-y-3 rounded-lg border border-linea bg-blanco p-4 shadow-card" aria-label="Conceder cortesía" data-testid="courtesy-grant-form">
          <h3 className="text-sm font-bold">{active ? "Ampliar o cambiar la cortesía" : "Conceder cortesía"}</h3>
          <input type="hidden" name="user_id" value={p.userId} />
          <input type="hidden" name="seen" value={p.seen} />
          <FilterField id="cz-plan" label="Plan de pago">
            <select id="cz-plan" name="plan" required defaultValue={active?.plan ?? p.plans[0]?.id} className={inputClass}>
              {p.plans.map((pl) => (
                <option key={pl.id} value={pl.id}>
                  {pl.name}
                </option>
              ))}
            </select>
          </FilterField>
          <fieldset className="rounded-md border border-linea-suave p-3">
            <legend className="px-1 text-sm font-semibold">Duración</legend>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {SHORTCUTS.map((d) => (
                <label key={d} className="flex min-h-10 items-center gap-2 text-sm">
                  <input type="radio" name="duration" value={d} defaultChecked={d === "1m"} className="size-5" />
                  <span>
                    {DURATION_LABEL[d]} <span className="text-tinta-3">(hasta el {preview(d)})</span>
                  </span>
                </label>
              ))}
              <label className="flex min-h-10 items-center gap-2 text-sm">
                <input type="radio" name="duration" value="none" className="size-5" />
                <span>Sin fin</span>
              </label>
              <label className="flex min-h-10 flex-wrap items-center gap-2 text-sm">
                <input type="radio" name="duration" value="date" className="size-5" />
                <span>Hasta el</span>
                <input name="date" type="date" aria-label="Fecha de fin concreta" className={`${inputClass} w-auto`} />
              </label>
            </div>
            <p className="mt-2 text-xs text-tinta-3">
              {activeEnd
                ? `Ya hay una cortesía activa hasta el ${fmtDate(p.courtesy.state === "active" ? p.courtesy.expiresAt : null)}: los atajos de meses y de año SUMAN desde esa fecha, no desde hoy. «Sin fin» y «Hasta el» sustituyen a la fecha actual.`
                : active
                  ? "La cortesía vigente no tiene fecha de fin: elegir una duración la limitaría."
                  : "Los atajos cuentan desde hoy. La cortesía termina al final del día indicado (hora de Madrid)."}
            </p>
          </fieldset>
          <FilterField id="cz-reason" label={`Motivo (obligatorio, ${REASON_MIN} a ${REASON_MAX} caracteres; el cliente no lo ve; no escribas datos personales ni de salud, queda en un registro que no se borra)`}>
            <textarea id="cz-reason" name="reason" required minLength={REASON_MIN} maxLength={REASON_MAX} rows={2} className={`${inputClass} min-h-20`} />
          </FilterField>
          {p.extras && (
            <label className="flex min-h-10 items-start gap-2 rounded-md border border-hacienda/40 bg-hacienda-claro p-3 text-sm">
              <input type="checkbox" name="ack_extras" className="mt-0.5 size-5 shrink-0" />
              <span>
                Esta excepción tiene {[p.extras.limits ? "límites propios" : "", p.extras.founder ? "la condición de fundador" : ""].filter(Boolean).join(" y ")}, que comparten la fecha de fin de la cortesía:
                caducan con ella y, si ya estaban caducados, se reactivan. Lo acepto si cambio la fecha.
              </span>
            </label>
          )}
          <label className="flex min-h-10 items-start gap-2 text-sm">
            <input type="checkbox" name="confirm" required className="mt-0.5 size-5 shrink-0" />
            <span>Confirmo dar el plan elegido gratis hasta la fecha elegida. No se cobra nada ni se toca ninguna suscripción en Stripe.</span>
          </label>
          <button type="submit" className="btn btn-primario min-h-10 px-4 py-1.5 text-sm">
            {active ? "Guardar cortesía" : "Conceder cortesía"}
          </button>
        </form>

        {p.courtesy.state !== "none" && (
          <form action={p.revokeAction} className="space-y-3 rounded-lg border border-linea bg-blanco p-4 shadow-card" aria-label="Retirar cortesía" data-testid="courtesy-revoke-form">
            <h3 className="text-sm font-bold">Retirar la cortesía</h3>
            <p className="text-sm text-tinta-2">Quita el plan concedido y conserva el resto de la excepción (límites propios y condición de fundador). {p.courtesy.state === "active" && p.extras ? "Esta excepción tiene límites propios o fundador: al retirar la cortesía se les quita la fecha de fin y se quedan SIN caducidad (si eran temporales, ajústalos en Planes y precios)." : p.courtesy.state === "expired" && p.extras ? "Sus límites y su condición de fundador ya están caducados y seguirán sin aplicarse: reactívalos desde Planes y precios si hace falta." : ""}</p>
            <input type="hidden" name="user_id" value={p.userId} />
            <input type="hidden" name="seen" value={p.seen} />
            <FilterField id="cz-revoke-reason" label={`Motivo (obligatorio, ${REASON_MIN} a ${REASON_MAX} caracteres)`}>
              <textarea id="cz-revoke-reason" name="reason" required minLength={REASON_MIN} maxLength={REASON_MAX} rows={2} className={`${inputClass} min-h-20`} />
            </FilterField>
            <button type="submit" className="btn btn-secundario min-h-10 px-4 py-1.5 text-sm">
              Retirar cortesía
            </button>
          </form>
        )}

        <div id="cortesia-paquetes" className="scroll-mt-6 space-y-3 rounded-lg border border-linea bg-blanco p-4 shadow-card">
          <h3 className="text-sm font-bold">Paquetes de operaciones regalados</h3>
          {p.purchases.length === 0 ? (
            <p className="text-sm text-tinta-2">Todavía no tiene paquetes.</p>
          ) : (
            <ul className="space-y-1 text-sm" data-testid="courtesy-purchases">
              {p.purchases.map((pu) => (
                <li key={pu.id}>
                  <strong>{pu.label}</strong>: quedan {pu.remaining} de {pu.quantity}
                  {pu.expiresAt ? `, caducan el ${fmtDate(pu.expiresAt)}` : ", no caducan"}
                  {pu.status !== "active" ? ` (${pu.status})` : ""} {pu.courtesy ? <Badge tone="info">Cortesía</Badge> : <Badge>Compra</Badge>}
                </li>
              ))}
            </ul>
          )}
          {p.packs.length === 0 ? (
            <p className="text-sm text-tinta-2">No hay paquetes definidos en el catálogo (se crean en «Planes y precios»).</p>
          ) : (
            <form action={p.giftAction} className="space-y-3" aria-label="Regalar un paquete" data-testid="courtesy-gift-form">
              <input type="hidden" name="user_id" value={p.userId} />
              <input type="hidden" name="ref" value={p.giftRef} />
              <FilterField id="cz-pack" label="Paquete a regalar">
                <select id="cz-pack" name="pack" required className={inputClass}>
                  {p.packs.map((pk) => (
                    <option key={pk.id} value={pk.id}>
                      {pk.label} ({pk.quantity}){pk.active ? "" : " · no está a la venta"}
                    </option>
                  ))}
                </select>
              </FilterField>
              <FilterField id="cz-gift-reason" label={`Motivo (obligatorio, ${REASON_MIN} a ${REASON_MAX} caracteres)`}>
                <textarea id="cz-gift-reason" name="reason" required minLength={REASON_MIN} maxLength={REASON_MAX} rows={2} className={`${inputClass} min-h-20`} />
              </FilterField>
              <label className="flex min-h-10 items-start gap-2 text-sm">
                <input type="checkbox" name="confirm" required className="mt-0.5 size-5 shrink-0" />
                <span>Confirmo regalar este paquete. No pasa por Stripe: no se cobra nada y queda marcado como cortesía.</span>
              </label>
              <button type="submit" className="btn btn-secundario min-h-10 px-4 py-1.5 text-sm">
                Regalar paquete
              </button>
            </form>
          )}
        </div>
      </div>
    </Section>
  );
}

function Item({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col border-b border-linea-suave py-2">
      <dt className="text-xs text-tinta-3">{label}</dt>
      <dd className="mt-0.5 break-words text-sm">{children}</dd>
    </div>
  );
}
