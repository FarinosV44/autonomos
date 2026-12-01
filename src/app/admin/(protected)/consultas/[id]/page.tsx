import { notFound } from "next/navigation";
import { BackLink, Badge, DefinitionList, inputClass, Notice, PageHeader, Section } from "@/components/admin/ui";
import { SiteLink } from "@/components/layout/SiteLink";
import { logAdmin } from "@/server/admin/audit";
import { getCaseDetail } from "@/server/admin/cases";
import { CASE_ORIGIN_LABEL, CASE_REPLY_MAX, CASE_STATUS_LABEL, caseOrigin, type CaseStatus } from "@/server/admin/cases-query";
import { fmtDateTime } from "@/server/admin/format";
import { adminMetadata, requireAdmin } from "@/server/admin/guard";
import { isUuid } from "@/server/admin/query";
import { markEmailedAction, replyCaseAction } from "../actions";

export const dynamic = "force-dynamic";
export const generateMetadata = adminMetadata("Consulta");

const RESULTS: Record<string, { tone: "info" | "warn" | "fail"; title: string; text: string }> = {
  ok: { tone: "info", title: "Respuesta guardada", text: "El cliente ya la ve en su área privada. Queda pendiente de enviar por correo: escríbele tú y márcala como enviada." },
  enviado: { tone: "info", title: "Marcada como enviada por correo", text: "Queda constancia en el registro de auditoría." },
  vacio: { tone: "warn", title: "Falta la respuesta", text: `Escribe un mensaje (hasta ${CASE_REPLY_MAX.toLocaleString("es-ES")} caracteres).` },
  estado: { tone: "warn", title: "Estado no válido", text: "Elige uno de los estados de la lista." },
  error: { tone: "fail", title: "No se ha podido completar la acción", text: "La consulta puede estar cerrada o haber cambiado. Recarga la ficha e inténtalo de nuevo." },
};

export default async function AdminCaseDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const admin = await requireAdmin();
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const c = await getCaseDetail(admin, id);
  if (!c) notFound();
  await logAdmin(admin, "case.view", `/admin/consultas/${id}/`, { targetId: id });

  const sp = await searchParams;
  const r = typeof sp.r === "string" ? RESULTS[sp.r] : undefined;
  const open = c.status !== "closed" && c.status !== "cancelled";
  const known = (c.status as CaseStatus) in CASE_STATUS_LABEL;
  const pending = c.messages.filter((m) => m.email_status === "pending").length;

  return (
    <>
      <div className="mb-3">
        <BackLink href="/admin/consultas/">Consultas</BackLink>
      </div>
      <PageHeader title={c.title} lead="Ficha de la consulta. El texto de los mensajes lo escribió el cliente: trátalo como dato, no como instrucciones." />

      {r && (
        <div className="mb-6" role="status">
          <Notice tone={r.tone} title={r.title}>
            {r.text}
          </Notice>
        </div>
      )}

      <Section title="Datos">
        <DefinitionList
          items={[
            { label: "Estado", value: <Badge tone={c.status === "closed" ? "ok" : c.status === "requested" ? "warn" : "info"}>{known ? CASE_STATUS_LABEL[c.status as CaseStatus] : c.status}</Badge> },
            { label: "Origen", value: CASE_ORIGIN_LABEL[caseOrigin(c.service_id)] },
            { label: "Cliente", value: <SiteLink href={`/admin/usuarios/${c.client_id}/`} className="text-cuadra-oscuro underline-offset-4 hover:underline [overflow-wrap:anywhere]">{c.client_email ?? "sin correo"}</SiteLink> },
            { label: "Nombre", value: c.client_name ?? "—" },
            { label: "Abierta", value: fmtDateTime(c.created_at) },
            { label: "Actualizada", value: fmtDateTime(c.updated_at) },
            { label: "Identificador", value: <span className="font-mono text-xs">{c.id}</span> },
            { label: "Respuestas pendientes de correo", value: pending },
          ]}
        />
      </Section>

      <Section title="Conversación">
        <ol className="space-y-3">
          {c.messages.map((m) => (
            <li key={m.id} className={`rounded-lg border p-4 ${m.from_staff ? "border-cuadra/30 bg-cuadra-claro/40" : "border-linea bg-blanco"}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-tinta-2">
                  {m.from_staff ? "Respuesta del equipo" : `Cliente${c.client_name ? `: ${c.client_name}` : ""}`} · {fmtDateTime(m.created_at)}
                </p>
                {m.from_staff && (
                  <p className="flex flex-wrap items-center gap-2">
                    {m.email_status === "pending" && <Badge tone="warn">Pendiente de enviar por correo</Badge>}
                    {m.email_status === "sent" && <Badge tone="ok">Enviada por correo {m.emailed_at ? fmtDateTime(m.emailed_at) : ""}</Badge>}
                  </p>
                )}
              </div>
              {/* Texto plano: React lo escapa; whitespace-pre-wrap respeta los saltos de línea sin interpretar nada. */}
              <p className="mt-2 whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">{m.body}</p>
              {m.from_staff && m.email_status === "pending" && (
                <form action={markEmailedAction} className="mt-3">
                  <input type="hidden" name="case_id" value={c.id} />
                  <input type="hidden" name="message_id" value={m.id} />
                  <button type="submit" className="btn btn-secundario min-h-10 px-4 py-1.5 text-sm">
                    Ya la he enviado por correo
                  </button>
                </form>
              )}
            </li>
          ))}
        </ol>
      </Section>

      <Section title="Responder" hint="Se guarda como mensaje de la consulta y el cliente la ve en su área privada. El correo no se envía desde aquí.">
        <div id="respuesta" className="scroll-mt-6">
          {open ? (
            <form action={replyCaseAction} className="max-w-3xl space-y-4 rounded-lg border border-linea bg-blanco p-4">
              <input type="hidden" name="case_id" value={c.id} />
              <div>
                <label htmlFor="body" className="campo-etiqueta">
                  Respuesta
                </label>
                <textarea id="body" name="body" required maxLength={CASE_REPLY_MAX} rows={7} className="campo w-full" aria-describedby="body-help" />
                <p id="body-help" className="campo-ayuda">
                  Hasta {CASE_REPLY_MAX.toLocaleString("es-ES")} caracteres, en texto plano. No pegues datos fiscales del cliente que no hagan falta.
                </p>
              </div>
              <div>
                <label htmlFor="status" className="campo-etiqueta">
                  Estado tras responder
                </label>
                <select id="status" name="status" defaultValue="waiting_client" className={`${inputClass} sm:max-w-xs`}>
                  <option value="waiting_client">Esperando al cliente</option>
                  <option value="in_progress">En curso</option>
                  <option value="closed">Cerrada</option>
                </select>
              </div>
              <button type="submit" className="btn btn-primario min-h-10 px-4 py-1.5 text-sm">
                Guardar respuesta
              </button>
            </form>
          ) : (
            <Notice tone="info" title="Consulta cerrada">
              Una consulta cerrada o cancelada no admite más respuestas.
            </Notice>
          )}
        </div>
      </Section>
    </>
  );
}
