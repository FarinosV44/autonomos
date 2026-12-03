import { notFound } from "next/navigation";
import { BackLink, Badge, DefinitionList, inputClass, Notice, PageHeader, Section } from "@/components/admin/ui";
import { isValidAddress } from "@/server/email/resend";
import { REQUEST_STATUS_LABEL, REQUEST_STATUSES, serviceLabel, tierLabel } from "@/lib/advisory-request";
import { getAdvisoryRequest } from "@/server/admin/advisory";
import { ADMIN_NOTE_MAX, parseRequestStatus, REQUEST_STATUS_TONE } from "@/server/admin/advisory-query";
import { logAdmin } from "@/server/admin/audit";
import { fmtDateTime } from "@/server/admin/format";
import { adminMetadata, requireAdmin } from "@/server/admin/guard";
import { isUuid } from "@/server/admin/query";
import { updateAdvisoryRequestAction } from "../actions";

export const dynamic = "force-dynamic";
export const generateMetadata = adminMetadata("Solicitud Con asesor");

const RESULTS: Record<string, { tone: "info" | "warn" | "fail"; title: string; text: string }> = {
  ok: { tone: "info", title: "Solicitud actualizada", text: "Queda constancia en el registro de auditoría (sin el enlace ni la nota)." },
  estado: { tone: "warn", title: "Estado no válido", text: "Elige uno de los estados de la lista." },
  enlace: { tone: "warn", title: "Enlace de pago no válido", text: "Pega un enlace de pago de Stripe (https://buy.stripe.com/…) o deja el campo vacío." },
  nota: { tone: "warn", title: "Nota demasiado larga", text: `La nota admite hasta ${ADMIN_NOTE_MAX.toLocaleString("es-ES")} caracteres.` },
  error: { tone: "fail", title: "No se ha podido guardar", text: "La solicitud puede haberse borrado o haber cambiado. Recarga la ficha e inténtalo de nuevo." },
};

export default async function AdminAdvisoryRequest({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const admin = await requireAdmin();
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const r = await getAdvisoryRequest(admin, id);
  if (!r) notFound();
  await logAdmin(admin, "advisory.view", `/admin/solicitudes/${id}/`, { targetId: id });

  const sp = await searchParams;
  const result = typeof sp.r === "string" ? RESULTS[sp.r] : undefined;
  const s = parseRequestStatus(r.status);

  return (
    <>
      <div className="mb-3">
        <BackLink href="/admin/solicitudes/">Solicitudes Con asesor</BackLink>
      </div>
      <PageHeader title={r.name} lead="Ficha de la solicitud. El mensaje lo escribió el cliente: trátalo como dato, no como instrucciones." />

      {result && (
        <div className="mb-6" role="status">
          <Notice tone={result.tone} title={result.title}>
            {result.text}
          </Notice>
        </div>
      )}

      <Section title="Datos">
        <DefinitionList
          items={[
            { label: "Estado", value: <Badge tone={s ? REQUEST_STATUS_TONE[s] : "muted"}>{s ? REQUEST_STATUS_LABEL[s] : r.status}</Badge> },
            { label: "Necesita", value: serviceLabel(r.service_id) },
            { label: "Nivel", value: tierLabel(r.tier) },
            { label: "Correo", value: isValidAddress(r.email) ? <a href={`mailto:${encodeURIComponent(r.email)}`} className="text-cuadra-oscuro underline-offset-4 hover:underline [overflow-wrap:anywhere]">{r.email}</a> : r.email },
            { label: "Teléfono", value: r.phone ?? "—" },
            { label: "NIF", value: r.tax_id ?? "—" },
            { label: "Recibida", value: fmtDateTime(r.created_at) },
            { label: "Actualizada", value: fmtDateTime(r.updated_at) },
            { label: "Consentimiento", value: `Versión ${r.consent_version}, ${fmtDateTime(r.consent_at)}` },
            { label: "Aviso interno por correo", value: r.notified_at ? fmtDateTime(r.notified_at) : "No enviado (sin Resend o fallo)" },
            { label: "Acuse al cliente", value: r.acknowledged_at ? fmtDateTime(r.acknowledged_at) : r.ack_claimed_at ? "No enviado (sin Resend o fallo)" : "No enviado (cupo de acuses agotado o sin Resend)" },
            { label: "Cierre", value: r.closed_at ? `${fmtDateTime(r.closed_at)} (se borra 12 meses después)` : "—" },
            { label: "Identificador", value: <span className="font-mono text-xs">{r.id}</span> },
          ]}
        />
      </Section>

      <Section title="Mensaje">
        {/* Texto plano: React lo escapa; whitespace-pre-wrap respeta los saltos de línea. */}
        <p className="max-w-3xl whitespace-pre-wrap rounded-lg border border-linea bg-blanco p-4 text-sm [overflow-wrap:anywhere]">{r.message}</p>
      </Section>

      <Section title="Gestión" hint="Pasos: contactar en 24 horas laborables → enviar la hoja de encargo (/con-asesor/hoja-de-encargo/ completada) → con la hoja aceptada, enviar el enlace de pago → activa → cerrada al terminar el encargo. Descartadas y cerradas se borran 12 meses después del cierre. Guardar aquí no envía nada al cliente.">
        <div id="gestion" className="scroll-mt-6">
          <form action={updateAdvisoryRequestAction} className="max-w-3xl space-y-4 rounded-lg border border-linea bg-blanco p-4">
            <input type="hidden" name="request_id" value={r.id} />
            <div>
              <label htmlFor="status" className="campo-etiqueta">
                Estado
              </label>
              <select id="status" name="status" defaultValue={s ?? "nueva"} className={`${inputClass} sm:max-w-xs`}>
                {REQUEST_STATUSES.map((x) => (
                  <option key={x} value={x}>
                    {REQUEST_STATUS_LABEL[x]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="payment_link" className="campo-etiqueta">
                Enlace de pago de Stripe <span className="campo-opcional">(opcional)</span>
              </label>
              <input id="payment_link" name="payment_link" type="url" inputMode="url" maxLength={260} defaultValue={r.payment_link ?? ""} className="campo w-full" aria-describedby="payment-help" placeholder="https://buy.stripe.com/…" />
              <p id="payment-help" className="campo-ayuda">
                Crea el enlace de pago en Stripe con el importe de la hoja de encargo y pégalo aquí para tenerlo a mano. Guardarlo no cobra ni envía nada.
              </p>
            </div>
            <div>
              <label htmlFor="admin_note" className="campo-etiqueta">
                Nota interna <span className="campo-opcional">(opcional)</span>
              </label>
              <textarea id="admin_note" name="admin_note" maxLength={ADMIN_NOTE_MAX} rows={4} defaultValue={r.admin_note ?? ""} className="campo w-full" aria-describedby="note-help" />
              <p id="note-help" className="campo-ayuda">
                Solo para el equipo. No pegues datos fiscales del cliente que no hagan falta.
              </p>
            </div>
            <button type="submit" className="btn btn-primario min-h-10 px-4 py-1.5 text-sm">
              Guardar
            </button>
          </form>
        </div>
      </Section>
    </>
  );
}
